import { beforeEach, describe, expect, it, vi } from 'vitest';

const wsInvokeMock = vi.hoisted(() =>
  vi.fn(async (_command: string, _params: Record<string, unknown>) => ({}) as unknown),
);

vi.mock('@/protocol/client', () => ({
  wsInvoke: wsInvokeMock,
  onServerEvent: () => () => undefined,
  onSocketStatus: () => () => undefined,
}));

const { sessionActions, sessionStore, flushChatEventQueue } = await import('../frontend/src/stores/sessionStore');

function seedSession(sessionId: string, status = 'completed', isRunning = false): void {
  sessionStore.setState({
    sessions: new Map([
      [
        sessionId,
        {
          id: sessionId,
          cwd: '',
          createdAt: '2026-12-30T10:00:00.000Z',
          updatedAt: '2026-12-30T10:00:00.000Z',
          sessionType: 'general_chat',
          hasUnread: false,
          status,
          isRunning,
        } as never,
      ],
    ]),
    messagesBySession: new Map(),
    runningSessions: {},
    sendErrors: {},
    readStates: new Map(),
  });
}

beforeEach(() => {
  flushChatEventQueue();
  wsInvokeMock.mockReset();
  sessionStore.setState({
    sessions: new Map(),
    messagesBySession: new Map(),
    runningSessions: {},
    sendErrors: {},
    readStates: new Map(),
  });
});

describe('sw7 sessionStore chat event batching', () => {
  it('merges deltas queued in one tick into a single store notification', () => {
    seedSession('sess-1', 'working', true);
    const listener = vi.fn();
    const unsubscribe = sessionStore.subscribe(listener);
    try {
      sessionActions.applyChatEventToSession('sess-1', {
        type: 'message_delta',
        source_type: 'assistant.message_delta',
        data: { messageId: 'm-1', deltaContent: 'Hel' },
      });
      sessionActions.applyChatEventToSession('sess-1', {
        type: 'message_delta',
        source_type: 'assistant.message_delta',
        data: { messageId: 'm-1', deltaContent: 'lo' },
      });
      sessionActions.applyChatEventToSession('sess-1', {
        type: 'message_delta',
        source_type: 'assistant.message_delta',
        data: { messageId: 'm-1', deltaContent: '!' },
      });
      expect(listener).not.toHaveBeenCalled();
      flushChatEventQueue();
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribe();
    }
    const messages = sessionStore.getState().messagesBySession.get('sess-1') ?? [];
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ id: 'm-1', role: 'assistant', content: 'Hello!', status: 'streaming' });
    expect(sessionStore.getState().runningSessions['sess-1']).toBe(true);
  });

  it('flushes implicitly on the next microtask when requestAnimationFrame is unavailable', async () => {
    seedSession('sess-1', 'working', true);
    sessionActions.applyChatEventToSession('sess-1', {
      type: 'message_delta',
      data: { messageId: 'm-1', deltaContent: 'A' },
    });
    sessionActions.applyChatEventToSession('sess-1', {
      type: 'message_delta',
      data: { messageId: 'm-1', deltaContent: 'B' },
    });
    expect(sessionStore.getState().messagesBySession.get('sess-1')).toBeUndefined();
    await Promise.resolve();
    await Promise.resolve();
    const messages = sessionStore.getState().messagesBySession.get('sess-1') ?? [];
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe('AB');
  });

  it('batches each session independently and applies title and running state once', () => {
    seedSession('sess-1', 'completed', false);
    sessionActions.applyChatEventToSession('sess-1', {
      type: 'session.title_changed',
      data: { title: 'Renamed title' },
    });
    sessionActions.applyChatEventToSession('sess-2', {
      type: 'user_message',
      source_type: 'user.message',
      data: { messageId: 'u-1', content: 'question' },
    });
    flushChatEventQueue();
    const state = sessionStore.getState();
    expect(state.sessions.get('sess-1')?.title).toBe('Renamed title');
    expect(state.runningSessions['sess-2']).toBe(true);
    expect(state.messagesBySession.get('sess-2')?.[0]).toMatchObject({ id: 'u-1', content: 'question' });
  });
});

describe('sw7 sessionStore change-scoped updates', () => {
  it('keeps untouched session message arrays intact when one session updates', () => {
    seedSession('sess-1', 'working', true);
    const untouched: unknown[] = [];
    const updated = sessionStore.getState().messagesBySession;
    const withTwo = new Map(updated);
    withTwo.set('sess-2', untouched as never);
    sessionStore.setState({ messagesBySession: withTwo });

    sessionActions.applyChatEventToSession('sess-1', {
      type: 'message_delta',
      data: { messageId: 'm-1', deltaContent: 'x' },
    });
    flushChatEventQueue();

    const next = sessionStore.getState().messagesBySession;
    expect(next).not.toBe(withTwo);
    expect(next.get('sess-2')).toBe(untouched);
    expect(next.get('sess-1')?.[0]).toMatchObject({ content: 'x' });
  });

  it('skips store updates when updateSessionLocal patches identical values', () => {
    seedSession('sess-1', 'working', true);
    const before = sessionStore.getState();
    const listener = vi.fn();
    const unsubscribe = sessionStore.subscribe(listener);
    try {
      sessionActions.updateSessionLocal('sess-1', { status: 'working', isRunning: true });
      expect(listener).not.toHaveBeenCalled();
      expect(sessionStore.getState()).toBe(before);
      sessionActions.updateSessionLocal('sess-1', { status: 'idle' });
      expect(listener).toHaveBeenCalledTimes(1);
      expect(sessionStore.getState().sessions.get('sess-1')?.status).toBe('idle');
    } finally {
      unsubscribe();
    }
  });

  it('skips store updates when upsertSession receives an unchanged record', () => {
    seedSession('sess-1', 'working', true);
    const sealed = {
      id: 'sess-1',
      cwd: '',
      createdAt: '2026-12-30T10:00:00.000Z',
      updatedAt: '2026-12-30T10:00:00.000Z',
      sessionType: 'general_chat',
      status: 'idle',
      isRunning: false,
    };
    sessionActions.upsertSession(sealed);
    const afterFirst = sessionStore.getState().sessions;
    const listener = vi.fn();
    const unsubscribe = sessionStore.subscribe(listener);
    try {
      sessionActions.upsertSession({ ...sealed });
      expect(listener).not.toHaveBeenCalled();
      expect(sessionStore.getState().sessions).toBe(afterFirst);
    } finally {
      unsubscribe();
    }
  });
});
