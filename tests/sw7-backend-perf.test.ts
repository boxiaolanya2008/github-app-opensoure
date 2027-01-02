import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createEventBatcher } from '../backend/src/eventBatcher';
import { CommandRegistry } from '../backend/src/registry';
import { startServer } from '../backend/src/server';
import { createSseHub } from '../backend/src/sse';

interface DeltaEnvelopeInput {
  id: string;
  sessionId: string;
  messageId: string;
  deltaContent: string;
  timestamp: string;
}

function deltaEnvelope(input: DeltaEnvelopeInput): Record<string, unknown> {
  return {
    type: 'session_event',
    session_id: input.sessionId,
    event: {
      id: input.id,
      type: 'message_delta',
      source_type: 'assistant.message_delta',
      timestamp: input.timestamp,
      kind: 'delta',
      ephemeral: true,
      data: {
        messageId: input.messageId,
        deltaContent: input.deltaContent,
        turnId: 'turn-1',
      },
    },
  };
}

function reasoningEnvelope(id: string, reasoningId: string, deltaContent: string): Record<string, unknown> {
  return {
    type: 'session_event',
    session_id: 'session-a',
    event: {
      id,
      type: 'reasoning_delta',
      source_type: 'assistant.reasoning_delta',
      timestamp: '2027-01-02T00:00:00.000Z',
      kind: 'delta',
      ephemeral: true,
      data: { reasoningId, deltaContent, turnId: 'turn-1' },
    },
  };
}

const tick = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('eventBatcher merging', () => {
  it('merges consecutive deltas of one message into a single accumulated event', () => {
    const emitted: unknown[][] = [];
    const batcher = createEventBatcher({ windowMs: 20, emit: (batch) => emitted.push(batch) });
    batcher.push(deltaEnvelope({ id: 'e1', sessionId: 's1', messageId: 'm1', deltaContent: 'Hel', timestamp: 't1' }));
    batcher.push(deltaEnvelope({ id: 'e2', sessionId: 's1', messageId: 'm1', deltaContent: 'lo', timestamp: 't2' }));
    batcher.push(deltaEnvelope({ id: 'e3', sessionId: 's1', messageId: 'm1', deltaContent: ' world', timestamp: 't3' }));
    expect(emitted).toHaveLength(0);
    expect(batcher.pendingCount()).toBe(1);
    batcher.flush();
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toHaveLength(1);
    const merged = emitted[0][0] as { event: { id: string; timestamp: string; data: { deltaContent: string } } };
    expect(merged.event.data.deltaContent).toBe('Hello world');
    expect(merged.event.id).toBe('e3');
    expect(merged.event.timestamp).toBe('t3');
    expect(batcher.pendingCount()).toBe(0);
  });

  it('does not mutate the pushed input objects', () => {
    const emitted: unknown[][] = [];
    const batcher = createEventBatcher({ windowMs: 30, emit: (batch) => emitted.push(batch) });
    const first = deltaEnvelope({ id: 'e1', sessionId: 's1', messageId: 'm1', deltaContent: 'a', timestamp: 't1' });
    const second = deltaEnvelope({ id: 'e2', sessionId: 's1', messageId: 'm1', deltaContent: 'b', timestamp: 't2' });
    batcher.push(first);
    batcher.push(second);
    batcher.flush();
    const merged = emitted[0][0] as { event: { data: { deltaContent: string } } };
    expect(merged.event.data.deltaContent).toBe('ab');
    expect((first.event as { data: { deltaContent: string } }).data.deltaContent).toBe('a');
    expect((second.event as { data: { deltaContent: string } }).data.deltaContent).toBe('b');
  });

  it('keeps deltas of different messages or sessions apart', () => {
    const emitted: unknown[][] = [];
    const batcher = createEventBatcher({ windowMs: 20, emit: (batch) => emitted.push(batch) });
    batcher.push(deltaEnvelope({ id: 'e1', sessionId: 's1', messageId: 'm1', deltaContent: 'a', timestamp: 't1' }));
    batcher.push(deltaEnvelope({ id: 'e2', sessionId: 's1', messageId: 'm2', deltaContent: 'b', timestamp: 't2' }));
    batcher.push(deltaEnvelope({ id: 'e3', sessionId: 's2', messageId: 'm1', deltaContent: 'c', timestamp: 't3' }));
    batcher.flush();
    expect(emitted).toHaveLength(1);
    const contents = (emitted[0] as Array<{ event: { data: { deltaContent: string } } }>).map(
      (entry) => entry.event.data.deltaContent,
    );
    expect(contents).toEqual(['a', 'b', 'c']);
  });

  it('merges reasoning deltas and flat message deltas', () => {
    const emitted: unknown[][] = [];
    const batcher = createEventBatcher({ windowMs: 20, emit: (batch) => emitted.push(batch) });
    batcher.push(reasoningEnvelope('r1', 'reason-1', 'think '));
    batcher.push(reasoningEnvelope('r2', 'reason-1', 'more'));
    batcher.push({ type: 'message_delta', session_id: 's1', messageId: 'm1', deltaContent: 'x' });
    batcher.push({ type: 'message_delta', session_id: 's1', messageId: 'm1', deltaContent: 'y' });
    batcher.flush();
    expect(emitted).toHaveLength(1);
    const batch = emitted[0] as Array<Record<string, unknown>>;
    expect(batch).toHaveLength(2);
    expect((batch[0].event as { data: { deltaContent: string } }).data.deltaContent).toBe('think more');
    expect(batch[1].deltaContent).toBe('xy');
  });

  it('flushes pending deltas before a barrier event and keeps total order', () => {
    const emitted: unknown[] = [];
    const batcher = createEventBatcher({ windowMs: 20, emit: (batch) => emitted.push(...batch) });
    batcher.push(deltaEnvelope({ id: 'e1', sessionId: 's1', messageId: 'm1', deltaContent: 'a', timestamp: 't1' }));
    batcher.push({ type: 'session_event', session_id: 's1', event: { id: 'done-1', type: 'message_completed' } });
    expect(emitted).toHaveLength(2);
    expect((emitted[0] as { event: { data: { deltaContent: string } } }).event.data.deltaContent).toBe('a');
    expect((emitted[1] as { event: { type: string } }).event.type).toBe('message_completed');
    batcher.push(deltaEnvelope({ id: 'e2', sessionId: 's1', messageId: 'm1', deltaContent: 'b', timestamp: 't2' }));
    batcher.flush();
    expect(emitted).toHaveLength(3);
    expect((emitted[2] as { event: { id: string } }).event.id).toBe('e2');
  });

  it('drops duplicated event frames by event id', () => {
    const emitted: unknown[] = [];
    const batcher = createEventBatcher({ windowMs: 20, emit: (batch) => emitted.push(...batch) });
    const completed = { type: 'session_event', session_id: 's1', event: { id: 'dup-1', type: 'message_completed' } };
    batcher.push({ ...completed });
    batcher.push({ ...completed });
    expect(emitted).toHaveLength(1);
    expect((emitted[0] as { event: { id: string } }).event.id).toBe('dup-1');
  });

  it('flushes automatically after the window and emits nothing after dispose', async () => {
    const emitted: unknown[][] = [];
    const batcher = createEventBatcher({ windowMs: 10, emit: (batch) => emitted.push(batch) });
    batcher.push(deltaEnvelope({ id: 'e1', sessionId: 's1', messageId: 'm1', deltaContent: 'a', timestamp: 't1' }));
    await tick(40);
    expect(emitted).toHaveLength(1);

    batcher.push(deltaEnvelope({ id: 'e2', sessionId: 's1', messageId: 'm1', deltaContent: 'b', timestamp: 't2' }));
    batcher.dispose();
    await tick(40);
    expect(emitted).toHaveLength(1);
    batcher.push(deltaEnvelope({ id: 'e3', sessionId: 's1', messageId: 'm1', deltaContent: 'c', timestamp: 't3' }));
    await tick(20);
    expect(emitted).toHaveLength(1);
  });

  it('emits immediately when the window is zero', () => {
    const emitted: unknown[] = [];
    const batcher = createEventBatcher({ windowMs: 0, emit: (batch) => emitted.push(...batch) });
    batcher.push(deltaEnvelope({ id: 'e1', sessionId: 's1', messageId: 'm1', deltaContent: 'a', timestamp: 't1' }));
    expect(emitted).toHaveLength(1);
  });
});

describe('sse hub batch broadcast', () => {
  it('writes one serialized chunk with sequential replay ids', async () => {
    const token = 'sw7-sse-token';
    const hub = createSseHub({ token, replayLimit: 4 });
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      if (!hub.handleRequest(req, res)) {
        res.statusCode = 404;
        res.end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const chunks: string[] = [];
    const clientReq = request({ host: '127.0.0.1', port, path: `/events?token=${token}`, method: 'GET', agent: false }, (res) => {
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => chunks.push(chunk));
    });
    clientReq.on('error', () => {});
    clientReq.end();
    try {
      const deadline = Date.now() + 1500;
      while (hub.connectionCount() === 0 || !chunks.join('').includes(': connected')) {
        if (Date.now() > deadline) throw new Error('SSE connection did not open');
        await tick(5);
      }
      const before = chunks.length;
      hub.broadcastSerialized(['{"type":"a"}', '{"type":"b"}']);
      const deadline2 = Date.now() + 1500;
      while (chunks.length === before) {
        if (Date.now() > deadline2) throw new Error('SSE batch chunk never arrived');
        await tick(5);
      }
      const joined = chunks.join('');
      expect(joined).toContain('id: 1\nevent: server_event\ndata: {"type":"a"}\n\n');
      expect(joined).toContain('id: 2\nevent: server_event\ndata: {"type":"b"}\n\n');
      expect(joined.indexOf('"a"')).toBeLessThan(joined.indexOf('"b"'));

      const replayChunks: string[] = [];
      const replayReq = request(
        { host: '127.0.0.1', port, path: `/events?token=${token}&since=0`, method: 'GET', agent: false },
        (res) => {
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => replayChunks.push(chunk));
        },
      );
      replayReq.on('error', () => {});
      replayReq.end();
      const replayDeadline = Date.now() + 1500;
      while (!replayChunks.join('').includes('id: 2')) {
        if (Date.now() > replayDeadline) throw new Error('SSE replay never arrived');
        await tick(5);
      }
      expect(replayChunks.join('')).toContain('data: {"type":"b"}');
      replayReq.destroy();
    } finally {
      clientReq.destroy();
      hub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

interface WsClient {
  messages: string[];
  close: () => void;
}

function openWs(port: number, token: string): Promise<WsClient> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/?token=${token}`);
    const messages: string[] = [];
    socket.on('message', (raw) => messages.push(String(raw)));
    socket.on('open', () =>
      resolve({
        messages,
        close: () => socket.close(),
      }),
    );
    socket.on('error', reject);
  });
}

describe('server broadcast batching', () => {
  const closers: Array<() => Promise<void>> = [];
  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
  });

  it('delivers ordered merged deltas over WebSocket and flushes on demand', async () => {
    const token = 'sw7-ws-token';
    const server = await startServer({
      port: 0,
      token,
      registry: new CommandRegistry(),
      broadcastWindowMs: 20,
    });
    closers.push(server.close);
    const client = await openWs(server.port, token);
    const deadline = Date.now() + 1500;
    while (!client.messages.some((raw) => raw.includes('"connection_id"'))) {
      if (Date.now() > deadline) throw new Error('hello frame never arrived');
      await tick(5);
    }
    server.broadcast(deltaEnvelope({ id: 'w1', sessionId: 's1', messageId: 'm1', deltaContent: 'A', timestamp: 't1' }));
    server.broadcast(deltaEnvelope({ id: 'w2', sessionId: 's1', messageId: 'm1', deltaContent: 'B', timestamp: 't2' }));
    expect(client.messages.some((raw) => raw.includes('"deltaContent"'))).toBe(false);
    server.flushBroadcasts();
    const flushDeadline = Date.now() + 1500;
    while (!client.messages.some((raw) => raw.includes('"deltaContent"'))) {
      if (Date.now() > flushDeadline) throw new Error('broadcast never arrived');
      await tick(5);
    }
    const deltaFrames = client.messages
      .filter((raw) => raw.includes('"deltaContent"'))
      .map((raw) => JSON.parse(raw) as { event: { data: { deltaContent: string } } });
    expect(deltaFrames).toHaveLength(1);
    expect(deltaFrames[0].event.data.deltaContent).toBe('AB');
    client.close();
  });

  it('releases the pending timer and connections on close', async () => {
    const server = await startServer({
      port: 0,
      token: 'sw7-close-token',
      registry: new CommandRegistry(),
      broadcastWindowMs: 10_000,
    });
    server.broadcast(deltaEnvelope({ id: 'c1', sessionId: 's1', messageId: 'm1', deltaContent: 'z', timestamp: 't1' }));
    const started = Date.now();
    await server.close();
    expect(Date.now() - started).toBeLessThan(1500);
    expect(server.connectionCount()).toBe(0);
    expect(server.sseConnectionCount()).toBe(0);
  });
});
