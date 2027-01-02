import { WebSocketServer, type WebSocket } from 'ws';
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import {
  RESPONSE_FRAME_TYPE,
  SERVER_HELLO_EVENT,
  WS_CLOSE_CODE_UNAUTHORIZED,
  WS_ERROR_CODES,
  type CommandFailure,
} from '@copilot-rebuild/shared';
import type { CommandRegistry } from './registry';
import { createEventBatcher } from './eventBatcher';
import { createSseHub } from './sse';

export interface ServerOptions {
  port: number;
  token: string;
  registry: CommandRegistry;
  host?: string;
  sseReplayLimit?: number;
  sseHeartbeatMs?: number;
  broadcastWindowMs?: number;
}

export interface RunningServer {
  port: number;
  broadcast: (payload: unknown) => void;
  flushBroadcasts: () => void;
  connectionCount: () => number;
  sseConnectionCount: () => number;
  close: () => Promise<void>;
}

function buildFailure(requestId: string, err: unknown): CommandFailure {
  const record = typeof err === 'object' && err !== null ? (err as Record<string, unknown>) : {};
  const message =
    err instanceof Error
      ? err.message
      : typeof record.error === 'string'
        ? record.error
        : typeof err === 'string'
          ? err
          : 'Internal error';
  const code =
    typeof record.code === 'string'
      ? record.code
      : typeof record.error_code === 'string'
        ? record.error_code
        : WS_ERROR_CODES.internalError;
  const failure: CommandFailure = {
    type: RESPONSE_FRAME_TYPE,
    request_id: requestId,
    error: message,
    error_code: code,
    data: record.data ?? null,
  };
  const publicError = 'publicError' in record ? record.publicError : record.public_error;
  if (publicError !== undefined) failure.public_error = publicError;
  return failure;
}

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const sse = createSseHub({
    token: options.token,
    replayLimit: options.sseReplayLimit,
    heartbeatMs: options.sseHeartbeatMs,
  });
  const httpServer = createServer((req, res) => {
    if (sse.handleRequest(req, res)) return;
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  });
  httpServer.on('connection', (socket) => socket.setNoDelay(true));
  const wss = new WebSocketServer({ server: httpServer, perMessageDeflate: false });
  const sockets = new Map<string, WebSocket>();
  const instanceId = randomUUID();

  const sendBatch = (payloads: unknown[]): void => {
    if (payloads.length === 0) return;
    const serialized = payloads.map((payload) => JSON.stringify(payload ?? null));
    sse.broadcastSerialized(serialized);
    if (sockets.size === 0) return;
    for (const socket of sockets.values()) {
      if (socket.readyState !== socket.OPEN) continue;
      for (const text of serialized) socket.send(text);
    }
  };
  const batcher = createEventBatcher({
    windowMs: options.broadcastWindowMs,
    emit: sendBatch,
  });
  const broadcast = (payload: unknown): void => batcher.push(payload);
  const flushBroadcasts = (): void => batcher.flush();

  wss.on('connection', (socket: WebSocket, request: IncomingMessage) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const token = url.searchParams.get('token') ?? url.searchParams.get('ws_token');
    const clientId = randomUUID();

    if (!token || token !== options.token) {
      socket.send(
        JSON.stringify({
          type: RESPONSE_FRAME_TYPE,
          request_id: 'auth',
          error: 'Invalid or missing token',
          error_code: WS_ERROR_CODES.unauthorized,
          data: null,
        }),
      );
      socket.close(WS_CLOSE_CODE_UNAUTHORIZED, 'unauthorized');
      return;
    }

    sockets.set(clientId, socket);
    const send = (payload: unknown) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(payload));
    };
    send({
      type: SERVER_HELLO_EVENT,
      connection_id: clientId,
      instance_id: instanceId,
      resource_subscription_batch: false,
      frontend_log_level: null,
      local_history_request_fencing: false,
    });

    socket.on('message', async (raw) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(raw));
      } catch {
        send({
          type: RESPONSE_FRAME_TYPE,
          request_id: '',
          error: 'Malformed JSON frame',
          error_code: WS_ERROR_CODES.badRequest,
          data: null,
        });
        return;
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        send({
          type: RESPONSE_FRAME_TYPE,
          request_id: '',
          error: 'Invalid request frame',
          error_code: WS_ERROR_CODES.badRequest,
          data: null,
        });
        return;
      }
      const frame = parsed as Record<string, unknown>;
      const requestId = typeof frame.request_id === 'string' ? frame.request_id : undefined;
      if (typeof frame.type !== 'string' || frame.type.length === 0) {
        if (requestId) {
          send({
            type: RESPONSE_FRAME_TYPE,
            request_id: requestId,
            error: 'Invalid request frame: missing command type',
            error_code: WS_ERROR_CODES.badRequest,
            data: null,
          });
        }
        return;
      }
      const { type, request_id: _requestId, ...params } = frame;
      const ctx = { clientId, send, broadcast };
      try {
        const data = await options.registry.dispatch(type, params, ctx);
        if (requestId) send({ type: RESPONSE_FRAME_TYPE, request_id: requestId, data: data ?? null });
      } catch (err) {
        if (requestId) send(buildFailure(requestId, err));
      }
    });

    socket.on('close', () => sockets.delete(clientId));
    socket.on('error', () => sockets.delete(clientId));
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => reject(err);
    httpServer.once('error', onError);
    httpServer.listen(options.port, options.host ?? '127.0.0.1', () => {
      httpServer.off('error', onError);
      resolve();
    });
  });

  const address = httpServer.address();
  const port = typeof address === 'object' && address ? address.port : options.port;

  return {
    port,
    broadcast,
    flushBroadcasts,
    connectionCount: () => sockets.size,
    sseConnectionCount: () => sse.connectionCount(),
    close: () =>
      new Promise<void>((resolve) => {
        batcher.dispose();
        for (const socket of sockets.values()) socket.terminate();
        sockets.clear();
        sse.close();
        let pending = 2;
        const done = () => {
          pending -= 1;
          if (pending === 0) resolve();
        };
        wss.close(done);
        httpServer.close(done);
        httpServer.closeAllConnections?.();
      }),
  };
}
