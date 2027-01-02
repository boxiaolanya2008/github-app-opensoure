import type { IncomingMessage, ServerResponse } from 'node:http';
import { WS_ERROR_CODES } from '@copilot-rebuild/shared';

export const SSE_PATHS = ['/events', '/sse'] as const;
export const SSE_EVENT_NAME = 'server_event';
export const DEFAULT_SSE_REPLAY_LIMIT = 256;
export const DEFAULT_SSE_HEARTBEAT_MS = 15_000;
export const SSE_RETRY_MS = 3_000;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Last-Event-ID, Cache-Control, Accept, Authorization',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

export interface SseEventRecord {
  id: number;
  event: string;
  data: string;
}

export interface SseHubOptions {
  token: string;
  replayLimit?: number;
  heartbeatMs?: number;
}

export interface SseHub {
  handleRequest: (req: IncomingMessage, res: ServerResponse) => boolean;
  broadcast: (payload: unknown) => void;
  broadcastSerialized: (payloads: readonly string[]) => void;
  connectionCount: () => number;
  close: () => void;
}

interface SseConnection {
  res: ServerResponse;
  heartbeat: ReturnType<typeof setInterval>;
}

function formatFrame(record: SseEventRecord): string {
  return `id: ${record.id}\nevent: ${record.event}\ndata: ${record.data}\n\n`;
}

function parseSince(value: string | null): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  return Number(trimmed);
}

function readAuthToken(req: IncomingMessage, url: URL): string | null {
  const queryToken = url.searchParams.get('token') ?? url.searchParams.get('access_token') ?? url.searchParams.get('ws_token');
  if (queryToken && queryToken.length > 0) return queryToken;
  const header = req.headers.authorization;
  if (typeof header === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    if (match) return match[1].trim();
  }
  return null;
}

function reject(res: ServerResponse, status: number, error: string, errorCode: string): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS_HEADERS });
  res.end(JSON.stringify({ error, error_code: errorCode }));
}

export function createSseHub(options: SseHubOptions): SseHub {
  const replayLimit = Math.max(1, options.replayLimit ?? DEFAULT_SSE_REPLAY_LIMIT);
  const heartbeatMs = Math.max(1, options.heartbeatMs ?? DEFAULT_SSE_HEARTBEAT_MS);
  const buffer: SseEventRecord[] = [];
  const connections = new Set<SseConnection>();
  let nextId = 1;
  let closed = false;

  const write = (connection: SseConnection, chunk: string): void => {
    const { res } = connection;
    if (res.writableEnded || res.destroyed) return;
    res.write(chunk);
  };

  const removeConnection = (connection: SseConnection): void => {
    if (!connections.delete(connection)) return;
    clearInterval(connection.heartbeat);
  };

  const broadcastSerialized = (payloads: readonly string[]): void => {
    if (closed || payloads.length === 0) return;
    let chunk = '';
    for (const data of payloads) {
      const record: SseEventRecord = { id: nextId++, event: SSE_EVENT_NAME, data };
      buffer.push(record);
      chunk += formatFrame(record);
    }
    const overflow = buffer.length - replayLimit;
    if (overflow > 0) buffer.splice(0, overflow);
    if (connections.size === 0) return;
    for (const connection of connections) write(connection, chunk);
  };

  const broadcast = (payload: unknown): void => {
    broadcastSerialized([JSON.stringify(payload ?? null)]);
  };

  const handleRequest = (req: IncomingMessage, res: ServerResponse): boolean => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!(SSE_PATHS as readonly string[]).includes(url.pathname)) return false;
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return true;
    }
    if (req.method !== 'GET') {
      reject(res, 405, 'Method Not Allowed', WS_ERROR_CODES.badRequest);
      return true;
    }
    if (closed) {
      reject(res, 503, 'SSE stream is shutting down', WS_ERROR_CODES.internalError);
      return true;
    }
    const token = readAuthToken(req, url);
    if (!token || token !== options.token) {
      reject(res, 401, 'Invalid or missing token', WS_ERROR_CODES.unauthorized);
      return true;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...CORS_HEADERS,
    });
    res.socket?.setNoDelay(true);
    res.flushHeaders?.();

    const connection: SseConnection = {
      res,
      heartbeat: setInterval(() => write(connection, ': keep-alive\n\n'), heartbeatMs),
    };
    connection.heartbeat.unref?.();
    connections.add(connection);

    const sinceRaw = url.searchParams.get('since') ?? req.headers['last-event-id'] ?? null;
    const since = parseSince(typeof sinceRaw === 'string' ? sinceRaw : null);
    write(connection, `retry: ${SSE_RETRY_MS}\n\n: connected\n\n`);
    if (since !== null) {
      for (const record of buffer) {
        if (record.id > since) write(connection, formatFrame(record));
      }
    }

    const cleanup = (): void => removeConnection(connection);
    req.on('close', cleanup);
    req.on('error', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
    return true;
  };

  const close = (): void => {
    if (closed) return;
    closed = true;
    for (const connection of [...connections]) {
      removeConnection(connection);
      if (!connection.res.writableEnded) connection.res.end();
    }
  };

  return {
    handleRequest,
    broadcast,
    broadcastSerialized,
    connectionCount: () => connections.size,
    close,
  };
}
