import { describe, expect, it, vi } from 'vitest';

// Vite 6 (vitest 2) strips the node: prefix and cannot resolve node:sqlite, so the db module is stubbed
// with an in-memory kv/records store that mirrors backend/src/db.ts query semantics.
vi.mock('../src/db', () => {
  interface FakeDb {
    kv: Map<string, string>;
    records: Map<string, { collection: string; id: string; data: string; updated_at: string }>;
  }
  const key = (collection: string, id: string) => `${collection}\u0000${id}`;
  return {
    DEFAULT_DB_PATH: '',
    openDatabase: () => {
      throw new Error('openDatabase is not used by the cloud command tests');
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

const { CommandRegistry } = await import('../src/registry');
const { registerCommands: registerCloudCommands } = await import('../src/commands/cloud');
const { registerCommands: registerCloudProjectCommands } = await import('../src/commands/cloudProjects');
const { readCloudSession, saveCloudSession } = await import('../src/cloud');
const { CLOUD_COMMANDS, CLOUD_EVENTS } = await import('../../shared/src/domain/cloud');
import type { CommandContext } from '../src/registry';
import type { SingleInstanceDeepLinkHandler } from '../src/cloud';

const NOW = Date.parse('2026-12-29T10:00:00.000Z');

interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

type FakeFetch = (input: string, init?: RequestInit) => Promise<Response>;

function createFakeDatabase() {
  return { kv: new Map<string, string>(), records: new Map<string, unknown>(), close: () => undefined };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}

function fakeFetch(handler: (call: RecordedCall) => Response | Promise<Response>): { fetchImpl: FakeFetch; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fetchImpl: FakeFetch = async (input, init) => {
    const headers: Record<string, string> = {};
    const rawHeaders = init?.headers;
    if (rawHeaders && typeof rawHeaders === 'object' && !Array.isArray(rawHeaders)) {
      for (const [key, value] of Object.entries(rawHeaders as Record<string, string>)) headers[key.toLowerCase()] = value;
    }
    const call: RecordedCall = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? init.body : '',
    };
    calls.push(call);
    return handler(call);
  };
  return { fetchImpl, calls };
}

function createBackend(options: {
  fetchImpl?: FakeFetch;
  openBrowser?: (url: string) => Promise<{ opened: boolean; url: string; error?: string }>;
  argv?: string[];
} = {}) {
  const db = createFakeDatabase() as unknown as Parameters<typeof registerCloudCommands>[1]['db'];
  const registry = new CommandRegistry();
  const broadcasts: Array<Record<string, unknown>> = [];
  const broadcast = (payload: unknown) => broadcasts.push(payload as Record<string, unknown>);
  const openBrowser = options.openBrowser ?? (async (url: string) => ({ opened: true, url }));
  let deepLinkHandler: SingleInstanceDeepLinkHandler | null = null;
  registerCloudCommands(registry, {
    db,
    broadcast,
    fetchImpl: options.fetchImpl,
    openBrowser,
    now: () => NOW,
    argv: options.argv ?? [],
    onDeepLinkHandler: (handler) => {
      deepLinkHandler = handler;
    },
  });
  registerCloudProjectCommands(registry, { db, broadcast, fetchImpl: options.fetchImpl, now: () => NOW, timeoutMs: 500 });
  const ctx: CommandContext = { clientId: 'test', send: () => undefined, broadcast };
  const invoke = (type: string, params: Record<string, unknown> = {}) => registry.dispatch(type, params, ctx);
  return { db, registry, broadcasts, invoke, deepLinkHandler: () => deepLinkHandler };
}

const AUTH_ME = {
  id: 42,
  login: 'octocat',
  name: 'The Octocat',
  email: 'octocat@example.com',
  avatar_url: 'https://avatars.example.com/u/42',
  html_url: 'https://github.com/octocat',
};

function authFetch() {
  return fakeFetch((call) => {
    if (call.url === 'https://kcool.work/api/token.php') {
      if (call.method !== 'POST') return jsonResponse({ error: 'method not allowed' }, 405);
      if (!call.headers['content-type']?.includes('application/x-www-form-urlencoded')) {
        return jsonResponse({ error: 'invalid content type' }, 415);
      }
      const ticket = new URLSearchParams(call.body).get('ticket');
      if (!ticket) return jsonResponse({ error: 'ticket required', code: 'ticket_invalid' }, 400);
      return jsonResponse({ token: 'session_tok_1' });
    }
    if (call.url === 'https://kcool.work/api/me.php') {
      if (call.headers.authorization !== 'Bearer session_tok_1') return jsonResponse({ error: 'unauthorized' }, 401);
      return jsonResponse({ data: AUTH_ME });
    }
    return jsonResponse({ error: 'not found' }, 404);
  });
}

describe('cloud command registration', () => {
  it('registers every cloud auth and cloud data command', () => {
    const { registry } = createBackend();
    for (const command of Object.values(CLOUD_COMMANDS)) {
      expect(registry.has(command), command).toBe(true);
    }
    expect(Object.values(CLOUD_COMMANDS)).toHaveLength(19);
  });
});

describe('cloud auth commands', () => {
  it('cloud_auth_start builds the kcool.work URL, opens the browser, and survives an open failure', async () => {
    const opened: string[] = [];
    const backend = createBackend({
      openBrowser: async (url) => {
        opened.push(url);
        return { opened: true, url };
      },
    });
    const result = (await backend.invoke(CLOUD_COMMANDS.authStart)) as { authUrl: string; state: string; opened: boolean };
    expect(result.opened).toBe(true);
    expect(typeof result.state).toBe('string');
    expect(result.state.length).toBeGreaterThan(0);
    const parsed = new URL(result.authUrl);
    expect(parsed.origin).toBe('https://kcool.work');
    expect(parsed.pathname).toBe('/index.php');
    expect(parsed.searchParams.get('return')).toBe('myapp://auth/callback');
    expect(parsed.searchParams.get('state')).toBe(result.state);
    expect(opened).toEqual([result.authUrl]);

    const failing = createBackend({
      openBrowser: async (url) => {
        throw new Error(`no browser for ${url}`);
      },
    });
    const failedOpen = (await failing.invoke(CLOUD_COMMANDS.authStart)) as { authUrl: string; state: string; opened: boolean };
    expect(failedOpen.opened).toBe(false);
    expect(failedOpen.authUrl).toContain('/index.php?return=');
    expect(new URL(failedOpen.authUrl).searchParams.get('state')).toBe(failedOpen.state);
  });

  it('cloud_auth_complete exchanges the ticket with form encoding, checks state, and broadcasts success', async () => {
    const { fetchImpl, calls } = authFetch();
    const backend = createBackend({ fetchImpl });
    const started = (await backend.invoke(CLOUD_COMMANDS.authStart)) as { authUrl: string; state: string };
    const result = (await backend.invoke(CLOUD_COMMANDS.authComplete, { ticket: 'ticket_abc', state: started.state })) as {
      authenticated: boolean;
      user: { id: number; login: string; name?: string };
      account: { login: string };
    };
    expect(result.authenticated).toBe(true);
    expect(result.user.login).toBe('octocat');
    expect(result.user.name).toBe('The Octocat');
    expect(result.account.login).toBe('octocat');
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe('https://kcool.work/api/token.php');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers['content-type']).toBe('application/x-www-form-urlencoded');
    expect(calls[0].body).toBe('ticket=ticket_abc');
    expect(calls[1].url).toBe('https://kcool.work/api/me.php');
    expect(calls[1].headers.authorization).toBe('Bearer session_tok_1');

    const session = readCloudSession(backend.db, { now: NOW });
    expect(session?.token).toBe('session_tok_1');
    expect(session?.account.login).toBe('octocat');
    expect(session?.baseUrl).toBe('https://kcool.work');

    const status = (await backend.invoke(CLOUD_COMMANDS.status)) as { authenticated: boolean; user: { login: string }; baseUrl: string };
    expect(status.authenticated).toBe(true);
    expect(status.user.login).toBe('octocat');
    expect(status.baseUrl).toBe('https://kcool.work');

    expect(backend.broadcasts.some((event) => event.type === CLOUD_EVENTS.authSucceeded && (event.user as { login?: string })?.login === 'octocat')).toBe(true);
  });

  it('cloud_auth_complete rejects a state mismatch and keeps the pending sign-in', async () => {
    const { fetchImpl, calls } = authFetch();
    const backend = createBackend({ fetchImpl });
    const started = (await backend.invoke(CLOUD_COMMANDS.authStart)) as { state: string };

    await expect(backend.invoke(CLOUD_COMMANDS.authComplete, { ticket: 'ticket_abc', state: 'wrong_state' })).rejects.toMatchObject({
      code: 'state_mismatch',
    });
    await expect(backend.invoke(CLOUD_COMMANDS.authComplete, { ticket: 'ticket_abc' })).rejects.toMatchObject({ code: 'state_mismatch' });
    expect(calls).toHaveLength(0);
    expect(readCloudSession(backend.db, { now: NOW })).toBeNull();
    expect(backend.broadcasts.some((event) => event.type === CLOUD_EVENTS.authFailed && event.error_code === 'state_mismatch')).toBe(true);

    const completed = (await backend.invoke(CLOUD_COMMANDS.authComplete, { ticket: 'ticket_abc', state: started.state })) as { authenticated: boolean };
    expect(completed.authenticated).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('cloud_auth_complete accepts a token response that already carries the user', async () => {
    const { fetchImpl } = fakeFetch((call) => {
      if (call.url === 'https://kcool.work/api/token.php') return jsonResponse({ token: 'tok_inline', user: { id: 7, login: 'inline-user' } });
      return jsonResponse({ error: 'unavailable' }, 503);
    });
    const backend = createBackend({ fetchImpl });
    const result = (await backend.invoke(CLOUD_COMMANDS.authComplete, { ticket: 'ticket_inline' })) as {
      authenticated: boolean;
      user: { login: string };
    };
    expect(result.authenticated).toBe(true);
    expect(result.user.login).toBe('inline-user');
    expect(readCloudSession(backend.db, { now: NOW })?.account.login).toBe('inline-user');
  });

  it('completes sign-in automatically from a myapp://auth/callback deep link', async () => {
    const { fetchImpl, calls } = authFetch();
    const backend = createBackend({ fetchImpl });
    const started = (await backend.invoke(CLOUD_COMMANDS.authStart)) as { state: string };
    const handler = backend.deepLinkHandler();
    expect(handler).not.toBeNull();

    expect(handler!.handleUrl(`myapp://auth/callback?ticket=ticket_deep&state=wrong_state`)).toBe(false);
    expect(calls).toHaveLength(0);
    expect(backend.broadcasts.some((event) => event.type === CLOUD_EVENTS.authFailed && event.error_code === 'state_mismatch')).toBe(true);

    expect(handler!.handleUrl(`myapp://auth/callback?ticket=ticket_deep&state=${started.state}`)).toBe(true);
    await vi.waitFor(() => {
      expect(readCloudSession(backend.db, { now: NOW })?.token).toBe('session_tok_1');
    });
    expect(calls[0].body).toBe('ticket=ticket_deep');
    expect(backend.broadcasts.some((event) => event.type === CLOUD_EVENTS.authSucceeded)).toBe(true);
    expect(handler!.handleUrl(`myapp://auth/callback?ticket=ticket_again&state=${started.state}`)).toBe(false);
  });

  it('cloud_auth_complete rejects a missing ticket and maps exchange failures to coded errors', async () => {
    const { fetchImpl } = fakeFetch((call) => {
      if (call.url.includes('/api/token.php')) return jsonResponse({ error: 'ticket expired', code: 'ticket_expired' }, 400);
      return jsonResponse({ error: 'not found' }, 404);
    });
    const backend = createBackend({ fetchImpl });

    await expect(backend.invoke(CLOUD_COMMANDS.authComplete, { ticket: '   ' })).rejects.toMatchObject({ code: 'ticket_invalid' });
    await expect(backend.invoke(CLOUD_COMMANDS.authComplete, { ticket: 'spent' })).rejects.toMatchObject({ code: 'ticket_expired' });

    expect(readCloudSession(backend.db, { now: NOW })).toBeNull();
    const failures = backend.broadcasts.filter((event) => event.type === CLOUD_EVENTS.authFailed);
    expect(failures).toHaveLength(2);
  });

  it('cloud_auth_cancel clears the pending flow', async () => {
    const backend = createBackend();
    expect(await backend.invoke(CLOUD_COMMANDS.authCancel)).toEqual({ ok: true, cancelled: false });
    await backend.invoke(CLOUD_COMMANDS.authStart);
    expect(await backend.invoke(CLOUD_COMMANDS.authCancel)).toEqual({ ok: true, cancelled: true });
    expect(backend.broadcasts.some((event) => event.type === CLOUD_EVENTS.authCancelled)).toBe(true);
  });

  it('cloud_me refreshes the cached user and clears the session on 401', async () => {
    const updated = fakeFetch((call) => {
      if (call.url.includes('/api/me.php')) {
        return jsonResponse({ user: { id: 42, login: 'octocat', name: 'Renamed', avatar_url: 'https://avatars.example.com/u/42' } });
      }
      return jsonResponse({}, 404);
    }).fetchImpl;
    const backend = createBackend({ fetchImpl: updated });
    saveCloudSession(backend.db, { token: 'tok_me', account: { id: 42, login: 'octocat' }, expiresAt: null, baseUrl: 'https://kcool.work' });

    const me = (await backend.invoke(CLOUD_COMMANDS.me)) as { authenticated: boolean; user: { login: string; name?: string } };
    expect(me.authenticated).toBe(true);
    expect(me.user.name).toBe('Renamed');
    expect(readCloudSession(backend.db, { now: NOW })?.account.name).toBe('Renamed');

    const unauthorized = fakeFetch(() => jsonResponse({ error: 'unauthorized' }, 401)).fetchImpl;
    const expired = createBackend({ fetchImpl: unauthorized });
    saveCloudSession(expired.db, { token: 'tok_old', account: { id: 42, login: 'octocat' }, expiresAt: null, baseUrl: 'https://kcool.work' });
    await expect(expired.invoke(CLOUD_COMMANDS.me)).rejects.toMatchObject({ code: 'unauthorized' });
    expect(readCloudSession(expired.db, { now: NOW })).toBeNull();
    expect(expired.broadcasts.some((event) => event.type === CLOUD_EVENTS.sessionExpired)).toBe(true);
  });

  it('cloud_me fails with not_authenticated when signed out', async () => {
    const backend = createBackend();
    await expect(backend.invoke(CLOUD_COMMANDS.me)).rejects.toMatchObject({ code: 'not_authenticated' });
  });

  it('cloud_logout clears the stored session and broadcasts status', async () => {
    const backend = createBackend();
    saveCloudSession(backend.db, { token: 'tok', account: { id: 1, login: 'octocat' }, expiresAt: null, baseUrl: 'http://kcool.work' });
    const result = await backend.invoke(CLOUD_COMMANDS.logout);
    expect(result).toEqual({ ok: true, authenticated: false });
    expect(readCloudSession(backend.db, { now: NOW })).toBeNull();
    expect(backend.broadcasts.some((event) => event.type === CLOUD_EVENTS.statusChanged && event.authenticated === false)).toBe(true);
    const status = (await backend.invoke(CLOUD_COMMANDS.status)) as { authenticated: boolean };
    expect(status.authenticated).toBe(false);
  });
});

describe('cloud data commands — local fallback', () => {
  it('serves projects from local SQLite when signed out and never calls the network', async () => {
    const calls: string[] = [];
    const backend = createBackend({
      fetchImpl: async (url) => {
        calls.push(String(url));
        throw new Error('network must not be used while signed out');
      },
    });
    const empty = (await backend.invoke(CLOUD_COMMANDS.listProjects)) as { items: Array<{ id: string }>; source: string; total: number };
    expect(empty.source).toBe('local');
    expect(empty.items).toEqual([]);
    expect(empty.total).toBe(0);

    const created = (await backend.invoke(CLOUD_COMMANDS.createProject, { name: 'Local project' })) as { item: { id: string } };
    const list = (await backend.invoke(CLOUD_COMMANDS.listProjects)) as { items: Array<{ id: string; name: string }>; source: string; total: number };
    expect(list.items).toHaveLength(1);
    expect(list.total).toBe(list.items.length);
    expect(calls).toHaveLength(0);

    const first = list.items[0];
    expect(first.id).toBe(created.item.id);
    const fetched = (await backend.invoke(CLOUD_COMMANDS.getProject, { id: first.id })) as { item: { id: string }; source: string };
    expect(fetched.source).toBe('local');
    expect(fetched.item.id).toBe(first.id);

    await expect(backend.invoke(CLOUD_COMMANDS.getProject, { id: 'missing_project' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('creates a project locally and returns it from later queries', async () => {
    const backend = createBackend();
    const created = (await backend.invoke(CLOUD_COMMANDS.createProject, {
      name: 'Docs refresh',
      description: 'Update guides',
      repository: { owner: 'octocat', name: 'hello-world' },
    })) as { item: { id: string; name: string; repositories: Array<{ fullName: string }>; state: string }; source: string };
    expect(created.source).toBe('local');
    expect(created.item.name).toBe('Docs refresh');
    expect(created.item.state).toBe('active');
    expect(created.item.repositories[0].fullName).toBe('octocat/hello-world');

    const list = (await backend.invoke(CLOUD_COMMANDS.listProjects, { query: 'docs' })) as { items: Array<{ id: string }>; source: string };
    expect(list.items.some((item) => item.id === created.item.id)).toBe(true);

    await expect(backend.invoke(CLOUD_COMMANDS.createProject, {})).rejects.toMatchObject({ code: 'invalid_request' });
  });

  it('lists empty collections on a fresh database and returns created records', async () => {
    const backend = createBackend();
    const emptyWorkflows = (await backend.invoke(CLOUD_COMMANDS.listWorkflows)) as { items: unknown[]; source: string; runs: unknown[] };
    expect(emptyWorkflows.source).toBe('local');
    expect(emptyWorkflows.items).toEqual([]);
    expect(emptyWorkflows.runs).toEqual([]);

    const emptyTakeoff = (await backend.invoke(CLOUD_COMMANDS.listTakeoffProjects)) as { items: unknown[]; source: string };
    expect(emptyTakeoff.source).toBe('local');
    expect(emptyTakeoff.items).toEqual([]);

    const emptyDreams = (await backend.invoke(CLOUD_COMMANDS.listDreams)) as { items: unknown[]; source: string };
    expect(emptyDreams.source).toBe('local');
    expect(emptyDreams.items).toEqual([]);

    const emptyFactories = (await backend.invoke(CLOUD_COMMANDS.listFactories)) as { items: unknown[]; source: string };
    expect(emptyFactories.source).toBe('local');
    expect(emptyFactories.items).toEqual([]);

    const createdWorkflow = (await backend.invoke('cloud_create_workflow', {
      name: 'Nightly triage',
      prompt: 'Triage open issues',
      repository: { owner: 'octocat', name: 'hello-world' },
      triggers: [{ kind: 'scheduled', cron: '0 2 * * *', label: 'Nightly' }],
    })) as { item: { id: string; triggers: unknown[] } };
    const workflows = (await backend.invoke(CLOUD_COMMANDS.listWorkflows)) as { items: Array<{ id: string; triggers: unknown[] }>; source: string };
    expect(workflows.source).toBe('local');
    expect(workflows.items.map((item) => item.id)).toContain(createdWorkflow.item.id);
    expect(workflows.items[0].triggers.length).toBeGreaterThan(0);
    const workflow = (await backend.invoke(CLOUD_COMMANDS.getWorkflow, { workflow_id: createdWorkflow.item.id })) as { item: { id: string } };
    expect(workflow.item.id).toBe(createdWorkflow.item.id);

    const createdTakeoff = (await backend.invoke('cloud_create_takeoff_project', {
      name: 'Checkout Takeoff',
      repository: { owner: 'octocat', name: 'hello-world' },
    })) as { item: { id: string } };
    const takeoff = (await backend.invoke(CLOUD_COMMANDS.listTakeoffProjects)) as { items: Array<{ id: string }>; source: string };
    expect(takeoff.source).toBe('local');
    expect(takeoff.items.map((item) => item.id)).toEqual([createdTakeoff.item.id]);
    const takeoffOne = (await backend.invoke(CLOUD_COMMANDS.getTakeoffProject, { id: createdTakeoff.item.id })) as { item: { id: string }; source: string };
    expect(takeoffOne.source).toBe('local');
    expect(takeoffOne.item.id).toBe(createdTakeoff.item.id);

    const createdDream = (await backend.invoke(CLOUD_COMMANDS.startDream, { scope: 'personal', kind: 'memory_curation' })) as { item: { id: string } };
    const dreams = (await backend.invoke(CLOUD_COMMANDS.listDreams)) as { items: Array<{ id: string }>; source: string };
    expect(dreams.source).toBe('local');
    expect(dreams.items.map((item) => item.id)).toEqual([createdDream.item.id]);

    const createdFactory = (await backend.invoke(CLOUD_COMMANDS.createFactory, {
      name: 'Quality factory',
      repository: { owner: 'octocat', name: 'hello-world' },
    })) as { item: { id: string } };
    const factories = (await backend.invoke(CLOUD_COMMANDS.listFactories)) as { items: Array<{ id: string }>; source: string };
    expect(factories.source).toBe('local');
    expect(factories.items.map((item) => item.id)).toEqual([createdFactory.item.id]);
    const factoryOne = (await backend.invoke(CLOUD_COMMANDS.getFactory, { id: createdFactory.item.id })) as { item: { id: string }; source: string };
    expect(factoryOne.source).toBe('local');
    expect(factoryOne.item.id).toBe(createdFactory.item.id);
  });

  it('starts a workflow run, dream and factory locally', async () => {
    const backend = createBackend();
    await expect(backend.invoke(CLOUD_COMMANDS.startWorkflowRun, { workflow_id: 'missing_workflow' })).rejects.toMatchObject({ code: 'not_found' });

    const workflow = (await backend.invoke('cloud_create_workflow', {
      name: 'Nightly triage',
      prompt: 'Triage open issues',
      repository: { owner: 'octocat', name: 'hello-world' },
    })) as { item: { id: string } };
    const run = (await backend.invoke(CLOUD_COMMANDS.startWorkflowRun, { workflow_id: workflow.item.id, prompt: 'triage now' })) as {
      item: { id: string; workflowId: string; status: string; trigger: string };
      source: string;
    };
    expect(run.source).toBe('local');
    expect(run.item.workflowId).toBe(workflow.item.id);
    expect(run.item.status).toBe('queued');
    expect(run.item.trigger).toBe('manual');

    const workflows = (await backend.invoke(CLOUD_COMMANDS.listWorkflows)) as { runs: Array<{ id: string }>; source: string };
    expect(workflows.source).toBe('local');
    expect(workflows.runs.some((entry) => entry.id === run.item.id)).toBe(true);

    const dream = (await backend.invoke(CLOUD_COMMANDS.startDream, {
      scope: 'repository',
      kind: 'repository_customization',
      label: 'Tune review',
      repository: { owner: 'octocat', name: 'hello-world' },
    })) as {
      item: { id: string; scope: string; status: string; changes: unknown[] };
      source: string;
    };
    expect(dream.source).toBe('local');
    expect(dream.item.scope).toBe('repository');
    expect(dream.item.status).toBe('running');
    expect(dream.item.changes).toEqual([]);

    const factory = (await backend.invoke(CLOUD_COMMANDS.createFactory, { name: 'Quality factory', repository: { owner: 'octocat', name: 'hello-world' } })) as {
      item: { id: string; name: string; repository: { owner: string; name: string }; enabled: boolean };
      source: string;
    };
    expect(factory.source).toBe('local');
    expect(factory.item.name).toBe('Quality factory');
    expect(factory.item.repository).toEqual({ owner: 'octocat', name: 'hello-world' });
    expect(factory.item.enabled).toBe(true);

    await expect(backend.invoke(CLOUD_COMMANDS.startWorkflowRun, {})).rejects.toMatchObject({ code: 'invalid_request' });
    await expect(backend.invoke(CLOUD_COMMANDS.createFactory, {})).rejects.toMatchObject({ code: 'invalid_request' });
  });
});

describe('cloud data commands — kcool.work proxy', () => {
  it('proxies project lists and creation to kcool.work with the session Bearer token', async () => {
    const { fetchImpl, calls } = fakeFetch((call) => {
      if (call.method === 'GET' && call.url.startsWith('http://kcool.work/api/projects.php')) {
        return jsonResponse({ data: { projects: [{ id: 'cp_remote_1', name: 'Remote project', state: 'active', autonomy: 'autonomous' }] } });
      }
      if (call.method === 'POST' && call.url === 'http://kcool.work/api/projects.php') {
        const body = JSON.parse(call.body) as { name: string };
        return jsonResponse({ item: { id: 'cp_remote_2', name: body.name, state: 'active', autonomy: 'supervised' } });
      }
      return jsonResponse({ error: 'not found' }, 404);
    });
    const backend = createBackend({ fetchImpl });
    saveCloudSession(backend.db, { token: 'cloud_tok', account: { id: 1, login: 'octocat' }, expiresAt: null, baseUrl: 'http://kcool.work' });

    const list = (await backend.invoke(CLOUD_COMMANDS.listProjects)) as { items: Array<{ id: string; name: string; state: string }>; source: string };
    expect(list.source).toBe('cloud');
    expect(list.items).toHaveLength(1);
    expect(list.items[0].id).toBe('cp_remote_1');
    expect(calls[0].headers.authorization).toBe('Bearer cloud_tok');

    const created = (await backend.invoke(CLOUD_COMMANDS.createProject, { name: 'New remote' })) as { item: { id: string; name: string }; source: string };
    expect(created.source).toBe('cloud');
    expect(created.item.id).toBe('cp_remote_2');
    expect(calls.some((call) => call.method === 'POST' && call.body.includes('New remote'))).toBe(true);
  });

  it('falls back to local storage when kcool.work is unreachable', async () => {
    const backend = createBackend({
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    saveCloudSession(backend.db, { token: 'cloud_tok', account: { id: 1, login: 'octocat' }, expiresAt: null, baseUrl: 'http://kcool.work' });

    const projects = (await backend.invoke(CLOUD_COMMANDS.listProjects)) as { items: Array<{ id: string }>; source: string };
    expect(projects.source).toBe('local');
    expect(projects.items).toEqual([]);

    const createdProject = (await backend.invoke(CLOUD_COMMANDS.createProject, { name: 'Offline project' })) as { item: { id: string }; source: string };
    expect(createdProject.source).toBe('local');
    const afterCreate = (await backend.invoke(CLOUD_COMMANDS.listProjects)) as { items: Array<{ id: string }>; source: string };
    expect(afterCreate.items.map((item) => item.id)).toEqual([createdProject.item.id]);

    const workflow = (await backend.invoke('cloud_create_workflow', {
      name: 'Pull request review',
      prompt: 'Review open pull requests',
      repository: { owner: 'octocat', name: 'hello-world' },
    })) as { item: { id: string } };
    const run = (await backend.invoke(CLOUD_COMMANDS.startWorkflowRun, { workflow_id: workflow.item.id })) as { item: { id: string }; source: string };
    expect(run.source).toBe('local');

    await expect(backend.invoke(CLOUD_COMMANDS.createFactory, { name: 'Offline factory' })).rejects.toMatchObject({ code: 'invalid_request' });
    const factory = (await backend.invoke(CLOUD_COMMANDS.createFactory, {
      name: 'Offline factory',
      repository: { owner: 'octocat', name: 'hello-world' },
    })) as { item: { repository: { owner: string; name: string } }; source: string };
    expect(factory.source).toBe('local');
    expect(factory.item.repository).toEqual({ owner: 'octocat', name: 'hello-world' });
  });

  it('maps cloud workflow run responses to the shared run shape', async () => {
    const { fetchImpl, calls } = fakeFetch((call) => {
      if (call.url === 'http://kcool.work/api/workflow_runs.php') {
        return jsonResponse({ run: { id: 'crun_remote_1', workflow_id: 'cwf_remote', status: 'running', trigger: 'manual', started_at: '2026-12-29T09:00:00.000Z' } });
      }
      return jsonResponse({}, 404);
    });
    const backend = createBackend({ fetchImpl });
    saveCloudSession(backend.db, { token: 'cloud_tok', account: { id: 1, login: 'octocat' }, expiresAt: null, baseUrl: 'http://kcool.work' });

    const result = (await backend.invoke(CLOUD_COMMANDS.startWorkflowRun, { workflow_id: 'cwf_remote', branch: 'main' })) as {
      item: { id: string; workflowId: string; status: string; trigger: string; startedAt: string };
      source: string;
    };
    expect(result.source).toBe('cloud');
    expect(result.item.id).toBe('crun_remote_1');
    expect(result.item.workflowId).toBe('cwf_remote');
    expect(result.item.status).toBe('running');
    expect(JSON.parse(calls[0].body)).toEqual({ workflow_id: 'cwf_remote', branch: 'main', prompt: undefined });
  });
});
