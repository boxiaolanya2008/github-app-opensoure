import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { deleteRecord, getRecord, listRecords, upsertRecord } from '../db';
import { readCloudSession, resolveDbCloudBaseUrl, type CloudFetch, type StoredCloudSession } from '../cloud';
import {
  CLOUD_COMMANDS,
  buildCloudUrl,
  type CloudCreateFactoryInput,
  type CloudCreateProjectInput,
  type CloudDreamRun,
  type CloudDreamRunResult,
  type CloudFactory,
  type CloudFactoryResult,
  type CloudItemResult,
  type CloudListResult,
  type CloudProject,
  type CloudProjectResult,
  type CloudStartDreamInput,
  type CloudStartWorkflowRunInput,
  type CloudTakeoffProject,
  type CloudWorkflow,
  type CloudWorkflowResult,
  type CloudWorkflowRun,
  type CloudWorkflowRunResult,
} from '../../../shared/src/domain/cloud';
import type {
  TakeoffAutomation,
  TakeoffProjectSettings,
  WorkflowRepositoryRef,
  WorkflowRunStatus,
  WorkflowTrigger,
} from '../../../shared/src/domain/workflows';
import type { CommandRegistry } from '../registry';

export interface CloudDataDeps {
  db: DatabaseSync;
  broadcast: (payload: unknown) => void;
  fetchImpl?: CloudFetch;
  now?: () => number;
  timeoutMs?: number;
}

const DEFAULT_PROXY_TIMEOUT_MS = 8_000;
const COLLECTIONS = {
  projects: 'cloud_projects',
  workflows: 'cloud_workflows',
  workflowRuns: 'cloud_workflow_runs',
  takeoffProjects: 'cloud_takeoff_projects',
  takeoffRuns: 'cloud_takeoff_runs',
  dreams: 'cloud_dreams',
  factories: 'cloud_factories',
  factoryRuns: 'cloud_factory_runs',
} as const;
const ENDPOINTS = {
  projects: '/api/projects.php',
  workflows: '/api/workflows.php',
  workflowRuns: '/api/workflow_runs.php',
  takeoffProjects: '/api/takeoff_projects.php',
  dreams: '/api/dreams.php',
  factories: '/api/factories.php',
} as const;

const RUN_STATUSES: readonly WorkflowRunStatus[] = [
  'queued',
  'pending',
  'running',
  'succeeded',
  'blocked',
  'completed_with_blocked_actions',
  'failed',
  'cancelled',
  'unavailable',
];
const PROJECT_STATES = ['active', 'stopped', 'starting', 'pending_setup'] as const;
const PROJECT_AUTONOMIES = ['supervised', 'semi_autonomous', 'autonomous', 'full'] as const;
const TAKEOFF_STATES = ['active', 'paused', 'proposal', 'archived'] as const;
const DREAM_STATUSES: readonly CloudDreamRun['status'][] = [
  'running',
  'completed',
  'completed_with_warnings',
  'failed',
  'cancelled',
  'awaiting_result',
];
const DREAM_OUTCOMES: readonly CloudDreamRun['outcome'][] = ['proposed_changes', 'no_changes', 'no_pull_request', 'unknown'];
const TERMINAL_RUN_STATUSES: ReadonlySet<WorkflowRunStatus> = new Set([
  'succeeded',
  'failed',
  'blocked',
  'completed_with_blocked_actions',
  'cancelled',
  'unavailable',
]);

function commandError(message: string, code: string): Error & { code: string } {
  const error = new Error(message) as Error & { code: string };
  error.code = code;
  return error;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function stringParam(params: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = text(params[key]);
    if (value) return value;
  }
  return undefined;
}

function booleanParam(params: Record<string, unknown>, key: string): boolean | undefined {
  return typeof params[key] === 'boolean' ? (params[key] as boolean) : undefined;
}

function requiredParam(params: Record<string, unknown>, ...keys: string[]): string {
  const value = stringParam(params, ...keys);
  if (!value) throw commandError(`Missing required parameter: ${keys[0]}`, 'invalid_request');
  return value;
}

function repositoryFrom(value: unknown): WorkflowRepositoryRef | null {
  if (!isRecord(value)) return null;
  const owner = text(value.owner);
  const name = text(value.name) ?? text(value.repo);
  if (!owner || !name) return null;
  return { owner, name };
}

function localActor(db: DatabaseSync): { login: string; name?: string } {
  const accounts = listRecords<{ login?: string; name?: string; isDefault?: boolean }>(db, 'accounts');
  const account = accounts.find((entry) => entry.isDefault && text(entry.login)) ?? accounts.find((entry) => text(entry.login));
  if (account && text(account.login)) return { login: account.login as string, name: text(account.name) };
  return { login: 'local' };
}

function unwrapData(payload: unknown): unknown {
  if (!isRecord(payload)) return payload;
  for (const key of ['data', 'result', 'payload']) {
    const inner = payload[key];
    if (isRecord(inner) || Array.isArray(inner)) return inner;
  }
  return payload;
}

function extractItems(payload: unknown, key: string): unknown[] {
  const root = unwrapData(payload);
  if (Array.isArray(root)) return root;
  if (!isRecord(root)) return [];
  for (const field of ['items', key, 'results', 'list']) {
    if (Array.isArray(root[field])) return root[field] as unknown[];
  }
  return [];
}

function extractItem(payload: unknown, key: string): Record<string, unknown> | null {
  const root = unwrapData(payload);
  if (!isRecord(root)) return null;
  for (const candidate of [root.item, root[key], root]) {
    if (!isRecord(candidate)) continue;
    if (isRecord(candidate.item)) return candidate.item;
    if (isRecord(candidate.data) && text(candidate.data.id) !== undefined) return candidate.data;
    if (text(candidate.id) !== undefined || text(candidate.name)) return candidate;
  }
  return null;
}

async function proxyRequest(
  deps: CloudDataDeps,
  session: StoredCloudSession,
  method: 'GET' | 'POST',
  path: string,
  options: { query?: Record<string, string | undefined>; body?: unknown } = {},
): Promise<unknown | undefined> {
  const fetchImpl = deps.fetchImpl ?? (typeof globalThis.fetch === 'function' ? (globalThis.fetch.bind(globalThis) as CloudFetch) : undefined);
  if (!fetchImpl) return undefined;
  let url: string;
  try {
    const target = new URL(buildCloudUrl(session.baseUrl || resolveDbCloudBaseUrl(deps.db), path));
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined && value.length > 0) target.searchParams.set(key, value);
    }
    url = target.toString();
  } catch {
    return undefined;
  }
  const timeoutMs = deps.timeoutMs ?? DEFAULT_PROXY_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetchImpl(url, {
      method,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${session.token}`,
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    if (!response.ok) return undefined;
    const raw = await response.text();
    if (!raw.trim()) return undefined;
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function normalizeProject(raw: Record<string, unknown>, db: DatabaseSync, nowIso: string): CloudProject | null {
  const name = text(raw.name);
  if (!name) return null;
  const repositories = Array.isArray(raw.repositories)
    ? raw.repositories.filter(isRecord).flatMap((entry) => {
        const owner = text(entry.owner);
        const repoName = text(entry.name);
        const fullName = text(entry.fullName) ?? text(entry.full_name) ?? (owner && repoName ? `${owner}/${repoName}` : undefined);
        if (!fullName || !owner || !repoName) return [];
        return [
          {
            id: text(entry.id) ?? fullName,
            fullName,
            owner,
            name: repoName,
            private: entry.private === true,
            defaultBranch: text(entry.defaultBranch) ?? text(entry.default_branch),
            pushAccess: entry.pushAccess === true,
          },
        ];
      })
    : [];
  const state = text(raw.state);
  const autonomy = text(raw.autonomy);
  const codeShipping = text(raw.codeShipping);
  const original = text(raw.createdBy && isRecord(raw.createdBy) ? raw.createdBy.login : undefined);
  return {
    id: text(raw.id) ?? `cp_${randomUUID()}`,
    name,
    description: text(raw.description),
    goal: text(raw.goal),
    icon: text(raw.icon),
    color: text(raw.color),
    repositories,
    repositoriesComplete: raw.repositoriesComplete === true,
    templateId: text(raw.templateId) ?? null,
    state: PROJECT_STATES.includes(state as (typeof PROJECT_STATES)[number]) ? (state as CloudProject['state']) : 'active',
    autonomy: PROJECT_AUTONOMIES.includes(autonomy as (typeof PROJECT_AUTONOMIES)[number])
      ? (autonomy as CloudProject['autonomy'])
      : 'supervised',
    codeShipping:
      codeShipping === 'propose' || codeShipping === 'self_manage' || codeShipping === 'autonomous' ? codeShipping : undefined,
    createdBy: original ? (raw.createdBy as CloudProject['createdBy']) : localActor(db),
    createdAt: text(raw.createdAt) ?? text(raw.created_at) ?? nowIso,
    updatedAt: text(raw.updatedAt) ?? text(raw.updated_at) ?? nowIso,
    origin: 'projects',
  };
}

function normalizeTriggers(value: unknown): WorkflowTrigger[] {
  if (!Array.isArray(value)) return [{ kind: 'manual' }];
  const triggers: WorkflowTrigger[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const kind = item.kind ?? item.type ?? (text(item.event) ? 'repository_events' : undefined);
    if (kind === 'manual' || kind === 'scheduled' || kind === 'repository_events') {
      const events = Array.isArray(item.events)
        ? item.events.filter((entry): entry is string => typeof entry === 'string')
        : text(item.event)
          ? [text(item.event) as string]
          : undefined;
      triggers.push({
        kind,
        label: text(item.label),
        cron: text(item.cron),
        events,
        filters: isRecord(item.filters) ? (item.filters as Record<string, string>) : undefined,
      });
    }
  }
  return triggers.length > 0 ? triggers : [{ kind: 'manual' }];
}

function normalizeWorkflow(raw: Record<string, unknown>, db: DatabaseSync, nowIso: string): CloudWorkflow | null {
  const name = text(raw.name);
  const repository = repositoryFrom(raw.repository);
  if (!name || !repository) return null;
  const triggers = Array.isArray(raw.triggers) ? raw.triggers.filter(isRecord) : [];
  return {
    id: text(raw.id) ?? `cwf_${randomUUID()}`,
    name,
    description: text(raw.description),
    prompt: text(raw.prompt) ?? '',
    disabled: raw.disabled === true,
    repository,
    model: text(raw.model),
    reasoningEffort: text(raw.reasoningEffort) ?? text(raw.reasoning_effort),
    tools: Array.isArray(raw.tools) ? raw.tools.filter((tool): tool is string => typeof tool === 'string') : [],
    triggers: triggers.map((trigger) => ({
      event: text(trigger.event),
      cron: text(trigger.cron),
      label: text(trigger.label),
      filters: isRecord(trigger.filters) ? (trigger.filters as Record<string, string>) : undefined,
    })),
    runLimit: typeof raw.runLimit === 'number' ? raw.runLimit : undefined,
    createdBy: isRecord(raw.createdBy) && text(raw.createdBy.login) ? (raw.createdBy as CloudWorkflow['createdBy']) : localActor(db),
    createdAt: text(raw.createdAt) ?? text(raw.created_at) ?? nowIso,
    updatedAt: text(raw.updatedAt) ?? text(raw.updated_at) ?? nowIso,
    currentRevisionId: text(raw.currentRevisionId) ?? 'rev_remote',
    environment: text(raw.environment),
    branch: text(raw.branch),
  };
}

function normalizeWorkflowRun(raw: Record<string, unknown>, workflowId: string, nowIso: string): CloudWorkflowRun {
  const status = text(raw.status);
  const trigger = text(raw.trigger);
  return {
    id: text(raw.id) ?? `crun_${randomUUID()}`,
    workflowId: text(raw.workflowId) ?? text(raw.workflow_id) ?? workflowId,
    status: RUN_STATUSES.includes(status as WorkflowRunStatus) ? (status as WorkflowRunStatus) : 'queued',
    trigger: trigger === 'manual' || trigger === 'scheduled' || trigger === 'catch_up' ? trigger : 'manual',
    startedAt: text(raw.startedAt) ?? text(raw.started_at) ?? nowIso,
    finishedAt: text(raw.finishedAt) ?? text(raw.finished_at) ?? null,
    sessionId: text(raw.sessionId) ?? text(raw.session_id) ?? null,
    runUrl: text(raw.runUrl) ?? text(raw.run_url),
    error: text(raw.error) ?? null,
    summary: text(raw.summary),
    updatedAt: text(raw.updatedAt) ?? text(raw.updated_at) ?? nowIso,
  };
}

function normalizeAutomation(raw: unknown, nowIso: string): TakeoffAutomation | null {
  if (!isRecord(raw)) return null;
  const name = text(raw.name);
  const repository = repositoryFrom(raw.repository);
  if (!name || !repository) return null;
  const status = text(raw.status);
  const enabled = raw.enabled !== false;
  return {
    id: text(raw.id) ?? `to_auto_${randomUUID()}`,
    name,
    description: text(raw.description),
    prompt: text(raw.prompt),
    repository,
    enabled,
    schedule: text(raw.schedule),
    lastRunAt: text(raw.lastRunAt) ?? text(raw.last_run_at) ?? null,
    status: status === 'active' || status === 'paused' || status === 'proposal' ? status : enabled ? 'active' : 'paused',
  };
}

function normalizeTakeoffSettings(raw: unknown, projectId: string, fallbackAutonomy: CloudProject['autonomy']): TakeoffProjectSettings {
  const record = isRecord(raw) ? raw : {};
  const autonomy = text(record.autonomy);
  const codeShipping = text(record.codeShipping);
  const environments = Array.isArray(record.environments)
    ? record.environments.filter((entry): entry is string => typeof entry === 'string')
    : [];
  const connectors = Array.isArray(record.connectors)
    ? record.connectors.filter(isRecord).flatMap((entry) => {
        const status = text(entry.status);
        if (!text(entry.id) || !text(entry.name)) return [];
        return [
          {
            id: text(entry.id) as string,
            name: text(entry.name) as string,
            status:
              status === 'connected' || status === 'disconnected' || status === 'reconnect_required'
                ? (status as 'connected' | 'disconnected' | 'reconnect_required')
                : 'disconnected',
          },
        ];
      })
    : [];
  return {
    projectId: text(record.projectId) ?? projectId,
    autonomy: PROJECT_AUTONOMIES.includes(autonomy as (typeof PROJECT_AUTONOMIES)[number])
      ? (autonomy as CloudProject['autonomy'])
      : fallbackAutonomy,
    codeShipping:
      codeShipping === 'propose' || codeShipping === 'self_manage' || codeShipping === 'autonomous' ? codeShipping : 'propose',
    repositoryAutonomy: isRecord(record.repositoryAutonomy)
      ? (record.repositoryAutonomy as TakeoffProjectSettings['repositoryAutonomy'])
      : {},
    environments,
    connectors,
  };
}

function normalizeTakeoffProject(raw: Record<string, unknown>, db: DatabaseSync, nowIso: string): CloudTakeoffProject | null {
  const name = text(raw.name);
  if (!name) return null;
  const id = text(raw.id) ?? `takeoff_${randomUUID()}`;
  const state = text(raw.state);
  const settingsRaw = isRecord(raw.settings) ? raw.settings : {};
  const settingsAutonomy = text(settingsRaw.autonomy);
  const baseAutonomy = PROJECT_AUTONOMIES.includes(settingsAutonomy as (typeof PROJECT_AUTONOMIES)[number])
    ? (settingsAutonomy as CloudProject['autonomy'])
    : 'supervised';
  const automations = Array.isArray(raw.automations)
    ? raw.automations.map((item) => normalizeAutomation(item, nowIso)).filter((item): item is TakeoffAutomation => item !== null)
    : [];
  return {
    id,
    name,
    description: text(raw.description),
    repository: repositoryFrom(raw.repository),
    branch: text(raw.branch),
    state: TAKEOFF_STATES.includes(state as (typeof TAKEOFF_STATES)[number]) ? (state as CloudTakeoffProject['state']) : 'active',
    automations,
    settings: normalizeTakeoffSettings(settingsRaw, id, baseAutonomy),
    createdBy: isRecord(raw.createdBy) && text(raw.createdBy.login) ? (raw.createdBy as CloudTakeoffProject['createdBy']) : localActor(db),
    createdAt: text(raw.createdAt) ?? text(raw.created_at) ?? nowIso,
    updatedAt: text(raw.updatedAt) ?? text(raw.updated_at) ?? nowIso,
  };
}

function normalizeDreamRun(raw: Record<string, unknown>, nowIso: string): CloudDreamRun {
  const scope = text(raw.scope);
  const kind = text(raw.kind);
  const status = text(raw.status);
  const outcome = text(raw.outcome);
  return {
    id: text(raw.id) ?? `dr_${randomUUID()}`,
    accountId: text(raw.accountId) ?? text(raw.account_id) ?? 'local',
    scope: scope === 'repository' ? 'repository' : 'personal',
    kind: kind === 'repository_customization' || kind === 'code_review_customization' ? kind : 'memory_curation',
    label: text(raw.label) ?? 'Dream run',
    status: DREAM_STATUSES.includes(status as CloudDreamRun['status']) ? (status as CloudDreamRun['status']) : 'running',
    startedAt: text(raw.startedAt) ?? text(raw.started_at) ?? nowIso,
    finishedAt: text(raw.finishedAt) ?? text(raw.finished_at) ?? null,
    repository: repositoryFrom(raw.repository),
    summary: text(raw.summary) ?? null,
    outcome: DREAM_OUTCOMES.includes(outcome as CloudDreamRun['outcome']) ? (outcome as CloudDreamRun['outcome']) : 'unknown',
    pullRequestUrl: text(raw.pullRequestUrl) ?? text(raw.pull_request_url) ?? null,
    changes: Array.isArray(raw.changes) ? (raw.changes as CloudDreamRun['changes']) : [],
  };
}

function normalizeFactory(raw: Record<string, unknown>, nowIso: string): CloudFactory | null {
  const name = text(raw.name);
  const repository = repositoryFrom(raw.repository);
  if (!name || !repository) return null;
  const id = text(raw.id) ?? `sf_${randomUUID()}`;
  return {
    id,
    name,
    repository,
    description: text(raw.description),
    enabled: raw.enabled !== false,
    createdAt: text(raw.createdAt) ?? text(raw.created_at) ?? nowIso,
    updatedAt: text(raw.updatedAt) ?? text(raw.updated_at) ?? nowIso,
    currentRevisionId: text(raw.currentRevisionId) ?? 'rev_remote',
  };
}

function filterAndSlice<T>(items: T[], params: Record<string, unknown>, fields: Array<keyof T>): T[] {
  const query = stringParam(params, 'query', 'q', 'search')?.toLowerCase();
  const filtered = query
    ? items.filter((item) => fields.some((field) => typeof item[field] === 'string' && (item[field] as string).toLowerCase().includes(query)))
    : items;
  const rawLimit = typeof params.limit === 'number' ? params.limit : Number(params.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : undefined;
  return limit ? filtered.slice(0, limit) : filtered;
}

function saveLocal<T extends { id: string; updatedAt?: string }>(
  db: DatabaseSync,
  collection: string,
  item: T,
  updatedAt: string,
): T {
  const saved = item.updatedAt ? item : { ...item, updatedAt };
  upsertRecord(db, collection, saved.id, saved);
  return saved;
}

function sortByStarted<T extends { startedAt?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => Date.parse(b.startedAt ?? '') - Date.parse(a.startedAt ?? ''));
}

function isActiveRun(run: { status: WorkflowRunStatus }): boolean {
  return !TERMINAL_RUN_STATUSES.has(run.status);
}

export function registerCommands(registry: CommandRegistry, deps: CloudDataDeps): void {
  const { db } = deps;
  const now = deps.now ?? (() => Date.now());
  const nowIso = () => new Date(now()).toISOString();
  const currentSession = () => readCloudSession(db, { now: now() });

  const registerIfAbsent = (type: string, handler: (params: Record<string, unknown>) => unknown | Promise<unknown>) => {
    if (registry.has(type)) return;
    registry.register(type, (params) => handler(params));
  };

  const cloudList = async <T extends { id: string }>(
    params: Record<string, unknown>,
    collection: string,
    endpoint: string,
    payloadKey: string,
    normalize: (raw: Record<string, unknown>) => T | null,
    fields: Array<keyof T>,
  ): Promise<CloudListResult<T>> => {
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'GET', endpoint, { query: { q: stringParam(params, 'query', 'q') } });
      if (payload !== undefined) {
        const items = filterAndSlice(
          extractItems(payload, payloadKey)
            .filter(isRecord)
            .map(normalize)
            .filter((item): item is T => item !== null),
          params,
          fields,
        );
        return { items, source: 'cloud', total: items.length };
      }
    }
    const items = filterAndSlice(listRecords<T>(db, collection), params, fields);
    return { items, source: 'local', total: items.length };
  };

  const cloudGet = async <T extends { id: string }>(
    id: string,
    collection: string,
    endpoint: string,
    payloadKey: string,
    normalize: (raw: Record<string, unknown>) => T | null,
  ): Promise<CloudItemResult<T>> => {
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'GET', endpoint, { query: { id } });
      if (payload !== undefined) {
        const raw = extractItem(payload, payloadKey);
        const item = raw ? normalize(raw) : null;
        if (item) return { item, source: 'cloud' };
      }
    }
    const item = getRecord<T>(db, collection, id);
    if (!item) throw commandError(`Not found: ${id}`, 'not_found');
    return { item, source: 'local' };
  };

  const loadProject = (id: string): CloudProject => {
    const project = getRecord<CloudProject>(db, COLLECTIONS.projects, id);
    if (!project) throw commandError(`Not found: ${id}`, 'not_found');
    return project;
  };

  const loadWorkflow = (id: string): CloudWorkflow => {
    const workflow = getRecord<CloudWorkflow>(db, COLLECTIONS.workflows, id);
    if (!workflow) throw commandError(`Not found: ${id}`, 'not_found');
    return workflow;
  };

  const loadTakeoff = (id: string): CloudTakeoffProject => {
    const project = getRecord<CloudTakeoffProject>(db, COLLECTIONS.takeoffProjects, id);
    if (!project) throw commandError(`Not found: ${id}`, 'not_found');
    return project;
  };

  const loadFactory = (id: string): CloudFactory => {
    const factory = getRecord<CloudFactory>(db, COLLECTIONS.factories, id);
    if (!factory) throw commandError(`Not found: ${id}`, 'not_found');
    return factory;
  };

  const createProject = async (params: Record<string, unknown>): Promise<CloudProjectResult> => {
    const name = requiredParam(params, 'name');
    const repository = repositoryFrom(params.repository ?? params.repo);
    const input: CloudCreateProjectInput = {
      name,
      description: stringParam(params, 'description'),
      goal: stringParam(params, 'goal'),
      repository,
    };
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'POST', ENDPOINTS.projects, { body: input });
      const raw = payload !== undefined ? extractItem(payload, 'project') : null;
      const normalized = raw ? normalizeProject(raw, db, nowIso()) : null;
      if (normalized) return { item: normalized, source: 'cloud' };
    }
    const timestamp = nowIso();
    const project: CloudProject = {
      id: `cp_${randomUUID()}`,
      name,
      description: input.description,
      goal: input.goal,
      repositories: repository
        ? [
            {
              id: `${repository.owner}/${repository.name}`,
              fullName: `${repository.owner}/${repository.name}`,
              owner: repository.owner,
              name: repository.name,
            },
          ]
        : [],
      repositoriesComplete: Boolean(repository),
      templateId: null,
      state: repository ? 'active' : 'pending_setup',
      autonomy: 'supervised',
      codeShipping: 'propose',
      createdBy: localActor(db),
      createdAt: timestamp,
      updatedAt: timestamp,
      origin: 'projects',
    };
    saveLocal(db, COLLECTIONS.projects, project, timestamp);
    return { item: project, source: 'local' };
  };

  const updateProject = async (params: Record<string, unknown>): Promise<CloudProjectResult> => {
    const id = requiredParam(params, 'id', 'project_id', 'projectId');
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'POST', ENDPOINTS.projects, {
        body: {
          id,
          action: 'update',
          name: stringParam(params, 'name'),
          description: stringParam(params, 'description'),
          goal: stringParam(params, 'goal'),
          state: stringParam(params, 'state'),
          autonomy: stringParam(params, 'autonomy'),
        },
      });
      const raw = payload !== undefined ? extractItem(payload, 'project') : null;
      const normalized = raw ? normalizeProject(raw, db, nowIso()) : null;
      if (normalized) return { item: normalized, source: 'cloud' };
    }
    const existing = loadProject(id);
    const state = stringParam(params, 'state');
    const autonomy = stringParam(params, 'autonomy');
    const next: CloudProject = {
      ...existing,
      name: stringParam(params, 'name') ?? existing.name,
      description: typeof params.description === 'string' ? text(params.description) : existing.description,
      goal: typeof params.goal === 'string' ? text(params.goal) : existing.goal,
      state: PROJECT_STATES.includes(state as (typeof PROJECT_STATES)[number]) ? (state as CloudProject['state']) : existing.state,
      autonomy: PROJECT_AUTONOMIES.includes(autonomy as (typeof PROJECT_AUTONOMIES)[number])
        ? (autonomy as CloudProject['autonomy'])
        : existing.autonomy,
      updatedAt: nowIso(),
    };
    saveLocal(db, COLLECTIONS.projects, next, next.updatedAt);
    return { item: next, source: 'local' };
  };

  const deleteProject = async (params: Record<string, unknown>) => {
    const id = requiredParam(params, 'id', 'project_id', 'projectId');
    const session = currentSession();
    if (session) {
      await proxyRequest(deps, session, 'POST', ENDPOINTS.projects, { body: { id, action: 'delete' } });
    }
    if (!deleteRecord(db, COLLECTIONS.projects, id)) {
      if (!session) throw commandError(`Not found: ${id}`, 'not_found');
    }
    return { ok: true };
  };

  const createWorkflow = async (params: Record<string, unknown>): Promise<CloudWorkflowResult> => {
    const name = requiredParam(params, 'name');
    const repository = repositoryFrom(params.repository ?? params.repo);
    if (!repository) throw commandError('Choose a repository (owner/name) for this cloud automation.', 'invalid_request');
    const prompt = stringParam(params, 'prompt') ?? '';
    if (!prompt) throw commandError('Describe what this cloud automation should do.', 'invalid_request');
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'POST', ENDPOINTS.workflows, {
        body: {
          name,
          description: stringParam(params, 'description'),
          prompt,
          repository,
          triggers: params.triggers,
          disabled: params.disabled === true,
          branch: stringParam(params, 'branch'),
          model: stringParam(params, 'model'),
        },
      });
      const raw = payload !== undefined ? extractItem(payload, 'workflow') : null;
      const normalized = raw ? normalizeWorkflow(raw, db, nowIso()) : null;
      if (normalized) return { item: normalized, source: 'cloud' };
    }
    const timestamp = nowIso();
    const workflow: CloudWorkflow = {
      id: `cwf_${randomUUID()}`,
      name,
      description: stringParam(params, 'description'),
      prompt,
      disabled: params.disabled === true,
      repository,
      model: stringParam(params, 'model'),
      reasoningEffort: stringParam(params, 'reasoningEffort', 'reasoning_effort'),
      tools: Array.isArray(params.tools) ? params.tools.filter((tool): tool is string => typeof tool === 'string') : [],
      triggers: normalizeTriggers(params.triggers),
      branch: stringParam(params, 'branch'),
      createdBy: localActor(db),
      createdAt: timestamp,
      updatedAt: timestamp,
      currentRevisionId: `rev_${randomUUID()}`,
    };
    saveLocal(db, COLLECTIONS.workflows, workflow, timestamp);
    return { item: workflow, source: 'local' };
  };

  const updateWorkflow = async (params: Record<string, unknown>): Promise<CloudWorkflowResult> => {
    const id = requiredParam(params, 'id', 'workflow_id', 'workflowId');
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'POST', ENDPOINTS.workflows, {
        body: {
          id,
          action: 'update',
          name: stringParam(params, 'name'),
          description: stringParam(params, 'description'),
          prompt: stringParam(params, 'prompt'),
          disabled: booleanParam(params, 'disabled'),
          branch: stringParam(params, 'branch'),
          model: stringParam(params, 'model'),
        },
      });
      const raw = payload !== undefined ? extractItem(payload, 'workflow') : null;
      const normalized = raw ? normalizeWorkflow(raw, db, nowIso()) : null;
      if (normalized) return { item: normalized, source: 'cloud' };
    }
    const existing = loadWorkflow(id);
    const repository = params.repository !== undefined ? repositoryFrom(params.repository) : existing.repository;
    const next: CloudWorkflow = {
      ...existing,
      name: stringParam(params, 'name') ?? existing.name,
      description: typeof params.description === 'string' ? text(params.description) : existing.description,
      prompt: typeof params.prompt === 'string' ? params.prompt : existing.prompt,
      disabled: booleanParam(params, 'disabled') ?? existing.disabled,
      repository: repository ?? existing.repository,
      branch: typeof params.branch === 'string' ? text(params.branch) : existing.branch,
      model: typeof params.model === 'string' ? text(params.model) : existing.model,
      triggers: params.triggers !== undefined ? normalizeTriggers(params.triggers) : existing.triggers,
      updatedAt: nowIso(),
      currentRevisionId: `rev_${randomUUID()}`,
    };
    saveLocal(db, COLLECTIONS.workflows, next, next.updatedAt);
    return { item: next, source: 'local' };
  };

  const deleteWorkflow = async (params: Record<string, unknown>) => {
    const id = requiredParam(params, 'id', 'workflow_id', 'workflowId');
    const session = currentSession();
    if (session) {
      await proxyRequest(deps, session, 'POST', ENDPOINTS.workflows, { body: { id, action: 'delete' } });
    }
    if (!deleteRecord(db, COLLECTIONS.workflows, id)) {
      if (!session) throw commandError(`Not found: ${id}`, 'not_found');
    }
    for (const run of listRecords<CloudWorkflowRun>(db, COLLECTIONS.workflowRuns)) {
      if (run.workflowId === id) deleteRecord(db, COLLECTIONS.workflowRuns, run.id);
    }
    return { ok: true };
  };

  const startWorkflowRun = async (params: Record<string, unknown>): Promise<CloudWorkflowRunResult> => {
    const workflowId = requiredParam(params, 'workflow_id', 'workflowId', 'id');
    const input: CloudStartWorkflowRunInput = {
      workflowId,
      branch: stringParam(params, 'branch'),
      prompt: stringParam(params, 'prompt'),
    };
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'POST', ENDPOINTS.workflowRuns, {
        body: { workflow_id: input.workflowId, branch: input.branch, prompt: input.prompt },
      });
      const raw = payload !== undefined ? extractItem(payload, 'run') : null;
      if (raw) return { item: normalizeWorkflowRun(raw, workflowId, nowIso()), source: 'cloud' };
    }
    const workflow = loadWorkflow(workflowId);
    if (workflow.disabled) throw commandError('Enable this cloud automation before starting a run.', 'invalid_request');
    const timestamp = nowIso();
    const run: CloudWorkflowRun = {
      id: `crun_${randomUUID()}`,
      workflowId,
      status: 'queued',
      trigger: 'manual',
      startedAt: timestamp,
      finishedAt: null,
      sessionId: null,
      error: null,
      summary: input.prompt?.trim() ? input.prompt.trim().slice(0, 500) : undefined,
      updatedAt: timestamp,
    };
    saveLocal(db, COLLECTIONS.workflowRuns, run, timestamp);
    return { item: run, source: 'local' };
  };

  const listWorkflowRuns = async (params: Record<string, unknown>): Promise<CloudListResult<CloudWorkflowRun>> => {
    const workflowId = stringParam(params, 'workflow_id', 'workflowId');
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'GET', ENDPOINTS.workflowRuns, { query: { workflow_id: workflowId } });
      if (payload !== undefined) {
        const items = sortByStarted(
          extractItems(payload, 'runs')
            .filter(isRecord)
            .map((raw) => normalizeWorkflowRun(raw, workflowId ?? text(raw.workflow_id) ?? '', nowIso())),
        );
        return { items, source: 'cloud', total: items.length };
      }
    }
    const runs = sortByStarted(
      listRecords<CloudWorkflowRun>(db, COLLECTIONS.workflowRuns).filter((run) => !workflowId || run.workflowId === workflowId),
    );
    return { items: runs, source: 'local', total: runs.length };
  };

  const cancelWorkflowRun = async (params: Record<string, unknown>): Promise<CloudWorkflowRunResult> => {
    const id = requiredParam(params, 'id', 'run_id', 'runId');
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'POST', ENDPOINTS.workflowRuns, { body: { id, action: 'cancel' } });
      const raw = payload !== undefined ? extractItem(payload, 'run') : null;
      if (raw) return { item: normalizeWorkflowRun(raw, text(raw.workflow_id) ?? '', nowIso()), source: 'cloud' };
    }
    const run = getRecord<CloudWorkflowRun>(db, COLLECTIONS.workflowRuns, id);
    if (!run) throw commandError(`Not found: ${id}`, 'not_found');
    if (!isActiveRun(run)) return { item: run, source: 'local' };
    const timestamp = nowIso();
    const next: CloudWorkflowRun = { ...run, status: 'cancelled', finishedAt: timestamp, updatedAt: timestamp };
    saveLocal(db, COLLECTIONS.workflowRuns, next, timestamp);
    return { item: next, source: 'local' };
  };

  const deleteWorkflowRun = async (params: Record<string, unknown>) => {
    const id = requiredParam(params, 'id', 'run_id', 'runId');
    const session = currentSession();
    if (session) {
      await proxyRequest(deps, session, 'POST', ENDPOINTS.workflowRuns, { body: { id, action: 'delete' } });
    }
    if (!deleteRecord(db, COLLECTIONS.workflowRuns, id)) {
      if (!session) throw commandError(`Not found: ${id}`, 'not_found');
    }
    return { ok: true };
  };

  const startDream = async (params: Record<string, unknown>): Promise<CloudDreamRunResult> => {
    const scopeRaw = stringParam(params, 'scope');
    const kindRaw = stringParam(params, 'kind');
    const input: CloudStartDreamInput = {
      scope: scopeRaw === 'repository' ? 'repository' : 'personal',
      kind: kindRaw === 'repository_customization' || kindRaw === 'code_review_customization' ? kindRaw : 'memory_curation',
      label: stringParam(params, 'label'),
      repository: repositoryFrom(params.repository),
      prompt: stringParam(params, 'prompt'),
    };
    if (input.scope === 'repository' && !input.repository) {
      throw commandError('Choose a repository (owner/name) for a repository dreaming run.', 'invalid_request');
    }
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'POST', ENDPOINTS.dreams, {
        body: { scope: input.scope, kind: input.kind, label: input.label, repository: input.repository, prompt: input.prompt },
      });
      const raw = payload !== undefined ? extractItem(payload, 'dream') : null;
      if (raw) return { item: normalizeDreamRun(raw, nowIso()), source: 'cloud' };
    }
    const timestamp = nowIso();
    const kind = input.kind ?? 'memory_curation';
    const label =
      input.label ??
      (input.repository ? `${input.repository.owner}/${input.repository.name} ${kind.replace(/_/g, ' ')}` : kind.replace(/_/g, ' '));
    const dream: CloudDreamRun = {
      id: `dr_${randomUUID()}`,
      accountId: localActor(db).login,
      scope: input.scope ?? 'personal',
      kind,
      label,
      status: 'running',
      startedAt: timestamp,
      finishedAt: null,
      repository: input.repository ?? null,
      summary: input.prompt ?? null,
      outcome: 'unknown',
      pullRequestUrl: null,
      changes: [],
    };
    saveLocal(db, COLLECTIONS.dreams, dream, timestamp);
    return { item: dream, source: 'local' };
  };

  const cancelDream = async (params: Record<string, unknown>): Promise<CloudDreamRunResult> => {
    const id = requiredParam(params, 'id', 'run_id', 'runId');
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'POST', ENDPOINTS.dreams, { body: { id, action: 'cancel' } });
      const raw = payload !== undefined ? extractItem(payload, 'dream') : null;
      if (raw) return { item: normalizeDreamRun(raw, nowIso()), source: 'cloud' };
    }
    const dream = getRecord<CloudDreamRun>(db, COLLECTIONS.dreams, id);
    if (!dream) throw commandError(`Not found: ${id}`, 'not_found');
    if (dream.status !== 'running' && dream.status !== 'awaiting_result') return { item: dream, source: 'local' };
    const timestamp = nowIso();
    const next: CloudDreamRun = { ...dream, status: 'cancelled', finishedAt: timestamp };
    saveLocal(db, COLLECTIONS.dreams, next, timestamp);
    return { item: next, source: 'local' };
  };

  const createFactory = async (params: Record<string, unknown>): Promise<CloudFactoryResult> => {
    const name = requiredParam(params, 'name');
    const repository = repositoryFrom(params.repository ?? params.repo);
    if (!repository) throw commandError('Choose a repository (owner/name) for this factory.', 'invalid_request');
    const input: CloudCreateFactoryInput = { name, repository, description: stringParam(params, 'description') };
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'POST', ENDPOINTS.factories, {
        body: { name: input.name, repository: input.repository, description: input.description },
      });
      const raw = payload !== undefined ? extractItem(payload, 'factory') : null;
      const normalized = raw ? normalizeFactory(raw, nowIso()) : null;
      if (normalized) return { item: normalized, source: 'cloud' };
    }
    const timestamp = nowIso();
    const id = `sf_${randomUUID()}`;
    const factory: CloudFactory = {
      id,
      name,
      repository,
      description: input.description,
      enabled: true,
      createdAt: timestamp,
      updatedAt: timestamp,
      currentRevisionId: `rev_${id}`,
    };
    saveLocal(db, COLLECTIONS.factories, factory, timestamp);
    return { item: factory, source: 'local' };
  };

  const updateFactory = async (params: Record<string, unknown>): Promise<CloudFactoryResult> => {
    const id = requiredParam(params, 'id', 'factory_id', 'factoryId');
    const enabled = booleanParam(params, 'enabled');
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'POST', ENDPOINTS.factories, {
        body: { id, action: 'update', name: stringParam(params, 'name'), description: stringParam(params, 'description'), enabled },
      });
      const raw = payload !== undefined ? extractItem(payload, 'factory') : null;
      const normalized = raw ? normalizeFactory(raw, nowIso()) : null;
      if (normalized) return { item: normalized, source: 'cloud' };
    }
    const existing = loadFactory(id);
    const next: CloudFactory = {
      ...existing,
      name: stringParam(params, 'name') ?? existing.name,
      description: typeof params.description === 'string' ? text(params.description) : existing.description,
      enabled: enabled ?? existing.enabled,
      updatedAt: nowIso(),
    };
    saveLocal(db, COLLECTIONS.factories, next, next.updatedAt);
    return { item: next, source: 'local' };
  };

  const deleteFactory = async (params: Record<string, unknown>) => {
    const id = requiredParam(params, 'id', 'factory_id', 'factoryId');
    const session = currentSession();
    if (session) {
      await proxyRequest(deps, session, 'POST', ENDPOINTS.factories, { body: { id, action: 'delete' } });
    }
    if (!deleteRecord(db, COLLECTIONS.factories, id)) {
      if (!session) throw commandError(`Not found: ${id}`, 'not_found');
    }
    for (const run of listRecords<CloudWorkflowRun>(db, COLLECTIONS.factoryRuns)) {
      if (run.workflowId === id) deleteRecord(db, COLLECTIONS.factoryRuns, run.id);
    }
    return { ok: true };
  };

  const listFactoryRuns = async (params: Record<string, unknown>): Promise<CloudListResult<CloudWorkflowRun>> => {
    const factoryId = stringParam(params, 'factory_id', 'factoryId');
    const runs = sortByStarted(
      listRecords<CloudWorkflowRun>(db, COLLECTIONS.factoryRuns).filter((run) => !factoryId || run.workflowId === factoryId),
    );
    return { items: runs, source: 'local', total: runs.length };
  };

  const runFactory = async (params: Record<string, unknown>): Promise<CloudWorkflowRunResult> => {
    const factoryId = requiredParam(params, 'factory_id', 'factoryId', 'workflow_id', 'id');
    const factory = loadFactory(factoryId);
    if (!factory.enabled) throw commandError('Enable this factory before starting a run.', 'invalid_request');
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'POST', ENDPOINTS.workflowRuns, {
        body: { workflow_id: factory.id, factory_id: factory.id, prompt: stringParam(params, 'prompt') },
      });
      const raw = payload !== undefined ? extractItem(payload, 'run') : null;
      if (raw) return { item: normalizeWorkflowRun(raw, factory.id, nowIso()), source: 'cloud' };
    }
    const timestamp = nowIso();
    const run: CloudWorkflowRun = {
      id: `frun_${randomUUID()}`,
      workflowId: factory.id,
      status: 'queued',
      trigger: 'manual',
      startedAt: timestamp,
      finishedAt: null,
      sessionId: null,
      error: null,
      updatedAt: timestamp,
    };
    saveLocal(db, COLLECTIONS.factoryRuns, run, timestamp);
    return { item: run, source: 'local' };
  };

  const stopFactory = async (params: Record<string, unknown>): Promise<{ stopped: CloudWorkflowRun[]; source: 'local' }> => {
    const factoryId = requiredParam(params, 'factory_id', 'factoryId', 'workflow_id', 'id');
    const runId = stringParam(params, 'run_id', 'runId');
    loadFactory(factoryId);
    const timestamp = nowIso();
    const stopped: CloudWorkflowRun[] = [];
    for (const run of listRecords<CloudWorkflowRun>(db, COLLECTIONS.factoryRuns)) {
      if (run.workflowId !== factoryId) continue;
      if (runId && run.id !== runId) continue;
      if (!isActiveRun(run)) continue;
      const next: CloudWorkflowRun = { ...run, status: 'cancelled', finishedAt: timestamp, updatedAt: timestamp };
      saveLocal(db, COLLECTIONS.factoryRuns, next, timestamp);
      stopped.push(next);
    }
    if (runId && stopped.length === 0) {
      const existing = getRecord<CloudWorkflowRun>(db, COLLECTIONS.factoryRuns, runId);
      if (!existing || existing.workflowId !== factoryId) throw commandError(`Not found: ${runId}`, 'not_found');
    }
    return { stopped, source: 'local' };
  };

  const createTakeoffProject = async (params: Record<string, unknown>): Promise<CloudItemResult<CloudTakeoffProject>> => {
    const name = requiredParam(params, 'name');
    const repository = repositoryFrom(params.repository ?? params.repo);
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'POST', ENDPOINTS.takeoffProjects, {
        body: { name, description: stringParam(params, 'description'), repository, branch: stringParam(params, 'branch') },
      });
      const raw = payload !== undefined ? extractItem(payload, 'project') : null;
      const normalized = raw ? normalizeTakeoffProject(raw, db, nowIso()) : null;
      if (normalized) return { item: normalized, source: 'cloud' };
    }
    const timestamp = nowIso();
    const id = `takeoff_${randomUUID()}`;
    const project: CloudTakeoffProject = {
      id,
      name,
      description: stringParam(params, 'description'),
      repository,
      branch: stringParam(params, 'branch'),
      state: 'active',
      automations: [],
      settings: {
        projectId: id,
        autonomy: 'supervised',
        codeShipping: 'propose',
        repositoryAutonomy: {},
        environments: [],
        connectors: [],
      },
      createdBy: localActor(db),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    saveLocal(db, COLLECTIONS.takeoffProjects, project, timestamp);
    return { item: project, source: 'local' };
  };

  const updateTakeoffProject = async (params: Record<string, unknown>): Promise<CloudItemResult<CloudTakeoffProject>> => {
    const id = requiredParam(params, 'id', 'project_id', 'projectId');
    const session = currentSession();
    if (session) {
      const payload = await proxyRequest(deps, session, 'POST', ENDPOINTS.takeoffProjects, {
        body: {
          id,
          action: 'update',
          name: stringParam(params, 'name'),
          description: stringParam(params, 'description'),
          state: stringParam(params, 'state'),
          settings: params.settings,
        },
      });
      const raw = payload !== undefined ? extractItem(payload, 'project') : null;
      const normalized = raw ? normalizeTakeoffProject(raw, db, nowIso()) : null;
      if (normalized) return { item: normalized, source: 'cloud' };
    }
    const existing = loadTakeoff(id);
    const state = stringParam(params, 'state');
    const settingsPatch = isRecord(params.settings) ? params.settings : {};
    const baseSettings: TakeoffProjectSettings =
      existing.settings ?? normalizeTakeoffSettings(undefined, existing.id, 'supervised');
    const mergedSettings = normalizeTakeoffSettings(
      { ...baseSettings, ...settingsPatch },
      existing.id,
      baseSettings.autonomy,
    );
    const next: CloudTakeoffProject = {
      ...existing,
      name: stringParam(params, 'name') ?? existing.name,
      description: typeof params.description === 'string' ? text(params.description) : existing.description,
      state: TAKEOFF_STATES.includes(state as (typeof TAKEOFF_STATES)[number]) ? (state as CloudTakeoffProject['state']) : existing.state,
      settings: mergedSettings,
      updatedAt: nowIso(),
    };
    saveLocal(db, COLLECTIONS.takeoffProjects, next, next.updatedAt);
    return { item: next, source: 'local' };
  };

  const updateTakeoffAutomation = async (params: Record<string, unknown>): Promise<CloudItemResult<CloudTakeoffProject>> => {
    const projectId = requiredParam(params, 'project_id', 'projectId');
    const automationId = requiredParam(params, 'automation_id', 'automationId', 'id');
    const enabled = booleanParam(params, 'enabled');
    const project = loadTakeoff(projectId);
    const automations = project.automations ?? [];
    if (!automations.some((automation) => automation.id === automationId)) {
      throw commandError(`Not found: ${automationId}`, 'not_found');
    }
    const nextAutomations = automations.map((automation) =>
      automation.id === automationId
        ? {
            ...automation,
            enabled: enabled ?? automation.enabled,
            status: enabled === undefined ? automation.status : enabled ? ('active' as const) : ('paused' as const),
          }
        : automation,
    );
    const timestamp = nowIso();
    const next: CloudTakeoffProject = { ...project, automations: nextAutomations, updatedAt: timestamp };
    saveLocal(db, COLLECTIONS.takeoffProjects, next, timestamp);
    return { item: next, source: 'local' };
  };

  const runTakeoffAutomation = async (params: Record<string, unknown>): Promise<CloudWorkflowRunResult> => {
    const projectId = requiredParam(params, 'project_id', 'projectId');
    const automationId = requiredParam(params, 'automation_id', 'automationId', 'workflow_id', 'id');
    const project = loadTakeoff(projectId);
    const automation = (project.automations ?? []).find((item) => item.id === automationId);
    if (!automation) throw commandError(`Not found: ${automationId}`, 'not_found');
    if (!automation.enabled) throw commandError('Enable this automation before starting a run.', 'invalid_request');
    const timestamp = nowIso();
    const run: CloudWorkflowRun = {
      id: `torun_${randomUUID()}`,
      workflowId: `${project.id}:${automation.id}`,
      status: 'queued',
      trigger: 'manual',
      startedAt: timestamp,
      finishedAt: null,
      sessionId: null,
      error: null,
      updatedAt: timestamp,
    };
    saveLocal(db, COLLECTIONS.takeoffRuns, run, timestamp);
    const next: CloudTakeoffProject = {
      ...project,
      automations: (project.automations ?? []).map((item) =>
        item.id === automationId ? { ...item, lastRunAt: timestamp, status: 'active' as const } : item,
      ),
      updatedAt: timestamp,
    };
    saveLocal(db, COLLECTIONS.takeoffProjects, next, timestamp);
    return { item: run, source: 'local' };
  };

  const listTakeoffRuns = async (params: Record<string, unknown>): Promise<CloudListResult<CloudWorkflowRun>> => {
    const projectId = stringParam(params, 'project_id', 'projectId');
    const runs = sortByStarted(
      listRecords<CloudWorkflowRun>(db, COLLECTIONS.takeoffRuns).filter((run) => !projectId || run.workflowId.startsWith(`${projectId}:`)),
    );
    return { items: runs, source: 'local', total: runs.length };
  };

  registerIfAbsent(CLOUD_COMMANDS.listProjects, (params) =>
    cloudList<CloudProject>(
      params,
      COLLECTIONS.projects,
      ENDPOINTS.projects,
      'projects',
      (raw) => normalizeProject(raw, db, nowIso()),
      ['name', 'description', 'goal'],
    ),
  );
  registerIfAbsent(CLOUD_COMMANDS.createProject, createProject);
  registerIfAbsent(CLOUD_COMMANDS.getProject, (params) =>
    cloudGet<CloudProject>(
      requiredParam(params, 'id', 'project_id', 'projectId'),
      COLLECTIONS.projects,
      ENDPOINTS.projects,
      'project',
      (raw) => normalizeProject(raw, db, nowIso()),
    ),
  );
  registerIfAbsent(CLOUD_COMMANDS.listWorkflows, async (params) => {
    const result = await cloudList<CloudWorkflow>(
      params,
      COLLECTIONS.workflows,
      ENDPOINTS.workflows,
      'workflows',
      (raw) => normalizeWorkflow(raw, db, nowIso()),
      ['name', 'description', 'prompt'],
    );
    if (result.source === 'cloud') return result;
    const runs = sortByStarted(listRecords<CloudWorkflowRun>(db, COLLECTIONS.workflowRuns));
    return { ...result, runs };
  });
  registerIfAbsent(CLOUD_COMMANDS.getWorkflow, (params) =>
    cloudGet<CloudWorkflow>(
      requiredParam(params, 'id', 'workflow_id', 'workflowId'),
      COLLECTIONS.workflows,
      ENDPOINTS.workflows,
      'workflow',
      (raw) => normalizeWorkflow(raw, db, nowIso()),
    ),
  );
  registerIfAbsent(CLOUD_COMMANDS.startWorkflowRun, startWorkflowRun);
  registerIfAbsent(CLOUD_COMMANDS.listTakeoffProjects, (params) =>
    cloudList<CloudTakeoffProject>(
      params,
      COLLECTIONS.takeoffProjects,
      ENDPOINTS.takeoffProjects,
      'projects',
      (raw) => normalizeTakeoffProject(raw, db, nowIso()),
      ['name', 'description'],
    ),
  );
  registerIfAbsent(CLOUD_COMMANDS.getTakeoffProject, (params) =>
    cloudGet<CloudTakeoffProject>(
      requiredParam(params, 'id', 'project_id', 'projectId'),
      COLLECTIONS.takeoffProjects,
      ENDPOINTS.takeoffProjects,
      'project',
      (raw) => normalizeTakeoffProject(raw, db, nowIso()),
    ),
  );
  registerIfAbsent(CLOUD_COMMANDS.listDreams, (params) =>
    cloudList<CloudDreamRun>(
      params,
      COLLECTIONS.dreams,
      ENDPOINTS.dreams,
      'dreams',
      (raw) => normalizeDreamRun(raw, nowIso()),
      ['label', 'summary'],
    ),
  );
  registerIfAbsent(CLOUD_COMMANDS.startDream, startDream);
  registerIfAbsent(CLOUD_COMMANDS.listFactories, (params) =>
    cloudList<CloudFactory>(
      params,
      COLLECTIONS.factories,
      ENDPOINTS.factories,
      'factories',
      (raw) => normalizeFactory(raw, nowIso()),
      ['name', 'description'],
    ),
  );
  registerIfAbsent(CLOUD_COMMANDS.createFactory, createFactory);
  registerIfAbsent(CLOUD_COMMANDS.getFactory, (params) =>
    cloudGet<CloudFactory>(
      requiredParam(params, 'id', 'factory_id', 'factoryId'),
      COLLECTIONS.factories,
      ENDPOINTS.factories,
      'factory',
      (raw) => normalizeFactory(raw, nowIso()),
    ),
  );

  registerIfAbsent('cloud_update_project', updateProject);
  registerIfAbsent('cloud_delete_project', deleteProject);
  registerIfAbsent('cloud_create_workflow', createWorkflow);
  registerIfAbsent('cloud_update_workflow', updateWorkflow);
  registerIfAbsent('cloud_delete_workflow', deleteWorkflow);
  registerIfAbsent('cloud_list_workflow_runs', listWorkflowRuns);
  registerIfAbsent('cloud_cancel_workflow_run', cancelWorkflowRun);
  registerIfAbsent('cloud_delete_workflow_run', deleteWorkflowRun);
  registerIfAbsent('cloud_cancel_dream', cancelDream);
  registerIfAbsent('cloud_update_factory', updateFactory);
  registerIfAbsent('cloud_delete_factory', deleteFactory);
  registerIfAbsent('cloud_list_factory_runs', listFactoryRuns);
  registerIfAbsent('cloud_run_factory', runFactory);
  registerIfAbsent('cloud_stop_factory', stopFactory);
  registerIfAbsent('cloud_create_takeoff_project', createTakeoffProject);
  registerIfAbsent('cloud_update_takeoff_project', updateTakeoffProject);
  registerIfAbsent('cloud_update_takeoff_automation', updateTakeoffAutomation);
  registerIfAbsent('cloud_run_takeoff_automation', runTakeoffAutomation);
  registerIfAbsent('cloud_list_takeoff_runs', listTakeoffRuns);
}
