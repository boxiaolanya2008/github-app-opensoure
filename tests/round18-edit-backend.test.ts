import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeRow {
  collection: string;
  id: string;
  data: string;
  updated_at: string;
}

interface FakeDbState {
  records: Map<string, FakeRow>;
  kv: Map<string, string>;
}

const state = vi.hoisted(() => ({
  db: {
    records: new Map<string, FakeRow>(),
    kv: new Map<string, string>(),
  } as FakeDbState,
  streamRounds: [] as Array<{ chunks?: string[]; content?: string; toolCalls?: Array<Record<string, unknown>> }>,
}));

const rowKey = (collection: string, id: string) => `${collection}\u0000${id}`;

vi.mock('../backend/src/db', () => {
  return {
    DEFAULT_DB_PATH: '',
    openDatabase: () => {
      throw new Error('openDatabase is not used by edit backend tests');
    },
    readKv: (db: FakeDbState, kvKey: string, fallback: unknown) => {
      const value = db.kv.get(kvKey);
      return value === undefined ? fallback : (JSON.parse(value) as unknown);
    },
    writeKv: (db: FakeDbState, kvKey: string, value: unknown) => {
      db.kv.set(kvKey, JSON.stringify(value));
    },
    deleteKv: (db: FakeDbState, kvKey: string) => db.kv.delete(kvKey),
    listRecords: (db: FakeDbState, collection: string) =>
      [...db.records.values()]
        .filter((row) => row.collection === collection)
        .sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.id.localeCompare(b.id))
        .map((row) => JSON.parse(row.data) as unknown),
    getRecord: (db: FakeDbState, collection: string, id: string) => {
      const row = db.records.get(rowKey(collection, id));
      return row ? (JSON.parse(row.data) as unknown) : undefined;
    },
    upsertRecord: (db: FakeDbState, collection: string, id: string, data: unknown) => {
      db.records.set(rowKey(collection, id), {
        collection,
        id,
        data: JSON.stringify(data),
        updated_at: new Date().toISOString(),
      });
    },
    deleteRecord: (db: FakeDbState, collection: string, id: string) => db.records.delete(rowKey(collection, id)),
    countRecords: (db: FakeDbState, collection: string) =>
      [...db.records.values()].filter((row) => row.collection === collection).length,
    listCollections: (db: FakeDbState) => [...new Set([...db.records.values()].map((row) => row.collection))].sort(),
  };
});

const fakeProvider = {
  id: 'prov-1',
  name: 'Fake Provider',
  kind: 'openai',
  apiKey: 'test-key',
  baseUrl: 'http://localhost',
  models: ['fake-model'],
};

vi.mock('../backend/src/engine/llmClient', () => ({
  defaultModelId: () => 'fake-model',
  readActiveModelId: () => 'fake-model',
  listModelOptions: () => [],
  resolveModelSelection: () => ({ modelId: 'fake-model', model: 'fake-model', provider: fakeProvider }),
  resolveModelForRun: () => Promise.resolve({ modelId: 'fake-model', model: 'fake-model', provider: fakeProvider }),
  streamChat: async (options: { onDelta?: (text: string) => void }) => {
    const round = state.streamRounds.shift();
    if (!round) throw new Error('unexpected streamChat call');
    for (const chunk of round.chunks ?? []) options.onDelta?.(chunk);
    return {
      content: round.content ?? (round.chunks ?? []).join(''),
      toolCalls: round.toolCalls ?? [],
    };
  },
}));

const {
  SESSION_COMMANDS,
  SESSION_EVENTS,
  classifyFileToolOperation,
  planFileRevert,
  revertEditInContent,
} = await import('../shared/src/domain/sessions');
const { CommandRegistry } = await import('../backend/src/registry');
const { registerCommands } = await import('../backend/src/commands/sessions');
const { createAgentEngine } = await import('../backend/src/engine/index');
import type { CommandContext } from '../backend/src/registry';

const ctx: CommandContext = { clientId: 'test', send: () => undefined, broadcast: () => undefined };

function makeFakeDb(db: FakeDbState) {
  return {
    kv: db.kv,
    records: db.records,
    prepare: (sql: string) => ({
      run: (...args: unknown[]) => {
        if (/DELETE FROM records/i.test(sql) && args.length === 2) {
          db.records.delete(rowKey(String(args[0]), String(args[1])));
        }
        return { changes: 1 };
      },
    }),
  };
}

function putRecord(collection: string, id: string, data: unknown): void {
  state.db.records.set(rowKey(collection, id), {
    collection,
    id,
    data: JSON.stringify(data),
    updated_at: new Date().toISOString(),
  });
}

function putMessage(id: string, message: Record<string, unknown>): void {
  putRecord('messages', id, { id, sessionId: 'sess-1', ...message });
}

function storedMessages(): Array<Record<string, unknown>> {
  return [...state.db.records.values()]
    .filter((row) => row.collection === 'messages')
    .map((row) => JSON.parse(row.data) as Record<string, unknown>)
    .sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
}

function seedBaseline(messages: Array<Record<string, unknown>>): void {
  putRecord('sessions', 'sess-1', {
    id: 'sess-1',
    sessionType: 'general_chat',
    cwd: workDir,
    modelId: 'fake-model',
    model: 'fake-model',
    status: 'completed',
    isRunning: false,
  });
  putMessage('m-user', { role: 'user', kind: 'text', content: 'first question', createdAt: '2026-12-30T10:00:00.000Z' });
  for (const message of messages) putMessage(String(message.id), message);
}

function createHarness() {
  const db = makeFakeDb(state.db);
  const broadcasts: Array<Record<string, unknown>> = [];
  const registry = new CommandRegistry();
  registerCommands(registry, { db: db as never, broadcast: (payload) => broadcasts.push(payload as Record<string, unknown>) });
  const dispatch = async (type: string, params: Record<string, unknown>) => {
    const result = await registry.dispatch(type, params, ctx);
    return result as Record<string, unknown>;
  };
  return { db, broadcasts, dispatch };
}

let workDir = '';
let extraDirs: string[] = [];

beforeEach(() => {
  state.db.records.clear();
  state.db.kv.clear();
  state.streamRounds.length = 0;
  workDir = mkdtempSync(join(tmpdir(), 'r18-edit-backend-'));
  extraDirs = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of [workDir, ...extraDirs]) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // temp directories are best-effort cleanup
    }
  }
});

describe('session_edit_message contract', () => {
  it('exposes the edit command constant', () => {
    expect(SESSION_COMMANDS.editMessage).toBe('session_edit_message');
  });
});

describe('session_edit_message command', () => {
  it('truncates later messages, updates the user text and restarts the run', async () => {
    seedBaseline([
      { id: 'm-tool', role: 'tool', kind: 'tool_call', toolName: 'read_file', toolCallId: 'c1', arguments: { path: 'a.txt' }, content: '{}', createdAt: '2026-12-30T10:00:01.000Z' },
      { id: 'm-assistant', role: 'assistant', kind: 'text', content: 'answer', createdAt: '2026-12-30T10:00:02.000Z' },
      { id: 'm-error', role: 'assistant', kind: 'error', status: 'error', content: 'boom', createdAt: '2026-12-30T10:00:03.000Z' },
    ]);
    state.streamRounds.push({ chunks: ['fresh answer'] });
    const { broadcasts, dispatch } = createHarness();

    const response = await dispatch(SESSION_COMMANDS.editMessage, {
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited question',
    });

    expect(response.text).toBe('edited question');
    expect(response.restarted).toBe(true);
    expect(response.removed_message_ids).toEqual(['m-tool', 'm-assistant', 'm-error']);
    expect(response.warnings).toEqual([]);
    expect(response.reverted_files).toEqual([]);
    expect(response.revertible_files).toEqual([]);

    const persisted = storedMessages();
    expect(persisted.some((message) => message.id === 'm-tool')).toBe(false);
    expect(persisted.some((message) => message.id === 'm-assistant')).toBe(false);
    expect(persisted.some((message) => message.id === 'm-error')).toBe(false);
    const userMessage = persisted.find((message) => message.id === 'm-user');
    expect(userMessage?.content).toBe('edited question');
    expect((response.session as Record<string, unknown>).lastMessagePreview).toBe('edited question');
    expect(broadcasts.some((entry) => entry.type === SESSION_EVENTS.updated)).toBe(true);

    await vi.waitFor(() => {
      const assistant = storedMessages().find((message) => message.role === 'assistant');
      expect(assistant?.content).toBe('fresh answer');
    });
  });

  it('supports restart:false and leaves the session idle', async () => {
    seedBaseline([{ id: 'm-assistant', role: 'assistant', kind: 'text', content: 'answer', createdAt: '2026-12-30T10:00:02.000Z' }]);
    const { dispatch } = createHarness();
    const response = await dispatch(SESSION_COMMANDS.editMessage, {
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited without restart',
      restart: false,
    });
    expect(response.restarted).toBe(false);
    expect((response.session as Record<string, unknown>).status).toBe('idle');
    expect(state.streamRounds.length).toBe(0);
  });

  it('rejects missing session, missing message and non-user messages', async () => {
    seedBaseline([{ id: 'm-assistant', role: 'assistant', kind: 'text', content: 'answer', createdAt: '2026-12-30T10:00:02.000Z' }]);
    const { dispatch } = createHarness();
    await expect(dispatch(SESSION_COMMANDS.editMessage, { session_id: 'missing', message_id: 'm-user', text: 'x' })).rejects.toThrow(/Session not found/);
    await expect(dispatch(SESSION_COMMANDS.editMessage, { session_id: 'sess-1', message_id: 'nope', text: 'x' })).rejects.toThrow(/Message not found/);
    await expect(dispatch(SESSION_COMMANDS.editMessage, { session_id: 'sess-1', message_id: 'm-assistant', text: 'x' })).rejects.toThrow(/Only user messages/);
    await expect(dispatch(SESSION_COMMANDS.editMessage, { session_id: 'sess-1', message_id: 'm-user', text: '   ' })).rejects.toThrow(/Message text is required/);
  });

  it('does not modify files when revertCode is false', async () => {
    const file = join(workDir, 'keep.txt');
    writeFileSync(file, 'changed by tool', 'utf8');
    seedBaseline([
      {
        id: 'm-tool',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'write_file',
        toolCallId: 'c1',
        arguments: { path: 'keep.txt', content: 'changed by tool' },
        fileSnapshots: [{ path: 'keep.txt', root: workDir, existed: true, content: 'original', capturedAt: '2026-12-30T10:00:01.000Z' }],
        content: '{}',
        createdAt: '2026-12-30T10:00:01.000Z',
      },
    ]);
    const { dispatch } = createHarness();
    const response = await dispatch(SESSION_COMMANDS.editMessage, {
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited',
      revertCode: false,
      restart: false,
    });
    expect(response.reverted_files).toEqual([]);
    expect(response.revertible_files).toEqual([{ path: 'keep.txt' }]);
    expect(readFileSync(file, 'utf8')).toBe('changed by tool');
  });

  it('lists all revertible files from trailing file tool calls without modifying them', async () => {
    const existing = join(workDir, 'existing.txt');
    const created = join(workDir, 'created.txt');
    writeFileSync(existing, 'after edit', 'utf8');
    seedBaseline([
      {
        id: 'm-tool-1',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'edit_file',
        toolCallId: 'c1',
        arguments: { path: 'existing.txt', old_string: 'before', new_string: 'after edit' },
        content: '{}',
        createdAt: '2026-12-30T10:00:01.000Z',
      },
      {
        id: 'm-tool-2',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'write_file',
        toolCallId: 'c2',
        arguments: { path: 'created.txt', content: 'brand new' },
        fileSnapshots: [{ path: 'created.txt', root: workDir, existed: false, capturedAt: '2026-12-30T10:00:02.000Z' }],
        content: '{}',
        createdAt: '2026-12-30T10:00:02.000Z',
      },
      {
        id: 'm-assistant',
        role: 'assistant',
        kind: 'text',
        content: 'done',
        createdAt: '2026-12-30T10:00:03.000Z',
      },
    ]);
    const { dispatch } = createHarness();
    const response = await dispatch(SESSION_COMMANDS.editMessage, {
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited',
      restart: false,
    });
    expect(response.revertible_files).toEqual([{ path: 'existing.txt' }, { path: 'created.txt' }]);
    expect(response.reverted_files).toEqual([]);
    expect(existsSync(created)).toBe(false);
    expect(readFileSync(existing, 'utf8')).toBe('after edit');
  });
});

describe('session_revert_files command', () => {
  it('exposes the revert command constant', () => {
    expect(SESSION_COMMANDS.revertMessageFiles).toBe('session_revert_files');
  });

  it('reverts only the requested files from the trailing tool calls', async () => {
    const existing = join(workDir, 'existing.txt');
    const created = join(workDir, 'created.txt');
    writeFileSync(existing, 'after edit', 'utf8');
    writeFileSync(created, 'brand new', 'utf8');
    seedBaseline([
      {
        id: 'm-tool-1',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'edit_file',
        toolCallId: 'c1',
        arguments: { path: 'existing.txt', old_string: 'before', new_string: 'after edit' },
        fileSnapshots: [{ path: 'existing.txt', root: workDir, existed: true, content: 'before', capturedAt: '2026-12-30T10:00:01.000Z' }],
        content: '{}',
        createdAt: '2026-12-30T10:00:01.000Z',
      },
      {
        id: 'm-tool-2',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'write_file',
        toolCallId: 'c2',
        arguments: { path: 'created.txt', content: 'brand new' },
        fileSnapshots: [{ path: 'created.txt', root: workDir, existed: false, capturedAt: '2026-12-30T10:00:02.000Z' }],
        content: '{}',
        createdAt: '2026-12-30T10:00:02.000Z',
      },
      {
        id: 'm-assistant',
        role: 'assistant',
        kind: 'text',
        content: 'done',
        createdAt: '2026-12-30T10:00:03.000Z',
      },
    ]);
    const { dispatch } = createHarness();
    const response = await dispatch(SESSION_COMMANDS.revertMessageFiles, {
      session_id: 'sess-1',
      message_id: 'm-user',
      files: ['existing.txt'],
    });
    expect(response).toEqual({
      session_id: 'sess-1',
      reverted_files: [{ path: 'existing.txt', action: 'restored' }],
      warnings: [],
    });
    expect(readFileSync(existing, 'utf8')).toBe('before');
    expect(readFileSync(created, 'utf8')).toBe('brand new');
    expect(storedMessages().some((message) => message.id === 'm-tool-1')).toBe(true);
  });

  it('warns for requested files that have no recorded operation and for message scoped targets', async () => {
    const created = join(workDir, 'created.txt');
    writeFileSync(created, 'brand new', 'utf8');
    seedBaseline([
      {
        id: 'm-tool-1',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'write_file',
        toolCallId: 'c1',
        arguments: { path: 'created.txt', content: 'brand new' },
        fileSnapshots: [{ path: 'created.txt', root: workDir, existed: false, capturedAt: '2026-12-30T10:00:01.000Z' }],
        content: '{}',
        createdAt: '2026-12-30T10:00:01.000Z',
      },
      {
        id: 'm-assistant',
        role: 'assistant',
        kind: 'text',
        content: 'done',
        createdAt: '2026-12-30T10:00:02.000Z',
      },
    ]);
    const { dispatch } = createHarness();
    const response = await dispatch(SESSION_COMMANDS.revertMessageFiles, {
      session_id: 'sess-1',
      message_id: 'm-assistant',
      files: ['created.txt', 'missing.txt'],
    });
    expect(response.reverted_files).toEqual([]);
    expect(response.warnings.some((warning) => String(warning).includes('missing.txt'))).toBe(true);
    expect(existsSync(created)).toBe(true);

    const wholeSession = await dispatch(SESSION_COMMANDS.revertMessageFiles, {
      session_id: 'sess-1',
      files: ['./created.txt'],
    });
    expect(wholeSession.reverted_files).toEqual([{ path: 'created.txt', action: 'deleted' }]);
    expect(existsSync(created)).toBe(false);
  });

  it('rejects missing session, missing message and empty file list', async () => {
    seedBaseline([]);
    const { dispatch } = createHarness();
    await expect(dispatch(SESSION_COMMANDS.revertMessageFiles, { session_id: 'missing', files: ['a.txt'] })).rejects.toThrow(/Session not found/);
    await expect(dispatch(SESSION_COMMANDS.revertMessageFiles, { session_id: 'sess-1', message_id: 'nope', files: ['a.txt'] })).rejects.toThrow(/Message not found/);
    await expect(dispatch(SESSION_COMMANDS.revertMessageFiles, { session_id: 'sess-1', files: [] })).rejects.toThrow(/files is required/);
  });

  it('reverts files after session_edit_message already removed the trailing messages', async () => {
    const existing = join(workDir, 'existing.txt');
    const created = join(workDir, 'created.txt');
    writeFileSync(existing, 'after edit', 'utf8');
    writeFileSync(created, 'brand new', 'utf8');
    seedBaseline([
      {
        id: 'm-tool-1',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'edit_file',
        toolCallId: 'c1',
        arguments: { path: 'existing.txt', old_string: 'before', new_string: 'after edit' },
        fileSnapshots: [{ path: 'existing.txt', root: workDir, existed: true, content: 'before', capturedAt: '2026-12-30T10:00:01.000Z' }],
        content: '{}',
        createdAt: '2026-12-30T10:00:01.000Z',
      },
      {
        id: 'm-tool-2',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'write_file',
        toolCallId: 'c2',
        arguments: { path: 'created.txt', content: 'brand new' },
        fileSnapshots: [{ path: 'created.txt', root: workDir, existed: false, capturedAt: '2026-12-30T10:00:02.000Z' }],
        content: '{}',
        createdAt: '2026-12-30T10:00:02.000Z',
      },
      {
        id: 'm-assistant',
        role: 'assistant',
        kind: 'text',
        content: 'done',
        createdAt: '2026-12-30T10:00:03.000Z',
      },
    ]);
    const { dispatch } = createHarness();
    const edited = await dispatch(SESSION_COMMANDS.editMessage, {
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited',
      restart: false,
    });
    expect(edited.revertible_files).toEqual([{ path: 'existing.txt' }, { path: 'created.txt' }]);
    expect(storedMessages().some((message) => message.id === 'm-tool-1')).toBe(false);

    const reverted = await dispatch(SESSION_COMMANDS.revertMessageFiles, {
      session_id: 'sess-1',
      files: ['created.txt'],
    });
    expect(reverted).toEqual({
      session_id: 'sess-1',
      reverted_files: [{ path: 'created.txt', action: 'deleted' }],
      warnings: [],
    });
    expect(existsSync(created)).toBe(false);
    expect(readFileSync(existing, 'utf8')).toBe('after edit');

    const remaining = await dispatch(SESSION_COMMANDS.revertMessageFiles, {
      session_id: 'sess-1',
      files: ['existing.txt'],
    });
    expect(remaining.reverted_files).toEqual([{ path: 'existing.txt', action: 'restored' }]);
    expect(readFileSync(existing, 'utf8')).toBe('before');

    const again = await dispatch(SESSION_COMMANDS.revertMessageFiles, {
      session_id: 'sess-1',
      files: ['existing.txt'],
    });
    expect(again.reverted_files).toEqual([]);
    expect(again.warnings.some((warning) => String(warning).includes('existing.txt'))).toBe(true);
  });
});

describe('session_set_preferences mode and model persistence', () => {
  it('saves model, reasoningEffort, contextWindow and mode and broadcasts mode_changed', async () => {
    putRecord('sessions', 'sess-1', { id: 'sess-1', sessionType: 'general_chat', cwd: workDir });
    const { broadcasts, dispatch } = createHarness();
    const response = await dispatch(SESSION_COMMANDS.setSessionPreferences, {
      session_id: 'sess-1',
      model: 'model-x',
      reasoningEffort: 'max',
      contextWindow: 512000,
      mode: 'plan',
    });
    expect(response.session).toMatchObject({
      model: 'model-x',
      modelId: 'model-x',
      reasoningEffort: 'max',
      contextWindow: 512000,
      currentMode: 'plan',
    });
    expect(broadcasts.some((entry) => entry.type === SESSION_EVENTS.updated)).toBe(true);
    expect(broadcasts.some((entry) => entry.type === SESSION_EVENTS.modeChanged && entry.mode === 'plan')).toBe(true);
  });

  it('accepts mode updates through update_session', async () => {
    putRecord('sessions', 'sess-1', { id: 'sess-1', sessionType: 'general_chat', cwd: workDir });
    const { broadcasts, dispatch } = createHarness();
    const response = await dispatch(SESSION_COMMANDS.updateSession, { session_id: 'sess-1', mode: 'agent' });
    expect(response.session).toMatchObject({ currentMode: 'agent' });
    expect(broadcasts.some((entry) => entry.type === SESSION_EVENTS.modeChanged && entry.mode === 'agent')).toBe(true);
  });
});

describe('session_edit_message revertCode', () => {
  it('restores overwritten files and deletes newly created files from snapshots', async () => {
    const overwritten = join(workDir, 'existing.txt');
    const created = join(workDir, 'created.txt');
    writeFileSync(overwritten, 'after edit', 'utf8');
    writeFileSync(created, 'brand new', 'utf8');
    seedBaseline([
      {
        id: 'm-tool-1',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'write_file',
        toolCallId: 'c1',
        arguments: { path: 'existing.txt', content: 'after edit' },
        fileSnapshots: [{ path: 'existing.txt', root: workDir, existed: true, content: 'before edit', capturedAt: '2026-12-30T10:00:01.000Z' }],
        content: '{}',
        createdAt: '2026-12-30T10:00:01.000Z',
      },
      {
        id: 'm-tool-2',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'write_file',
        toolCallId: 'c2',
        arguments: { path: 'created.txt', content: 'brand new' },
        fileSnapshots: [{ path: 'created.txt', root: workDir, existed: false, capturedAt: '2026-12-30T10:00:02.000Z' }],
        content: '{}',
        createdAt: '2026-12-30T10:00:02.000Z',
      },
    ]);
    const { dispatch } = createHarness();
    const response = await dispatch(SESSION_COMMANDS.editMessage, {
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited',
      revertCode: true,
      restart: false,
    });
    expect(response.warnings).toEqual([]);
    expect(response.reverted_files).toEqual([
      { path: 'existing.txt', action: 'restored' },
      { path: 'created.txt', action: 'deleted' },
    ]);
    expect(readFileSync(overwritten, 'utf8')).toBe('before edit');
    expect(existsSync(created)).toBe(false);
    expect(response.removed_message_ids).toEqual(['m-tool-1', 'm-tool-2']);
  });

  it('reverts edits without snapshots by inverting old_string/new_string and restores deleted files from snapshots', async () => {
    const edited = join(workDir, 'src.ts');
    writeFileSync(edited, 'const b = 2;\n', 'utf8');
    const deleted = join(workDir, 'removed.ts');
    seedBaseline([
      {
        id: 'm-tool-1',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'edit_file',
        toolCallId: 'c1',
        arguments: { path: 'src.ts', old_string: 'const a = 1;', new_string: 'const b = 2;' },
        content: '{}',
        createdAt: '2026-12-30T10:00:01.000Z',
      },
      {
        id: 'm-tool-2',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'delete_file',
        toolCallId: 'c2',
        arguments: { path: 'removed.ts' },
        fileSnapshots: [{ path: 'removed.ts', root: workDir, existed: true, content: 'export const z = 1;\n', capturedAt: '2026-12-30T10:00:02.000Z' }],
        content: '{}',
        createdAt: '2026-12-30T10:00:02.000Z',
      },
    ]);
    const { dispatch } = createHarness();
    const response = await dispatch(SESSION_COMMANDS.editMessage, {
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited',
      revertCode: true,
      restart: false,
    });
    expect(response.warnings).toEqual([]);
    expect(response.reverted_files).toEqual([
      { path: 'src.ts', action: 'restored' },
      { path: 'removed.ts', action: 'restored' },
    ]);
    expect(readFileSync(edited, 'utf8')).toBe('const a = 1;\n');
    expect(readFileSync(deleted, 'utf8')).toBe('export const z = 1;\n');
  });

  it('collects warnings for unrecoverable files without blocking the edit', async () => {
    const unknownWrite = join(workDir, 'unknown.txt');
    writeFileSync(unknownWrite, 'now something else', 'utf8');
    const goneDelete = join(workDir, 'gone.txt');
    seedBaseline([
      {
        id: 'm-tool-1',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'write_file',
        toolCallId: 'c1',
        arguments: { path: 'unknown.txt', content: 'now something else' },
        content: '{}',
        createdAt: '2026-12-30T10:00:01.000Z',
      },
      {
        id: 'm-tool-2',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'delete_file',
        toolCallId: 'c2',
        arguments: { path: 'gone.txt' },
        content: '{}',
        createdAt: '2026-12-30T10:00:02.000Z',
      },
      {
        id: 'm-tool-3',
        role: 'tool',
        kind: 'tool_call',
        toolName: 'edit_file',
        toolCallId: 'c3',
        arguments: { path: 'outside.ts', old_string: 'x', new_string: 'y' },
        content: '{}',
        createdAt: '2026-12-30T10:00:03.000Z',
      },
    ]);
    const { dispatch } = createHarness();
    const response = await dispatch(SESSION_COMMANDS.editMessage, {
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited',
      revertCode: true,
      restart: false,
    });
    expect(response.reverted_files).toEqual([]);
    const warnings = response.warnings as string[];
    expect(warnings).toHaveLength(3);
    expect(warnings.some((warning) => warning.includes('unknown.txt'))).toBe(true);
    expect(warnings.some((warning) => warning.includes('gone.txt'))).toBe(true);
    expect(warnings.some((warning) => warning.includes('outside.ts'))).toBe(true);
    expect(readFileSync(unknownWrite, 'utf8')).toBe('now something else');
    expect(existsSync(goneDelete)).toBe(false);
    expect(storedMessages().some((message) => message.id === 'm-tool-1')).toBe(false);
  });

  it('resolves relative paths against the session workspace directory', async () => {
    const wsDir = mkdtempSync(join(tmpdir(), 'r18-edit-ws-'));
    extraDirs.push(wsDir);
    const file = join(wsDir, 'notes.md');
    writeFileSync(file, 'v2', 'utf8');
    putRecord('workspaces', 'ws-1', { id: 'ws-1', name: 'ws', path: wsDir });
    putRecord('sessions', 'sess-1', {
      id: 'sess-1',
      sessionType: 'general_chat',
      cwd: '',
      workspaceId: 'ws-1',
      modelId: 'fake-model',
      model: 'fake-model',
      status: 'completed',
    });
    putMessage('m-user', { role: 'user', kind: 'text', content: 'first', createdAt: '2026-12-30T10:00:00.000Z' });
    putMessage('m-tool', {
      id: 'm-tool',
      role: 'tool',
      kind: 'tool_call',
      toolName: 'edit_file',
      toolCallId: 'c1',
      arguments: { path: 'notes.md', old_string: 'v1', new_string: 'v2' },
      content: '{}',
      createdAt: '2026-12-30T10:00:01.000Z',
    });
    const { dispatch } = createHarness();
    const response = await dispatch(SESSION_COMMANDS.editMessage, {
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited',
      revertCode: true,
      restart: false,
    });
    expect(response.warnings).toEqual([]);
    expect(response.reverted_files).toEqual([{ path: 'notes.md', action: 'restored' }]);
    expect(readFileSync(file, 'utf8')).toBe('v1');
  });
});

describe('pure file revert algorithm', () => {
  it('classifies write/edit/delete tool operations with argument aliases', () => {
    expect(classifyFileToolOperation('write_file', { path: 'a.txt', content: 'x' })).toEqual({ kind: 'write', path: 'a.txt', content: 'x' });
    expect(classifyFileToolOperation('edit_file', '{"file_path":"b.ts","old_string":"one","new_string":"two"}')).toEqual({
      kind: 'edit',
      path: 'b.ts',
      oldString: 'one',
      newString: 'two',
    });
    expect(classifyFileToolOperation('delete_file', { path: 'c.txt' })).toEqual({ kind: 'delete', path: 'c.txt' });
    expect(classifyFileToolOperation('read_file', { path: 'a.txt' })).toBeNull();
    expect(classifyFileToolOperation('write_file', { content: 'x' })).toBeNull();
    expect(classifyFileToolOperation('write_file', 'not-json')).toBeNull();
  });

  it('inverts an edit replacement and rejects absent or empty new strings', () => {
    expect(revertEditInContent('a two b', 'one', 'two')).toEqual({ ok: true, content: 'a one b' });
    expect(revertEditInContent('a b', 'one', 'two')).toEqual({ ok: false, reason: 'edited text is no longer present in the file' });
    expect(revertEditInContent('a b', 'one', '')).toEqual({ ok: false, reason: 'edit operation has an empty new_string' });
  });

  it('prefers snapshots over argument-based reversal', () => {
    const snapshot = { path: 'a.txt', root: '/ws', existed: true, content: 'old', capturedAt: '2026-12-30T10:00:00.000Z' };
    expect(planFileRevert({ path: 'a.txt', currentContent: 'new', snapshot, operations: [{ kind: 'write', path: 'a.txt', content: 'new' }] })).toEqual({
      action: 'write',
      content: 'old',
    });
    expect(
      planFileRevert({ path: 'a.txt', currentContent: null, snapshot: { ...snapshot, existed: false }, operations: [{ kind: 'write', path: 'a.txt' }] }),
    ).toEqual({ action: 'delete' });
    expect(
      planFileRevert({ path: 'a.txt', currentContent: 'new', snapshot: { ...snapshot, truncated: true }, operations: [] }),
    ).toEqual({ action: 'keep', warning: 'a.txt: snapshot is truncated and cannot be restored' });
  });

  it('reverses chained edits in reverse order and warns when no snapshot exists', () => {
    expect(
      planFileRevert({
        path: 'a.txt',
        currentContent: 'two three',
        operations: [
          { kind: 'edit', path: 'a.txt', oldString: 'one', newString: 'two' },
          { kind: 'edit', path: 'a.txt', oldString: 'two', newString: 'two three' },
        ],
      }),
    ).toEqual({ action: 'write', content: 'one' });
    expect(
      planFileRevert({ path: 'a.txt', currentContent: 'new', operations: [{ kind: 'write', path: 'a.txt', content: 'new' }] }),
    ).toEqual({ action: 'keep', warning: 'a.txt: no snapshot is available to restore the previous file' });
    expect(
      planFileRevert({ path: 'a.txt', currentContent: null, operations: [{ kind: 'delete', path: 'a.txt' }] }),
    ).toEqual({ action: 'keep', warning: 'a.txt: file is missing and no snapshot is available' });
    expect(
      planFileRevert({ path: 'a.txt', currentContent: 'still here', operations: [{ kind: 'delete', path: 'a.txt' }] }),
    ).toEqual({ action: 'keep', warning: 'a.txt: no snapshot is available to restore the deleted file' });
    expect(
      planFileRevert({
        path: 'a.txt',
        currentContent: 'x',
        operations: [
          { kind: 'write', path: 'a.txt', content: 'x' },
          { kind: 'edit', path: 'a.txt', oldString: 'a', newString: 'x' },
        ],
      }),
    ).toEqual({ action: 'keep', warning: 'a.txt: mixed file operations without a snapshot cannot be reverted' });
  });
});

describe('engine file snapshots before tool execution', () => {
  it('captures existing file content and non-existence before write tools run', async () => {
    const existing = join(workDir, 'existing.txt');
    const missing = join(workDir, 'missing.txt');
    writeFileSync(existing, 'original content', 'utf8');
    state.streamRounds.push(
      {
        toolCalls: [
          { id: 'call_write', name: 'write_file', arguments: { path: 'existing.txt', content: 'overwritten' } },
          { id: 'call_create', name: 'write_file', arguments: { path: 'missing.txt', content: 'created' } },
        ],
      },
      { content: 'done' },
    );
    const engine = createAgentEngine({ db: makeFakeDb(state.db) as never, broadcast: () => undefined });
    engine.startRun('sess-snap', 'write files', { modelId: 'fake-model', workspacePath: workDir });

    await vi.waitFor(
      () => {
        const toolRows = storedMessages().filter((message) => message.role === 'tool');
        expect(toolRows.length).toBe(2);
        expect(toolRows.every((message) => message.status === 'complete')).toBe(true);
      },
      { timeout: 5000, interval: 10 },
    );

    const toolRows = storedMessages().filter((message) => message.role === 'tool');
    const writeRow = toolRows.find((message) => message.toolName === 'write_file' && (message.arguments as Record<string, unknown>).path === 'existing.txt');
    const createRow = toolRows.find((message) => message.toolName === 'write_file' && (message.arguments as Record<string, unknown>).path === 'missing.txt');
    expect(writeRow?.fileSnapshots).toEqual([
      expect.objectContaining({ path: 'existing.txt', root: workDir, existed: true, content: 'original content' }),
    ]);
    expect(createRow?.fileSnapshots).toEqual([expect.objectContaining({ path: 'missing.txt', root: workDir, existed: false })]);
    expect(readFileSync(existing, 'utf8')).toBe('overwritten');
    expect(existsSync(missing)).toBe(true);

    const snapshot = (writeRow?.fileSnapshots as Array<Record<string, unknown>>)[0];
    expect(snapshot.truncated).toBeUndefined();
  });
});
