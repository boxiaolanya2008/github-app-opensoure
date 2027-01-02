import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../backend/src/db', () => {
  interface FakeDb {
    kv: Map<string, string>;
    records: Map<string, { collection: string; id: string; data: string; updated_at: string }>;
  }
  const key = (collection: string, id: string) => `${collection}\u0000${id}`;
  return {
    DEFAULT_DB_PATH: '',
    openDatabase: () => {
      throw new Error('openDatabase is not used by session preference tests');
    },
    readKv: (db: FakeDb, kvKey: string, fallback: unknown) => {
      const value = db.kv.get(kvKey);
      if (value === undefined) return fallback;
      try {
        return JSON.parse(value) as unknown;
      } catch {
        return fallback;
      }
    },
    writeKv: (db: FakeDb, kvKey: string, value: unknown) => {
      db.kv.set(kvKey, JSON.stringify(value));
    },
    deleteKv: (db: FakeDb, kvKey: string) => db.kv.delete(kvKey),
    listRecords: (db: FakeDb, collection: string) =>
      [...db.records.values()]
        .filter((row) => row.collection === collection)
        .sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.id.localeCompare(b.id))
        .map((row) => JSON.parse(row.data) as unknown),
    getRecord: (db: FakeDb, collection: string, id: string) => {
      const row = db.records.get(key(collection, id));
      if (!row) return undefined;
      try {
        return JSON.parse(row.data) as unknown;
      } catch {
        return undefined;
      }
    },
    upsertRecord: (db: FakeDb, collection: string, id: string, data: unknown) => {
      db.records.set(key(collection, id), { collection, id, data: JSON.stringify(data), updated_at: new Date().toISOString() });
    },
    deleteRecord: (db: FakeDb, collection: string, id: string) => db.records.delete(key(collection, id)),
    countRecords: (db: FakeDb, collection: string) => [...db.records.values()].filter((row) => row.collection === collection).length,
    listCollections: (db: FakeDb) => [...new Set([...db.records.values()].map((row) => row.collection))].sort(),
  };
});

const wsInvokeMock = vi.hoisted(() =>
  vi.fn(async (_command: string, _params: Record<string, unknown>) => ({}) as unknown),
);

vi.mock('../frontend/src/protocol/client', () => ({
  wsInvoke: wsInvokeMock,
  onServerEvent: () => () => undefined,
  onSocketStatus: () => () => undefined,
}));

const startRunCalls = vi.hoisted(() => [] as Array<{ sessionId: string; text: string; options: Record<string, unknown> }>);

vi.mock('../backend/src/engine/index', () => ({
  createAgentEngine: () => ({
    startRun: (sessionId: string, text: string, options: Record<string, unknown> = {}) => {
      startRunCalls.push({ sessionId, text, options });
      return {
        runId: 'run-1',
        sessionId,
        userMessageId: 'user-1',
        assistantMessageId: 'assistant-1',
        modelId: String(options.modelId ?? 'gpt-4o'),
      };
    },
    cancelRun: () => false,
    isRunning: () => false,
    listModels: () => [{ id: 'gpt-4o', name: 'gpt-4o', provider: 'openai', description: '' }],
    updatePlan: () => true,
    setTodos: () => true,
    dispose: () => undefined,
  }),
}));

vi.mock('../backend/src/engine/llmClient', () => ({
  defaultModelId: () => 'gpt-4o',
  readActiveModelId: () => 'gpt-4o',
  resolveModelSelection: (_db: unknown, model?: string) => ({
    modelId: model ?? 'gpt-4o',
    model: model ?? 'gpt-4o',
    provider: { id: 'prov-1', name: 'Fake', kind: 'openai' },
  }),
  streamChat: () => Promise.resolve({ content: '', toolCalls: [] }),
}));

const {
  SESSION_COMMANDS,
  SESSION_EVENTS,
  SESSION_REASONING_EFFORTS,
  normalizeContextWindowSelection,
  normalizeReasoningEffort,
  normalizeSessionRecord,
} = await import('../shared/src/domain/sessions');
const { CommandRegistry } = await import('../backend/src/registry');
const { registerCommands } = await import('../backend/src/commands/sessions');
import type { CommandContext } from '../backend/src/registry';

function createFakeDb() {
  return {
    kv: new Map<string, string>(),
    records: new Map<string, { collection: string; id: string; data: string; updated_at: string }>(),
    prepare: () => ({ run: () => undefined }),
  };
}

type FakeDb = ReturnType<typeof createFakeDb>;

function putRecord(db: FakeDb, collection: string, id: string, data: unknown): void {
  db.records.set(`${collection}\u0000${id}`, {
    collection,
    id,
    data: JSON.stringify(data),
    updated_at: '2026-12-30T00:00:00.000Z',
  });
}

const ctx: CommandContext = { clientId: 'test', send: () => undefined, broadcast: () => undefined };

function createHarness() {
  const db = createFakeDb();
  const broadcasts: Array<Record<string, unknown>> = [];
  const registry = new CommandRegistry();
  registerCommands(registry, { db: db as never, broadcast: (payload) => broadcasts.push(payload as Record<string, unknown>) });
  const dispatch = (type: string, params: Record<string, unknown>) =>
    registry.dispatch(type, params, ctx) as Promise<Record<string, unknown>>;
  return { db, broadcasts, dispatch };
}

function readFile(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

describe('session preference contract (shared)', () => {
  it('exposes the session preference command and effort scale', () => {
    expect(SESSION_COMMANDS.setSessionPreferences).toBe('session_set_preferences');
    expect([...SESSION_REASONING_EFFORTS]).toEqual(['low', 'high', 'max']);
  });

  it('normalizes known effort values and rejects unknown ones', () => {
    expect(normalizeReasoningEffort('low')).toBe('low');
    expect(normalizeReasoningEffort(' HIGH ')).toBe('high');
    expect(normalizeReasoningEffort('max')).toBe('max');
    expect(normalizeReasoningEffort('ultra')).toBeUndefined();
    expect(normalizeReasoningEffort(null)).toBeUndefined();
  });

  it('normalizes context window selections and treats null as inherit', () => {
    expect(normalizeContextWindowSelection(200000)).toBe(200000);
    expect(normalizeContextWindowSelection('128000')).toBe(128000);
    expect(normalizeContextWindowSelection(null)).toBeNull();
    expect(normalizeContextWindowSelection('')).toBeNull();
    expect(normalizeContextWindowSelection('abc')).toBeUndefined();
    expect(normalizeContextWindowSelection(-1)).toBeUndefined();
  });

  it('keeps valid preferences on session records and drops invalid ones', () => {
    const valid = normalizeSessionRecord({ id: 's1', reasoningEffort: 'MAX', contextWindow: 128000 });
    expect(valid?.reasoningEffort).toBe('max');
    expect(valid?.contextWindow).toBe(128000);
    const cleared = normalizeSessionRecord({ id: 's2', reasoningEffort: 'bogus', contextWindow: null });
    expect(cleared?.reasoningEffort).toBeUndefined();
    expect('reasoningEffort' in (cleared ?? {})).toBe(false);
    expect(cleared?.contextWindow).toBeNull();
    const invalidContext = normalizeSessionRecord({ id: 's3', contextWindow: 'nope' });
    expect('contextWindow' in (invalidContext ?? {})).toBe(false);
  });
});

describe('session preference persistence (backend commands)', () => {
  beforeEach(() => {
    startRunCalls.length = 0;
  });

  it('persists reasoningEffort and contextWindow via session_set_preferences and broadcasts session_updated', async () => {
    const { db, broadcasts, dispatch } = createHarness();
    putRecord(db, 'sessions', 'sess-1', { id: 'sess-1', sessionType: 'general_chat', cwd: '' });

    const response = await dispatch(SESSION_COMMANDS.setSessionPreferences, {
      session_id: 'sess-1',
      reasoningEffort: 'high',
      contextWindow: 200000,
    });

    expect(response.session).toMatchObject({ reasoningEffort: 'high', contextWindow: 200000 });
    const updatedBroadcast = broadcasts.find((entry) => entry.type === SESSION_EVENTS.updated);
    expect(updatedBroadcast?.session).toMatchObject({ reasoningEffort: 'high', contextWindow: 200000 });

    const reloaded = await dispatch(SESSION_COMMANDS.getSession, { session_id: 'sess-1' });
    expect(reloaded.session).toMatchObject({ reasoningEffort: 'high', contextWindow: 200000 });
  });

  it('falls back to inherit for unknown effort and clears context window with null', async () => {
    const { db, dispatch } = createHarness();
    putRecord(db, 'sessions', 'sess-2', {
      id: 'sess-2',
      sessionType: 'general_chat',
      cwd: '',
      reasoningEffort: 'max',
      contextWindow: 128000,
    });

    const response = await dispatch(SESSION_COMMANDS.setSessionPreferences, {
      session_id: 'sess-2',
      reasoningEffort: 'turbo',
      contextWindow: null,
    });

    const session = response.session as Record<string, unknown>;
    expect(session.reasoningEffort).toBeUndefined();
    expect('reasoningEffort' in session).toBe(false);
    expect(session.contextWindow).toBeNull();
  });

  it('accepts preference updates through update_session', async () => {
    const { db, dispatch } = createHarness();
    putRecord(db, 'sessions', 'sess-3', { id: 'sess-3', sessionType: 'general_chat', cwd: '' });

    const response = await dispatch(SESSION_COMMANDS.updateSession, {
      session_id: 'sess-3',
      reasoningEffort: 'low',
      contextWindow: '1000000',
    });
    expect(response.session).toMatchObject({ reasoningEffort: 'low', contextWindow: 1000000 });
  });

  it('validates preferences on send_message and forwards them to the engine', async () => {
    const { db, dispatch } = createHarness();
    putRecord(db, 'sessions', 'sess-4', {
      id: 'sess-4',
      sessionType: 'general_chat',
      cwd: '',
      model: 'gpt-4o',
      modelId: 'gpt-4o',
    });

    await dispatch(SESSION_COMMANDS.sendMessage, {
      session_id: 'sess-4',
      text: 'hello',
      reasoningEffort: 'max',
      contextWindow: 128000,
    });

    expect(startRunCalls).toHaveLength(1);
    expect(startRunCalls[0].options).toMatchObject({ reasoningEffort: 'max', contextWindow: 128000 });

    const reloaded = await dispatch(SESSION_COMMANDS.getSession, { session_id: 'sess-4' });
    expect(reloaded.session).toMatchObject({ reasoningEffort: 'max', contextWindow: 128000 });
  });

  it('uses stored preferences on later sends when params omit them', async () => {
    const { db, dispatch } = createHarness();
    putRecord(db, 'sessions', 'sess-5', {
      id: 'sess-5',
      sessionType: 'general_chat',
      cwd: '',
      model: 'gpt-4o',
      modelId: 'gpt-4o',
      reasoningEffort: 'high',
      contextWindow: 200000,
    });

    await dispatch(SESSION_COMMANDS.sendMessage, { session_id: 'sess-5', text: 'next' });

    expect(startRunCalls).toHaveLength(1);
    expect(startRunCalls[0].options).toMatchObject({ reasoningEffort: 'high', contextWindow: 200000 });
  });
});

describe('session preference frontend and engine plumbing', () => {
  it('engine forwards reasoningEffort and contextWindow to streamChat', () => {
    const engine = readFile('backend/src/engine/index.ts');
    expect(engine).toMatch(/run\.options\.reasoningEffort/);
    expect(engine).toMatch(/run\.options\.contextWindow/);
    const llmClient = readFile('backend/src/engine/llmClient.ts');
    expect(llmClient).toMatch(/normalizeReasoningEffort\(extra\.reasoningEffort\)/);
    expect(llmClient).toMatch(/normalizeContextWindow\(extra\.contextWindow\)/);
  });

  it('sessionStore stores preferences optimistically and sends them with messages', () => {
    const store = readFile('frontend/src/stores/sessionStore.ts');
    expect(store).toMatch(/async function setSessionPreferences\(/);
    expect(store).toMatch(/SESSION_COMMANDS\.setSessionPreferences/);
    expect(store).toMatch(/options\.reasoningEffort/);
    expect(store).toMatch(/options\.contextWindow/);
    expect(store).toMatch(/reasoningEffort: options\.reasoningEffort/);
    expect(store).toMatch(/contextWindow: options\.contextWindow/);
    expect(store).toMatch(/setSessionPreferences,/);
  });

  it('ChatDetailPage passes session effort/context and handlers to ConversationStatusBar', () => {
    const page = readFile('frontend/src/pages/ChatDetailPage.tsx');
    expect(page).toMatch(/session\?\.reasoningEffort/);
    expect(page).toMatch(/session\?\.contextWindow/);
    expect(page).toMatch(/reasoningEffort=\{reasoningEffort\}/);
    expect(page).toMatch(/contextWindow=\{contextWindow\}/);
    expect(page).toMatch(/onSelectEffort=\{handleSelectEffort\}/);
    expect(page).toMatch(/onSelectContextWindow=\{handleSelectContextWindow\}/);
    expect(page).toMatch(/\(effort: string \| null\)/);
    expect(page).toMatch(/\(windowSize: number \| null\)/);
    expect(page).toMatch(/sessionActions\.setSessionPreferences\(sessionId, \{ reasoningEffort: effort \}\)/);
    expect(page).toMatch(/sessionActions\.setSessionPreferences\(sessionId, \{ contextWindow: windowSize \}\)/);
  });

  it('ChatDetailPage persists model and mode selections and restores them from the session', () => {
    const page = readFile('frontend/src/pages/ChatDetailPage.tsx');
    expect(page).toMatch(/session\?\.currentMode as ComposerMode \| undefined\) \?\? 'interactive'/);
    expect(page).toMatch(/setMode\(storedMode as ComposerMode\)/);
    expect(page).toMatch(/sessionActions\.setSessionPreferences\(sessionId, \{ modelId \}\)/);
    expect(page).toMatch(/sessionActions\.setSessionPreferences\(sessionId, \{ mode: nextMode \}\)/);
    expect(page).toMatch(/onModelChange=\{handleSelectModel\}/);
    expect(page).toMatch(/onSelectModel=\{handleSelectModel\}/);
    expect(page).toMatch(/onModeChange=\{handleSelectMode\}/);
  });

  it('sessionStore.setSessionPreferences sends model_id and mode and rolls back on failure', async () => {
    const storeSource = readFile('frontend/src/stores/sessionStore.ts');
    expect(storeSource).toMatch(/modelId\?: string;/);
    expect(storeSource).toMatch(/mode\?: string;/);
    expect(storeSource).toMatch(/model_id: modelValue, model: modelValue/);
    expect(storeSource).toMatch(/mode: modeValue/);

    wsInvokeMock.mockReset();
    const { sessionStore, sessionActions } = await import('../frontend/src/stores/sessionStore');
    const previousSessions = sessionStore.getState().sessions;
    sessionStore.setState({
      sessions: new Map([
        [
          'sess-prefs',
          {
            id: 'sess-prefs',
            cwd: '',
            createdAt: '2026-12-30T10:00:00.000Z',
            updatedAt: '2026-12-30T10:00:00.000Z',
            sessionType: 'general_chat',
            hasUnread: false,
            currentMode: 'interactive',
            modelId: 'model-a',
          } as never,
        ],
      ]),
    });
    try {
      wsInvokeMock.mockResolvedValueOnce({ session_id: 'sess-prefs', session: null });
      await sessionActions.setSessionPreferences('sess-prefs', { modelId: 'model-b', mode: 'plan' });
      expect(wsInvokeMock).toHaveBeenCalledWith(
        SESSION_COMMANDS.setSessionPreferences,
        expect.objectContaining({ session_id: 'sess-prefs', model_id: 'model-b', model: 'model-b', mode: 'plan' }),
      );
      expect(sessionStore.getState().sessions.get('sess-prefs')).toMatchObject({ modelId: 'model-b', currentMode: 'plan' });

      wsInvokeMock.mockRejectedValueOnce(new Error('offline'));
      await expect(sessionActions.setSessionPreferences('sess-prefs', { modelId: 'model-c', mode: 'autopilot' })).rejects.toThrow('offline');
      expect(sessionStore.getState().sessions.get('sess-prefs')).toMatchObject({ modelId: 'model-b', currentMode: 'plan' });
    } finally {
      sessionStore.setState({ sessions: previousSessions });
    }
  });

  it('ChatDetailPage passes the active workspace to MessageComposer for mentions and Library', () => {
    const page = readFile('frontend/src/pages/ChatDetailPage.tsx');
    expect(page).toMatch(/state\.activeWorkspaceId/);
    expect(page).toMatch(/workspaceId=\{session\?\.workspaceId \?\? activeWorkspaceId \?\? undefined\}/);
  });

  it('engine persists token usage totals onto the session record', () => {
    const engine = readFile('backend/src/engine/index.ts');
    expect(engine).toMatch(/accumulateSessionTokenUsage\(db, run\.sessionId, usage\)/);
    expect(engine).toMatch(/totalInputTokens/);
    expect(engine).toMatch(/totalCachedTokens/);
    expect(engine).toMatch(/totalReasoningTokens/);
    expect(engine).toMatch(/tokenUsage: next/);
  });
});

describe('engine request preference mapping', () => {
  it('writes reasoning_effort and output_config only for supporting models', async () => {
    const realClient = (await vi.importActual('../backend/src/engine/llmClient')) as {
      streamChat: (options: Record<string, unknown>) => Promise<unknown>;
    };
    const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        requests.push({ url: req.url ?? '', body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown> });
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
      });
    });
    const port = await new Promise<number>((resolvePort) => {
      server.listen(0, '127.0.0.1', () => resolvePort((server.address() as { port: number }).port));
    });
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      await realClient.streamChat({
        provider: { id: 'p1', name: 'Fake', kind: 'openai', baseUrl, apiKey: 'sk', models: ['o1-test'], enabled: true },
        model: 'o1-test',
        messages: [{ role: 'user', content: 'hi' }],
        reasoningEffort: 'high',
        contextWindow: 128000,
      });
      await realClient.streamChat({
        provider: { id: 'p1', name: 'Fake', kind: 'openai', baseUrl, apiKey: 'sk', models: ['gpt-4o'], enabled: true },
        model: 'gpt-4o',
        messages: [{ role: 'user', content: 'hi' }],
        reasoningEffort: 'high',
      });
      await realClient.streamChat({
        provider: { id: 'p2', name: 'Claude', kind: 'anthropic', baseUrl: `${baseUrl}/v1`, apiKey: 'sk', models: ['claude-test'], enabled: true },
        model: 'claude-test',
        messages: [{ role: 'user', content: 'hi' }],
        reasoningEffort: 'max',
      });
    } finally {
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    }
    expect(requests).toHaveLength(3);
    expect(requests[0].body.reasoning_effort).toBe('high');
    expect(requests[0].body.max_tokens).toBe(8192);
    expect(requests[1].body.reasoning_effort).toBeUndefined();
    expect(requests[2].body.output_config).toEqual({ effort: 'max' });
  });
});
