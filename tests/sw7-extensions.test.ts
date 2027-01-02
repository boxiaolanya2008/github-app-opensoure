import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExtensionItem as ExtensionItemType } from '../shared/src/domain/extensions';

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
  db: { records: new Map<string, FakeRow>(), kv: new Map<string, string>() } as FakeDbState,
  home: '',
  github: {
    account: null as { id: string; token: string } | null,
    requests: [] as Array<Record<string, unknown>>,
    failWith: null as { code: string; message: string } | null,
    repositories: [] as Array<Record<string, unknown>>,
    totalCount: 0,
  },
  wsInvoke: vi.fn(async (_command: string, _params: Record<string, unknown>) => ({}) as unknown),
}));

const rowKey = (collection: string, id: string) => `${collection}\u0000${id}`;

vi.mock('../backend/src/db', () => ({
  DEFAULT_DB_PATH: '',
  openDatabase: () => {
    throw new Error('openDatabase is not used by extensions tests');
  },
  readKv: (db: FakeDbState, key: string, fallback: unknown) => {
    const value = db.kv.get(key);
    return value === undefined ? fallback : (JSON.parse(value) as unknown);
  },
  writeKv: (db: FakeDbState, key: string, value: unknown) => {
    db.kv.set(key, JSON.stringify(value));
  },
  deleteKv: (db: FakeDbState, key: string) => db.kv.delete(key),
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
}));

vi.mock('node:os', async (importOriginal) => {
  const actual = (await importOriginal()) as typeof import('node:os');
  return { ...actual, homedir: () => state.home };
});

vi.mock('../backend/src/github/client', () => ({
  getGithubClient: () => ({
    getActiveAccount: () => state.github.account,
    request: async (options: Record<string, unknown>) => {
      state.github.requests.push(options);
      if (state.github.failWith) {
        const error = Object.assign(new Error(state.github.failWith.message), { code: state.github.failWith.code });
        throw error;
      }
      const page = Number((options.query as Record<string, unknown> | undefined)?.page ?? 1);
      const perPage = Number((options.query as Record<string, unknown> | undefined)?.per_page ?? 20);
      const start = (page - 1) * perPage;
      return { status: 200, data: { items: state.github.repositories.slice(start, start + perPage), total_count: state.github.totalCount }, headers: {}, url: '' };
    },
  }),
}));

vi.mock('@/protocol/client', () => ({
  wsInvoke: state.wsInvoke,
  onServerEvent: () => () => undefined,
  onSocketStatus: () => () => undefined,
}));

const { CommandRegistry } = await import('../backend/src/registry');
const { registerCommands } = await import('../backend/src/commands/extensions');
const {
  EXTENSION_COMMANDS,
  CONNECTORS_UNAVAILABLE_NOTE,
  matchesRepositoryQuery,
} = await import('../shared/src/domain/extensions');
type ExtensionItem = ExtensionItemType;
const { ExtensionRow } = await import('../frontend/src/features/extensions/ExtensionRow');
const { ItemDetailsDialog } = await import('../frontend/src/features/extensions/ItemDetailsDialog');
const { MarketplaceSearch } = await import('../frontend/src/features/extensions/MarketplaceSearch');
const { canEditItem, canRemoveItem, canToggleItem } = await import('../frontend/src/features/extensions/constants');
const { extensionStore, searchMarketplace, refreshExtensionStatus, saveConnector, saveSkill } = await import(
  '../frontend/src/stores/extensionStore'
);

const ctx = { clientId: 'test', send: () => undefined, broadcast: () => undefined };

function makeDb(db: FakeDbState) {
  return db as unknown as Parameters<typeof registerCommands>[1]['db'];
}

function createHarness() {
  const broadcasts: Array<Record<string, unknown>> = [];
  const registry = new CommandRegistry();
  registerCommands(registry, { db: makeDb(state.db), broadcast: (payload) => broadcasts.push(payload as Record<string, unknown>) });
  const dispatch = async (type: string, params: Record<string, unknown> = {}) =>
    (await registry.dispatch(type, params, ctx)) as Record<string, unknown>;
  return { dispatch, broadcasts, registry };
}

async function expectReject(promise: Promise<unknown>, code: string, messagePart?: string): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  const error = caught as Error & { code?: string };
  expect(error.code).toBe(code);
  if (messagePart) expect(error.message).toContain(messagePart);
}

beforeEach(() => {
  state.db.records.clear();
  state.db.kv.clear();
  state.home = mkdtempSync(join(tmpdir(), 'sw7-ext-home-'));
  state.github.account = null;
  state.github.requests = [];
  state.github.failWith = null;
  state.github.repositories = [];
  state.github.totalCount = 0;
  state.wsInvoke.mockReset();
});

afterAll(() => {
  if (state.home && existsSync(state.home)) rmSync(state.home, { recursive: true, force: true });
});

describe('SW7 extensions backend commands', () => {
  it('starts from real empty state without fabricated rows', async () => {
    const { dispatch } = createHarness();
    const listed = (await dispatch(EXTENSION_COMMANDS.extensionsList)).items as ExtensionItem[];
    expect(listed.filter((item) => item.type === 'mcp' || item.type === 'connector' || item.type === 'extension')).toEqual([]);
    expect((await dispatch(EXTENSION_COMMANDS.mcpListServers)).servers).toEqual([]);
    expect((await dispatch(EXTENSION_COMMANDS.entriesList)).entries).toEqual([]);
    const connectors = await dispatch(EXTENSION_COMMANDS.connectorsList);
    expect(connectors.connectors).toEqual([]);
    expect(connectors.plugins).toEqual([]);
    expect(connectors.note).toBe(CONNECTORS_UNAVAILABLE_NOTE);
  });

  it('creates, edits, toggles and removes an MCP server', async () => {
    const { dispatch, broadcasts } = createHarness();
    const created = await dispatch(EXTENSION_COMMANDS.mcpSaveServer, {
      name: 'Local Tools',
      config: { type: 'local', command: 'npx', args: ['-y', 'tool-server'], env: { TOKEN: 'x' }, timeout: 30 },
    });
    const server = created.server as ExtensionItem;
    expect(server.id).toBe('mcp-local-tools');
    expect(server.mcp?.config.command).toBe('npx');
    expect(server.mcp?.config.timeout).toBe(30);
    expect(broadcasts.some((event) => event.type === 'extensions_changed')).toBe(true);

    await expectReject(
      dispatch(EXTENSION_COMMANDS.mcpSaveServer, { name: 'Local Tools', config: { type: 'http', url: 'https://example.com/mcp' } }),
      'already_exists',
    );
    await expectReject(
      dispatch(EXTENSION_COMMANDS.mcpSaveServer, { name: 'Bad', config: { type: 'http', url: 'http://example.com/mcp' } }),
      'invalid_request',
    );

    const updated = await dispatch(EXTENSION_COMMANDS.mcpSaveServer, {
      id: 'mcp-local-tools',
      name: 'Local Tools',
      config: { type: 'sse', url: 'https://example.com/sse' },
    });
    expect((updated.server as ExtensionItem).mcp?.config.type).toBe('sse');

    const disabled = await dispatch(EXTENSION_COMMANDS.mcpToggleServer, { id: 'mcp-local-tools', enabled: false });
    expect((disabled.server as ExtensionItem).enabled).toBe(false);
    expect((disabled.server as ExtensionItem).mcp?.status).toBe('disabled');

    const removed = await dispatch(EXTENSION_COMMANDS.mcpRemoveServer, { id: 'mcp-local-tools' });
    expect(removed.ok).toBe(true);
    expect((await dispatch(EXTENSION_COMMANDS.mcpListServers)).servers).toEqual([]);
  });

  it('creates, edits, toggles and removes connectors through real commands', async () => {
    const { dispatch, broadcasts } = createHarness();
    const created = await dispatch(EXTENSION_COMMANDS.connectorSave, {
      name: 'Linear',
      description: 'Issue tracker',
      config: { transport: 'http', url: 'https://api.example.com/connector', headers: { Authorization: 'Bearer t' }, timeout: 15 },
    });
    const connector = created.connector as ExtensionItem;
    expect(connector.type).toBe('connector');
    expect(connector.id).toBe('connector-linear');
    expect(connector.connector?.config.transport).toBe('http');
    expect(connector.connector?.config.headers?.Authorization).toBe('Bearer t');
    expect(broadcasts.some((event) => event.type === 'connectors_changed')).toBe(true);

    await expectReject(
      dispatch(EXTENSION_COMMANDS.connectorSave, { name: 'Linear', config: { transport: 'sse', url: 'https://api.example.com/sse' } }),
      'already_exists',
    );
    await expectReject(
      dispatch(EXTENSION_COMMANDS.connectorSave, { name: 'Remote', config: { transport: 'http', url: 'http://example.com/x' } }),
      'invalid_request',
    );
    await expectReject(
      dispatch(EXTENSION_COMMANDS.connectorSave, { name: 'Remote', config: { transport: 'http', url: 'https://u:p@example.com/x' } }),
      'invalid_request',
    );

    const listed = await dispatch(EXTENSION_COMMANDS.extensionsList, { type: 'connector' });
    expect((listed.items as ExtensionItem[]).map((item) => item.id)).toEqual(['connector-linear']);
    const connectors = await dispatch(EXTENSION_COMMANDS.connectorsList);
    expect(connectors.note).toBe('');
    expect((connectors.connectors as ExtensionItem[]).length).toBe(1);

    const edited = await dispatch(EXTENSION_COMMANDS.connectorSave, {
      id: 'connector-linear',
      name: 'Linear',
      config: { transport: 'sse', url: 'https://api.example.com/sse' },
    });
    expect((edited.connector as ExtensionItem).connector?.config.transport).toBe('sse');
    expect((edited.connector as ExtensionItem).connector?.config.headers).toBeUndefined();

    const disconnected = await dispatch('disconnect_connector', { id: 'connector-linear' });
    expect((disconnected.connector as ExtensionItem).enabled).toBe(false);
    expect((disconnected.connector as ExtensionItem).connector?.status).toBe('disabled');
    const connected = await dispatch('connect_connector', { id: 'connector-linear' });
    expect((connected.connector as ExtensionItem).enabled).toBe(true);

    const toggled = await dispatch(EXTENSION_COMMANDS.connectorToggle, { id: 'connector-linear', enabled: false });
    expect((toggled.connector as ExtensionItem).enabled).toBe(false);

    const removed = await dispatch(EXTENSION_COMMANDS.connectorRemove, { id: 'connector-linear' });
    expect(removed.ok).toBe(true);
    expect((await dispatch(EXTENSION_COMMANDS.connectorsList)).connectors).toEqual([]);
  });

  it('saves, lists, toggles and deletes personal skills on disk', async () => {
    const { dispatch } = createHarness();
    const saved = await dispatch('skills_save', {
      name: 'Release Notes',
      description: 'Draft release notes',
      argumentHint: '[version]',
      body: 'Summarise merged pull requests.',
    });
    const skill = saved.skill as ExtensionItem;
    expect(skill.skill?.source).toBe('personal');
    expect(skill.skill?.path).toBe(resolve(state.home, '.copilot', 'skills', 'release-notes', 'SKILL.md'));
    expect(readFileSync(skill.skill!.path, 'utf8')).toContain('description: Draft release notes');

    const listed = await dispatch(EXTENSION_COMMANDS.skillsList);
    const skills = listed.skills as ExtensionItem[];
    expect(skills.some((entry) => entry.id === skill.id)).toBe(true);
    expect(skills.find((entry) => entry.id === skill.id)?.skill?.body).toContain('Summarise merged pull requests.');

    const disabled = await dispatch(EXTENSION_COMMANDS.skillsSetEnabled, { id: skill.id, enabled: false });
    expect((disabled.skill as ExtensionItem).enabled).toBe(false);
    expect(state.db.kv.get('extensions.skillPrefs')).toContain('false');

    const edited = await dispatch('skills_save', { id: skill.id, name: 'Release Notes', description: 'Updated description', body: 'New body' });
    expect((edited.skill as ExtensionItem).description).toBe('Updated description');
    expect(readFileSync(skill.skill!.path, 'utf8')).toContain('New body');

    const removed = await dispatch(EXTENSION_COMMANDS.skillsDelete, { id: skill.id });
    expect(removed.ok).toBe(true);
    expect(existsSync(skill.skill!.path)).toBe(false);
    expect(((await dispatch(EXTENSION_COMMANDS.skillsList)).skills as ExtensionItem[]).some((entry) => entry.id === skill.id)).toBe(false);

    await expectReject(dispatch(EXTENSION_COMMANDS.skillsDelete, { id: 'missing' }), 'not_found');
  });

  it('refuses to edit or delete project skills', async () => {
    const projectDir = resolve(process.cwd(), '.github', 'skills', 'sw7-project-skill-test');
    const projectRoot = resolve(process.cwd());
    mkdirSync(projectDir, { recursive: true });
    writeFileSync(join(projectDir, 'SKILL.md'), '---\nname: Sw7 Project Skill Test\ndescription: Project scope\n---\n\nInstructions.\n', 'utf8');
    try {
      const { dispatch } = createHarness();
      const listed = await dispatch(EXTENSION_COMMANDS.skillsList);
      const skill = (listed.skills as ExtensionItem[]).find((entry) => entry.name === 'Sw7 Project Skill Test');
      expect(skill?.skill?.source).toBe('project');
      await expectReject(dispatch(EXTENSION_COMMANDS.skillsDelete, { id: skill!.id }), 'forbidden');
      await expectReject(dispatch('skills_save', { id: skill!.id, name: 'Sw7 Project Skill Test' }), 'forbidden');
      expect(existsSync(resolve(projectRoot, '.github', 'skills', 'sw7-project-skill-test', 'SKILL.md'))).toBe(true);
    } finally {
      rmSync(resolve(projectRoot, '.github', 'skills', 'sw7-project-skill-test'), { recursive: true, force: true });
    }
  });

  it('searches the GitHub marketplace with real pagination and error mapping', async () => {
    const { dispatch } = createHarness();
    await expectReject(dispatch(EXTENSION_COMMANDS.marketplaceSearch, { query: 'notion' }), 'authorization_required');

    state.github.account = { id: 'acct-1', token: 'ghp_real' };
    state.github.repositories = Array.from({ length: 25 }, (_, index) => ({
      id: index + 1,
      full_name: `owner/ext-${index}`,
      name: `ext-${index}`,
      description: `Extension ${index}`,
      html_url: `https://github.com/owner/ext-${index}`,
      stargazers_count: 100 - index,
      topics: ['github-copilot-extension'],
      updated_at: '2026-12-01T00:00:00Z',
    }));
    state.github.totalCount = 45;

    const first = await dispatch(EXTENSION_COMMANDS.marketplaceSearch, { query: 'ext' });
    expect((first.items as unknown[]).length).toBe(20);
    expect(first.page).toBe(1);
    expect(first.hasMore).toBe(true);
    const request = state.github.requests.at(-1) as { query: Record<string, unknown> };
    expect(request.query.q).toBe('topic:github-copilot-extension ext');
    expect(request.query.page).toBe(1);

    const second = await dispatch(EXTENSION_COMMANDS.marketplaceSearch, { query: 'ext', page: 2 });
    expect((second.items as unknown[]).length).toBe(5);
    expect(second.page).toBe(2);
    expect(second.hasMore).toBe(false);

    state.github.failWith = { code: 'github_unauthorized', message: 'Bad credentials' };
    await expectReject(dispatch(EXTENSION_COMMANDS.marketplaceSearch, { query: 'ext' }), 'authorization_required');
    state.github.failWith = { code: 'github_rate_limited', message: 'Rate limit exceeded' };
    await expectReject(dispatch(EXTENSION_COMMANDS.marketplaceSearch, { query: 'ext' }), 'github_rate_limited', 'Rate limit');
  });

  it('routes generic extension commands to connectors and skills', async () => {
    const { dispatch } = createHarness();
    const saved = await dispatch('extensions_entry_save', {
      name: 'Remote Bundle',
      kind: 'remote',
      location: 'https://github.com/owner/bundle',
    });
    const entry = saved.entry as ExtensionItem;
    expect(entry.type).toBe('extension');
    const disabled = await dispatch('extensions_set_enabled', { id: entry.id, enabled: false });
    expect((disabled.entry as ExtensionItem).enabled).toBe(false);
    await dispatch('extensions_uninstall', { id: entry.id });
    expect((await dispatch(EXTENSION_COMMANDS.entriesList)).entries).toEqual([]);

    const connector = (await dispatch(EXTENSION_COMMANDS.connectorSave, { name: 'Docs', config: { transport: 'http', url: 'https://docs.example.com/mcp' } }))
      .connector as ExtensionItem;
    const disabledConnector = await dispatch('extensions_set_enabled', { id: connector.id, enabled: false });
    expect((disabledConnector.connector as ExtensionItem).enabled).toBe(false);
    await dispatch('extensions_uninstall', { id: connector.id });
    expect((await dispatch(EXTENSION_COMMANDS.connectorsList)).connectors).toEqual([]);
  });
});

describe('SW7 extensions frontend wiring', () => {
  beforeEach(() => {
    extensionStore.setState({
      status: 'loaded',
      error: null,
      items: [],
      connectorNote: CONNECTORS_UNAVAILABLE_NOTE,
      surface: 'installed',
      filter: 'all',
      searchQuery: '',
      dialog: null,
      pending: {},
      actionError: null,
      refreshing: false,
      marketplace: { status: 'idle', query: '', page: 1, hasMore: false, items: [], error: null },
    });
    state.wsInvoke.mockReset();
  });

  it('shows connector configuration and actions instead of placeholder empty state', () => {
    const connector: ExtensionItem = {
      id: 'connector-linear',
      type: 'connector',
      name: 'Linear',
      rawName: 'linear',
      description: 'Issue tracker',
      enabled: true,
      connector: { config: { transport: 'sse', url: 'https://api.example.com/sse', headers: { Authorization: 'Bearer t' } }, status: 'configured' },
    };
    expect(canEditItem(connector)).toBe(true);
    expect(canRemoveItem(connector)).toBe(true);
    expect(canToggleItem(connector)).toBe(true);

    const row = renderToStaticMarkup(
      createElement(ExtensionRow, {
        item: connector,
        pending: {},
        onToggle: () => undefined,
        onEdit: () => undefined,
        onDetails: () => undefined,
        onRemove: () => undefined,
      }),
    );
    expect(row).toContain('Linear');
    expect(row).toContain('SSE https://api.example.com/sse');
    expect(row).toContain('role="switch"');

    const details = renderToStaticMarkup(
      createElement(ItemDetailsDialog, {
        item: connector,
        onClose: () => undefined,
        onToggle: () => undefined,
        onEdit: () => undefined,
        onRemove: () => undefined,
      }),
    );
    expect(details).toContain('Transport');
    expect(details).toContain('sse');
    expect(details).toContain('https://api.example.com/sse');
    expect(details).toContain('Authorization');
    expect(details).toContain('Edit');
    expect(details).toContain('Remove');
  });

  it('keeps project skills read-only and personal skills editable with instructions', () => {
    const projectSkill: ExtensionItem = {
      id: 'skill-project-demo',
      type: 'skill',
      name: 'Demo',
      rawName: 'demo',
      description: 'Project skill',
      enabled: true,
      skill: { source: 'project', path: '/repo/.github/skills/demo/SKILL.md', body: 'Run the checks.' },
    };
    const personalSkill: ExtensionItem = {
      id: 'skill-personal-demo',
      type: 'skill',
      name: 'Demo',
      rawName: 'demo',
      description: 'Personal skill',
      enabled: true,
      skill: { source: 'personal', path: '/home/.copilot/skills/demo/SKILL.md', body: 'Run the checks.' },
    };
    expect(canRemoveItem(projectSkill)).toBe(false);
    expect(canRemoveItem(personalSkill)).toBe(true);

    const projectHtml = renderToStaticMarkup(
      createElement(ItemDetailsDialog, {
        item: projectSkill,
        onClose: () => undefined,
        onToggle: () => undefined,
        onEdit: () => undefined,
        onRemove: () => undefined,
      }),
    );
    expect(projectHtml).toContain('Instructions');
    expect(projectHtml).toContain('Run the checks.');
    expect(projectHtml).not.toContain('>Remove<');

    const personalHtml = renderToStaticMarkup(
      createElement(ItemDetailsDialog, {
        item: personalSkill,
        onClose: () => undefined,
        onToggle: () => undefined,
        onEdit: () => undefined,
        onRemove: () => undefined,
      }),
    );
    expect(personalHtml).toContain('>Remove<');
    expect(personalHtml).toContain('>Edit<');
  });

  it('renders marketplace search controls and matches loaded repositories', () => {
    expect(
      matchesRepositoryQuery(
        { id: 1, fullName: 'owner/ext', name: 'ext', description: 'Adds tools', htmlUrl: 'https://github.com/owner/ext', stars: 5, topics: ['mcp'] },
        'tools',
      ),
    ).toBe(true);
    const html = renderToStaticMarkup(createElement(MarketplaceSearch));
    expect(html).toContain('GitHub marketplace');
    expect(html).toContain('Search GitHub repositories');
    expect(html).not.toContain('Load more');
  });

  it('wires store actions to real extension commands including pagination and refresh', async () => {
    state.wsInvoke.mockImplementation(async (command: string, params: Record<string, unknown>) => {
      if (command === EXTENSION_COMMANDS.connectorSave) {
        return {
          connector: {
            id: 'connector-linear',
            type: 'connector',
            name: String(params.name),
            rawName: 'linear',
            description: 'Custom connector.',
            enabled: true,
            connector: { config: params.config, status: 'configured' },
          },
        };
      }
      if (command === 'skills_save') {
        return {
          skill: {
            id: 'skill-personal-release-notes',
            type: 'skill',
            name: String(params.name),
            rawName: 'release-notes',
            description: String(params.description),
            enabled: true,
            skill: { source: 'personal', path: '/home/.copilot/skills/release-notes/SKILL.md', body: String(params.body) },
          },
        };
      }
      if (command === EXTENSION_COMMANDS.refreshMcpStatus) {
        return { servers: [{ id: 'mcp-demo', type: 'mcp', name: 'Demo', rawName: 'demo', description: '', enabled: true, mcp: { config: { type: 'http', url: 'https://example.com/mcp' }, status: 'configured' } }] };
      }
      if (command === EXTENSION_COMMANDS.connectorsList) {
        return { connectors: [], plugins: [], note: CONNECTORS_UNAVAILABLE_NOTE };
      }
      if (command === EXTENSION_COMMANDS.marketplaceSearch) {
        const page = Number(params.page);
        return {
          items: [
            {
              id: page,
              fullName: `owner/ext-${page}`,
              name: `ext-${page}`,
              description: '',
              htmlUrl: `https://github.com/owner/ext-${page}`,
              stars: 1,
              topics: [],
            },
          ],
          page,
          hasMore: page < 2,
        };
      }
      return {};
    });

    expect(await saveConnector({ name: 'Linear', config: { transport: 'http', url: 'https://api.example.com/connector' } })).toBeNull();
    expect(state.wsInvoke).toHaveBeenCalledWith(EXTENSION_COMMANDS.connectorSave, expect.objectContaining({ name: 'Linear' }));
    expect(extensionStore.getState().items.some((item) => item.id === 'connector-linear')).toBe(true);
    expect(extensionStore.getState().dialog).toBeNull();

    expect(await saveSkill({ name: 'Release Notes', description: 'Draft notes', body: 'Body' })).toBeNull();
    expect(state.wsInvoke).toHaveBeenCalledWith('skills_save', expect.objectContaining({ name: 'Release Notes' }));
    expect(extensionStore.getState().items.some((item) => item.id === 'skill-personal-release-notes')).toBe(true);

    await refreshExtensionStatus();
    expect(state.wsInvoke).toHaveBeenCalledWith(EXTENSION_COMMANDS.refreshMcpStatus);
    expect(extensionStore.getState().items.some((item) => item.id === 'mcp-demo')).toBe(true);
    expect(extensionStore.getState().refreshing).toBe(false);

    await searchMarketplace('ext', 1);
    await searchMarketplace('ext', 2);
    expect(state.wsInvoke).toHaveBeenCalledWith(EXTENSION_COMMANDS.marketplaceSearch, { query: 'ext', page: 2 });
    expect(extensionStore.getState().marketplace.items.map((item) => item.id)).toEqual([1, 2]);
    expect(extensionStore.getState().marketplace.hasMore).toBe(false);
  });

  it('connects UI surfaces to real backend commands and dialogs', () => {
    const view = readFileSync(resolve(process.cwd(), 'frontend/src/features/extensions/ExtensionsView.tsx'), 'utf8');
    for (const token of ['refreshExtensionStatus', 'ConnectorDialog', 'SkillDialog', "kind: 'add-connector'", 'Add connector', 'Add skill']) {
      expect(view).toContain(token);
    }
    const store = readFileSync(resolve(process.cwd(), 'frontend/src/stores/extensionStore.ts'), 'utf8');
    for (const token of [
      'EXTENSION_COMMANDS.connectorSave',
      'EXTENSION_COMMANDS.connectorRemove',
      'EXTENSION_COMMANDS.connectorToggle',
      'EXTENSION_COMMANDS.skillsDelete',
      "'skills_save'",
      'EXTENSION_COMMANDS.refreshMcpStatus',
      "type === 'connectors_changed'",
      'page: response.page ?? page',
    ]) {
      expect(store).toContain(token);
    }
    const backend = readFileSync(resolve(process.cwd(), 'backend/src/commands/extensions.ts'), 'utf8');
    for (const token of [
      'EXTENSION_COMMANDS.connectorSave',
      'EXTENSION_COMMANDS.connectorRemove',
      'EXTENSION_COMMANDS.connectorToggle',
      'EXTENSION_COMMANDS.skillsDelete',
      "'skills_save'",
      'MARKETPLACE_PAGE_SIZE',
    ]) {
      expect(backend).toContain(token);
    }
  });
});
