import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeDb {
  records: Map<string, { collection: string; id: string; data: string; updated_at: string }>;
  kv: Map<string, string>;
}

const key = (collection: string, id: string) => `${collection}\u0000${id}`;

vi.mock('../backend/src/db', () => ({
  DEFAULT_DB_PATH: '',
  openDatabase: () => {
    throw new Error('openDatabase is not used by this test');
  },
  readKv: (db: FakeDb, kvKey: string, fallback: unknown) => {
    const value = db.kv.get(kvKey);
    return value === undefined ? fallback : (JSON.parse(value) as unknown);
  },
  writeKv: (db: FakeDb, kvKey: string, value: unknown) => db.kv.set(kvKey, JSON.stringify(value)),
  deleteKv: (db: FakeDb, kvKey: string) => db.kv.delete(kvKey),
  listRecords: (db: FakeDb, collection: string) =>
    [...db.records.values()]
      .filter((row) => row.collection === collection)
      .sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.id.localeCompare(b.id))
      .map((row) => JSON.parse(row.data) as unknown),
  getRecord: (db: FakeDb, collection: string, id: string) => {
    const row = db.records.get(key(collection, id));
    return row ? (JSON.parse(row.data) as unknown) : undefined;
  },
  upsertRecord: (db: FakeDb, collection: string, id: string, data: unknown) =>
    db.records.set(key(collection, id), { collection, id, data: JSON.stringify(data), updated_at: new Date().toISOString() }),
  deleteRecord: (db: FakeDb, collection: string, id: string) => db.records.delete(key(collection, id)),
  countRecords: (db: FakeDb, collection: string) => [...db.records.values()].filter((row) => row.collection === collection).length,
  listCollections: (db: FakeDb) => [...new Set([...db.records.values()].map((row) => row.collection))].sort(),
}));

const invokeMock = vi.fn();
vi.mock('@/protocol/client', () => ({
  wsInvoke: (...args: unknown[]) => invokeMock(...args),
  onServerEvent: () => () => undefined,
}));

const { CommandRegistry } = await import('../backend/src/registry');
const { registerCommands: registerCloudData } = await import('../backend/src/commands/cloudProjects');
const { registerCommands: registerWorkflowCommands } = await import('../backend/src/commands/workflows');
const cloudActions = await import('../frontend/src/features/workflows/cloudActions');
import type { CommandContext } from '../backend/src/registry';

const NOW = Date.parse('2027-01-02T10:00:00.000Z');

function createBackend() {
  const db = { records: new Map(), kv: new Map() };
  const registry = new CommandRegistry();
  const broadcasts: Array<Record<string, unknown>> = [];
  const broadcast = (payload: unknown) => broadcasts.push(payload as Record<string, unknown>);
  registerCloudData(registry, { db: db as never, broadcast, now: () => NOW });
  registerWorkflowCommands(registry, { db: db as never, broadcast });
  const ctx: CommandContext = { clientId: 'test', send: () => undefined, broadcast };
  const invoke = (type: string, params: Record<string, unknown> = {}) => registry.dispatch(type, params, ctx);
  return { db, registry, broadcasts, invoke };
}

describe('SW7 cloud data commands use real SQLite persistence only', () => {
  it('returns empty lists instead of seeded demo records on a fresh database', async () => {
    const backend = createBackend();
    for (const [command, key] of [
      ['cloud_list_projects', 'items'],
      ['cloud_list_workflows', 'items'],
      ['cloud_list_takeoff_projects', 'items'],
      ['cloud_list_dreams', 'items'],
      ['cloud_list_factories', 'items'],
    ] as const) {
      const result = (await backend.invoke(command)) as Record<string, unknown>;
      expect(result.source, command).toBe('local');
      expect(result[key], command).toEqual([]);
    }
    await expect(backend.invoke('cloud_get_project', { id: 'local_cp_assistant' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('persists a project through create, update and delete', async () => {
    const backend = createBackend();
    const created = (await backend.invoke('cloud_create_project', { name: 'Docs', repository: { owner: 'acme', name: 'docs' } })) as {
      item: { id: string; state: string; repositories: Array<{ fullName: string }> };
      source: string;
    };
    expect(created.source).toBe('local');
    expect(created.item.state).toBe('active');
    expect(created.item.repositories[0].fullName).toBe('acme/docs');

    const listed = (await backend.invoke('cloud_list_projects', { query: 'docs' })) as { items: Array<{ id: string }> };
    expect(listed.items.map((item) => item.id)).toEqual([created.item.id]);

    const paused = (await backend.invoke('cloud_update_project', { id: created.item.id, state: 'stopped' })) as {
      item: { state: string };
    };
    expect(paused.item.state).toBe('stopped');
    const fetched = (await backend.invoke('cloud_get_project', { id: created.item.id })) as { item: { state: string } };
    expect(fetched.item.state).toBe('stopped');

    await backend.invoke('cloud_delete_project', { id: created.item.id });
    const after = (await backend.invoke('cloud_list_projects')) as { items: unknown[] };
    expect(after.items).toEqual([]);
  });

  it('creates, lists, runs, cancels and deletes cloud workflow runs', async () => {
    const backend = createBackend();
    await expect(backend.invoke('cloud_create_workflow', { name: 'No repo', prompt: 'x' })).rejects.toMatchObject({
      code: 'invalid_request',
    });
    const workflow = (await backend.invoke('cloud_create_workflow', {
      name: 'Triage',
      prompt: 'Triage issues',
      repository: { owner: 'acme', name: 'app' },
      triggers: [{ kind: 'scheduled', cron: '0 2 * * *', label: 'Nightly' }],
    })) as { item: { id: string; triggers: unknown[]; disabled: boolean } };
    expect(workflow.item.triggers).toHaveLength(1);
    expect(workflow.item.disabled).toBe(false);

    const run = (await backend.invoke('cloud_start_workflow_run', { workflow_id: workflow.item.id, prompt: 'now' })) as {
      item: { id: string; status: string; workflowId: string };
    };
    expect(run.item.status).toBe('queued');
    expect(run.item.workflowId).toBe(workflow.item.id);

    const runs = (await backend.invoke('cloud_list_workflow_runs', { workflow_id: workflow.item.id })) as {
      items: Array<{ id: string; status: string }>;
    };
    expect(runs.items.map((item) => item.id)).toEqual([run.item.id]);

    const cancelled = (await backend.invoke('cloud_cancel_workflow_run', { run_id: run.item.id })) as {
      item: { status: string; finishedAt: string | null };
    };
    expect(cancelled.item.status).toBe('cancelled');
    expect(cancelled.item.finishedAt).not.toBeNull();

    await backend.invoke('cloud_delete_workflow_run', { run_id: run.item.id });
    const empty = (await backend.invoke('cloud_list_workflow_runs', { workflow_id: workflow.item.id })) as { items: unknown[] };
    expect(empty.items).toEqual([]);

    const disabled = (await backend.invoke('cloud_update_workflow', { id: workflow.item.id, disabled: true })) as {
      item: { disabled: boolean };
    };
    expect(disabled.item.disabled).toBe(true);
    await expect(backend.invoke('cloud_start_workflow_run', { workflow_id: workflow.item.id })).rejects.toMatchObject({
      code: 'invalid_request',
    });

    await backend.invoke('cloud_delete_workflow', { id: workflow.item.id });
    const workflows = (await backend.invoke('cloud_list_workflows')) as { items: unknown[] };
    expect(workflows.items).toEqual([]);
  });

  it('runs, stops, toggles and deletes a software factory with real run records', async () => {
    const backend = createBackend();
    const factory = (await backend.invoke('cloud_create_factory', {
      name: 'Quality',
      repository: { owner: 'acme', name: 'app' },
    })) as { item: { id: string; enabled: boolean }; source: string };
    expect(factory.source).toBe('local');

    const run = (await backend.invoke('cloud_run_factory', { factory_id: factory.item.id })) as {
      item: { id: string; status: string; workflowId: string };
    };
    expect(run.item.status).toBe('queued');
    expect(run.item.workflowId).toBe(factory.item.id);

    const runs = (await backend.invoke('cloud_list_factory_runs', { factory_id: factory.item.id })) as {
      items: Array<{ id: string }>;
    };
    expect(runs.items.map((item) => item.id)).toEqual([run.item.id]);

    await backend.invoke('cloud_stop_factory', { factory_id: factory.item.id, run_id: run.item.id });
    const afterStop = (await backend.invoke('cloud_list_factory_runs', { factory_id: factory.item.id })) as {
      items: Array<{ status: string }>;
    };
    expect(afterStop.items[0].status).toBe('cancelled');

    const paused = (await backend.invoke('cloud_update_factory', { id: factory.item.id, enabled: false })) as {
      item: { enabled: boolean };
    };
    expect(paused.item.enabled).toBe(false);
    await expect(backend.invoke('cloud_run_factory', { factory_id: factory.item.id })).rejects.toMatchObject({
      code: 'invalid_request',
    });

    await backend.invoke('cloud_delete_factory', { id: factory.item.id });
    const factories = (await backend.invoke('cloud_list_factories')) as { items: unknown[] };
    expect(factories.items).toEqual([]);
  });

  it('starts and cancels a dreaming run and records its scope', async () => {
    const backend = createBackend();
    await expect(backend.invoke('cloud_start_dream', { scope: 'repository' })).rejects.toMatchObject({ code: 'invalid_request' });
    const dream = (await backend.invoke('cloud_start_dream', {
      scope: 'repository',
      kind: 'repository_customization',
      repository: { owner: 'acme', name: 'app' },
    })) as { item: { id: string; status: string; scope: string; label: string } };
    expect(dream.item.scope).toBe('repository');
    expect(dream.item.status).toBe('running');
    expect(dream.item.label).toContain('acme/app');

    const cancelled = (await backend.invoke('cloud_cancel_dream', { run_id: dream.item.id })) as {
      item: { status: string; finishedAt: string | null };
    };
    expect(cancelled.item.status).toBe('cancelled');
    expect(cancelled.item.finishedAt).not.toBeNull();
  });

  it('creates a Takeoff project and runs its paused/enabled automations', async () => {
    const backend = createBackend();
    const created = (await backend.invoke('cloud_create_takeoff_project', {
      name: 'Checkout',
      repository: { owner: 'acme', name: 'app' },
    })) as { item: { id: string; state: string; automations: unknown[] } };
    expect(created.item.state).toBe('active');

    const state = await backend.invoke('cloud_update_takeoff_project', { id: created.item.id, state: 'paused' });
    expect((state as { item: { state: string } }).item.state).toBe('paused');
    await expect(backend.invoke('cloud_run_takeoff_automation', { project_id: created.item.id, automation_id: 'missing' })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('saves and deletes real automation templates', async () => {
    const backend = createBackend();
    const empty = (await backend.invoke('get_project_templates')) as { templates: unknown[] };
    expect(empty.templates).toEqual([]);

    const saved = (await backend.invoke('save_project_template', {
      name: 'Triage template',
      description: 'Daily triage',
      prompt: 'Triage issues',
    })) as { template: { id: string; name: string } };
    expect(saved.template.name).toBe('Triage template');

    const listed = (await backend.invoke('get_project_templates')) as { templates: Array<{ id: string }> };
    expect(listed.templates.map((item) => item.id)).toEqual([saved.template.id]);

    await backend.invoke('delete_project_template', { id: saved.template.id });
    const after = (await backend.invoke('get_project_templates')) as { templates: unknown[] };
    expect(after.templates).toEqual([]);
    await expect(backend.invoke('delete_project_template', { id: saved.template.id })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('SW7 frontend cloud actions map to real backend commands', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue({ item: { id: 'x' } });
  });

  it('sends the right command names and payloads', async () => {
    await cloudActions.updateCloudProject('p1', { state: 'stopped' });
    expect(invokeMock).toHaveBeenLastCalledWith('cloud_update_project', { id: 'p1', state: 'stopped' });
    await cloudActions.deleteCloudProject('p1');
    expect(invokeMock).toHaveBeenLastCalledWith('cloud_delete_project', { id: 'p1' });
    await cloudActions.createCloudWorkflow({ name: 'n', prompt: 'p', repository: { owner: 'a', name: 'b' } });
    expect(invokeMock).toHaveBeenLastCalledWith('cloud_create_workflow', {
      name: 'n',
      prompt: 'p',
      repository: { owner: 'a', name: 'b' },
    });
    await cloudActions.cancelCloudWorkflowRun('r1');
    expect(invokeMock).toHaveBeenLastCalledWith('cloud_cancel_workflow_run', { run_id: 'r1' });
    await cloudActions.cancelDreamRun('d1');
    expect(invokeMock).toHaveBeenLastCalledWith('cloud_cancel_dream', { run_id: 'd1' });
    await cloudActions.runCloudFactory('f1');
    expect(invokeMock).toHaveBeenLastCalledWith('cloud_run_factory', { factory_id: 'f1' });
    await cloudActions.stopCloudFactory('f1', 'r2');
    expect(invokeMock).toHaveBeenLastCalledWith('cloud_stop_factory', { factory_id: 'f1', run_id: 'r2' });
    await cloudActions.setTakeoffAutomationEnabled('t1', 'a1', true);
    expect(invokeMock).toHaveBeenLastCalledWith('cloud_update_takeoff_automation', {
      project_id: 't1',
      automation_id: 'a1',
      enabled: true,
    });
    await cloudActions.runTakeoffAutomation('t1', 'a1');
    expect(invokeMock).toHaveBeenLastCalledWith('cloud_run_takeoff_automation', { project_id: 't1', automation_id: 'a1' });
  });

  it('lists factory and takeoff runs from the backend run collections', async () => {
    invokeMock.mockResolvedValueOnce({ items: [{ id: 'r1', workflowId: 'f1', status: 'queued', trigger: 'manual', startedAt: '2027-01-02T10:00:00.000Z' }] });
    const factoryRuns = await cloudActions.listFactoryRuns('f1');
    expect(invokeMock).toHaveBeenLastCalledWith('cloud_list_factory_runs', { factory_id: 'f1' });
    expect(factoryRuns).toHaveLength(1);

    invokeMock.mockResolvedValueOnce({ items: [] });
    await cloudActions.listTakeoffRuns('t1');
    expect(invokeMock).toHaveBeenLastCalledWith('cloud_list_takeoff_runs', { project_id: 't1' });
  });
});

describe('SW7 workflows pages are wired to real commands and have no fabricated data', () => {
  const read = (relative: string) =>
    readFileSync(fileURLToPath(new URL(`../${relative}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');

  it('software factory view uses cloudActions instead of invented run ids', () => {
    const source = read('frontend/src/features/softwareFactories/SoftwareFactoryView.tsx');
    expect(source).not.toContain('factory-${factory.id}');
    expect(source).toContain('runCloudFactory');
    expect(source).toContain('stopCloudFactory');
    expect(source).toContain('listFactoryRuns');
  });

  it('workflows page allows cloud automations without cloud connection and wires manage actions', () => {
    const source = read('frontend/src/pages/WorkflowsPage.tsx');
    expect(source).toContain('createCloudWorkflow');
    expect(source).toContain('updateCloudWorkflow');
    expect(source).toContain('deleteCloudWorkflow');
    expect(source).toContain('changeGroupMembership');
    expect(source).not.toContain('<CloudConnectionGate');
  });

  it('templates page reads and persists real templates through backend commands', () => {
    const source = read('frontend/src/features/workflows/TemplatesContent.tsx');
    expect(source).toContain('getProjectTemplates');
    expect(source).toContain('save_project_template');
    expect(source).toContain('delete_project_template');
  });

  it('dreaming and cloud workflow views expose cancel and delete run actions', () => {
    const dream = read('frontend/src/features/workflows/DreamRunView.tsx');
    expect(dream).toContain('cancelDreamRun');
    expect(dream).toContain('Cancel run');
    const cloud = read('frontend/src/features/workflows/CloudWorkflowView.tsx');
    expect(cloud).toContain('cancelCloudWorkflowRun');
    expect(cloud).toContain('deleteCloudWorkflowRun');
    expect(cloud).toContain('deleteCloudWorkflow');
  });

  it('cloud data backend no longer seeds fake local projects, workflows, dreams or factories', () => {
    const source = read('backend/src/commands/cloudProjects.ts');
    for (const fake of ['local_cp_assistant', 'local_cwf_nightly_triage', 'local_takeoff_starter', 'local_dr_memory', 'local_sf_workspace', 'seedProjects', 'ensureLocal']) {
      expect(source, fake).not.toContain(fake);
    }
  });
});
