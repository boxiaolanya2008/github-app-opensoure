import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  CLOUD_NOT_CONNECTED_CODE,
  CLOUD_NOT_CONNECTED_MESSAGE,
  WORKFLOW_EVENTS,
  WORKFLOW_RPC,
  effectiveWorkflowSteps,
  type ProjectTemplate,
  type Workflow,
  type WorkflowGroup,
  type WorkflowRepositoryRef,
  type WorkflowRun,
  type WorkflowRunStep,
  type WorkflowStep,
  type WorkflowStepKind,
  type WorkflowTrigger,
} from '../../../shared/src/domain/workflows';
import { NO_MODEL_PROVIDER_MESSAGE, type ModelProviderRecord } from '../../../shared/src/domain/llm';
import type { CommandRegistry } from '../registry';
import { deleteKv, deleteRecord as removeRecord, getRecord as readRecord, listRecords as readCollection, readKv, upsertRecord } from '../db';
import { listModelProviders, resolveActiveModelTarget, resolveProviderForModel, streamChat } from '../llm/index';

interface CommandDeps {
  db: DatabaseSync;
  broadcast: (payload: unknown) => void;
}

const LEGACY_SEED_FLAG_KEY = 'workflows_domain_seed';
const LEGACY_SEED_IDS: Array<[string, string[]]> = [
  ['workflows', ['wf_issue_triage', 'wf_changelog_draft', 'wf_repo_audit', 'wf_telemetry_review']],
  ['workflow_runs', ['run_issue_triage_1', 'run_issue_triage_2', 'run_repo_audit_1', 'run_changelog_1']],
  ['cloud_workflows', ['cwf_nightly_triage', 'cwf_pr_review']],
  ['cloud_workflow_runs', ['crun_nightly_1', 'crun_nightly_2', 'crun_pr_1']],
  ['workflow_groups', ['grp_quality']],
  ['cloud_projects', ['cp_checkout', 'cp_docs']],
  ['software_factories', ['sf_quality']],
  ['factory_proposals', ['prop_1', 'prop_2']],
  ['dream_runs', ['dr_personal_1', 'dr_personal_running', 'dr_repo_1']],
];
const DEFAULT_COMMAND_TIMEOUT_MS = 60_000;
const MIN_COMMAND_TIMEOUT_MS = 1_000;
const MAX_COMMAND_TIMEOUT_MS = 300_000;
const MAX_STEP_OUTPUT_CHARS = 20_000;
const MAX_SUMMARY_CHARS = 2_000;

class WorkflowCommandError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'WorkflowCommandError';
    this.code = code;
  }
}

function cloudNotConnected(): WorkflowCommandError {
  return new WorkflowCommandError(CLOUD_NOT_CONNECTED_MESSAGE, CLOUD_NOT_CONNECTED_CODE);
}

function nowIso(): string {
  return new Date().toISOString();
}

function listRecords<T>(db: DatabaseSync, collection: string): T[] {
  return readCollection<T>(db, collection);
}

function getRecord<T>(db: DatabaseSync, collection: string, id: string): T | undefined {
  return readRecord<T>(db, collection, id);
}

function putRecord<T extends { id: string; updatedAt?: string }>(db: DatabaseSync, collection: string, record: T): T {
  const saved = { ...record, updatedAt: record.updatedAt ?? nowIso() };
  upsertRecord(db, collection, saved.id, saved);
  return saved;
}

function deleteRecord(db: DatabaseSync, collection: string, id: string): boolean {
  return removeRecord(db, collection, id);
}

function stringParam(params: Record<string, unknown>, key: string): string | undefined {
  const value = params[key];
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function requiredId(params: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = stringParam(params, key);
    if (value) return value;
  }
  throw new WorkflowCommandError(`Missing required parameter: ${keys[0]}`, 'invalid_request');
}

function repoFromParam(value: unknown): WorkflowRepositoryRef | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const owner = typeof record.owner === 'string' ? record.owner.trim() : '';
  const name = typeof record.name === 'string' ? record.name.trim() : typeof record.repo === 'string' ? record.repo.trim() : '';
  if (!owner || !name) return null;
  return { owner, name };
}

function currentActor(db: DatabaseSync): { login: string; name?: string } {
  const accounts = listRecords<{ login?: string; name?: string; isDefault?: boolean }>(db, 'accounts');
  const account = accounts.find((item) => item.isDefault && typeof item.login === 'string') ?? accounts.find((item) => typeof item.login === 'string');
  if (account && typeof account.login === 'string') return { login: account.login, name: account.name };
  return { login: 'local' };
}

function purgeLegacyDemoData(db: DatabaseSync): void {
  if (!readKv<boolean>(db, LEGACY_SEED_FLAG_KEY, false)) return;
  for (const [collection, ids] of LEGACY_SEED_IDS) {
    for (const id of ids) deleteRecord(db, collection, id);
  }
  deleteKv(db, LEGACY_SEED_FLAG_KEY);
}

function recoverInterruptedRuns(db: DatabaseSync, emit: (event: string, payload: Record<string, unknown>) => void): void {
  for (const run of listRecords<WorkflowRun>(db, 'workflow_runs')) {
    if (run.status !== 'running' && run.status !== 'queued' && run.status !== 'pending') continue;
    const finishedAt = nowIso();
    const steps = (run.steps ?? []).map((step) =>
      step.status === 'running' || step.status === 'pending'
        ? { ...step, status: step.status === 'running' ? ('failed' as const) : ('skipped' as const), finishedAt: step.status === 'running' ? finishedAt : step.finishedAt, error: step.status === 'running' ? 'Interrupted when the backend restarted.' : step.error }
        : step,
    );
    const next: WorkflowRun = {
      ...run,
      status: 'failed',
      finishedAt,
      error: 'Run interrupted when the backend restarted.',
      steps,
      updatedAt: finishedAt,
    };
    putRecord(db, 'workflow_runs', next);
    emit(WORKFLOW_EVENTS.workflowRunUpdated, { workflowId: run.workflowId, runId: run.id, run: next });
  }
}

function buildTriggersFromParams(params: Record<string, unknown>): WorkflowTrigger[] {
  const raw = params.triggers;
  if (Array.isArray(raw)) {
    const triggers: WorkflowTrigger[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const kind = record.kind;
      if (kind !== 'manual' && kind !== 'scheduled' && kind !== 'repository_events') continue;
      triggers.push({
        kind,
        label: typeof record.label === 'string' ? record.label : undefined,
        cron: typeof record.cron === 'string' ? record.cron : undefined,
        events: Array.isArray(record.events) ? record.events.filter((e): e is string => typeof e === 'string') : undefined,
        filters: record.filters && typeof record.filters === 'object' ? (record.filters as Record<string, string>) : undefined,
      });
    }
    if (triggers.length > 0) return triggers;
  }
  const interval = typeof params.interval === 'string' ? params.interval : undefined;
  if (interval && interval !== 'manual') {
    if (interval === 'cron' && typeof params.cron === 'string' && params.cron.trim().length > 0) {
      return [{ kind: 'scheduled', cron: params.cron.trim(), label: 'CRON' }];
    }
    const minute = Number(params.schedule_minute ?? 0);
    const hour = Number(params.schedule_hour ?? 9);
    if (interval === 'hourly') return [{ kind: 'scheduled', cron: `${minute} * * * *`, label: 'Hourly' }];
    if (interval === 'daily') return [{ kind: 'scheduled', cron: `${minute} ${hour} * * *`, label: 'Daily' }];
    if (interval === 'weekly') {
      const day = Number(params.schedule_day ?? 1);
      return [{ kind: 'scheduled', cron: `${minute} ${hour} * * ${day}`, label: 'Weekly' }];
    }
    if (interval === 'monthly') return [{ kind: 'scheduled', cron: `${minute} ${hour} 1 * *`, label: 'Monthly' }];
  }
  return [{ kind: 'manual' }];
}

function parseSteps(raw: unknown): WorkflowStep[] {
  if (!Array.isArray(raw)) throw new WorkflowCommandError('Steps must be a list.', 'invalid_request');
  const steps: WorkflowStep[] = [];
  raw.forEach((item, index) => {
    if (!item || typeof item !== 'object') throw new WorkflowCommandError(`Step ${index + 1} is invalid.`, 'invalid_request');
    const record = item as Record<string, unknown>;
    const kind = record.kind;
    if (kind !== 'prompt' && kind !== 'run_command') {
      throw new WorkflowCommandError(`Step ${index + 1}: kind must be "prompt" or "run_command".`, 'invalid_request');
    }
    const step: WorkflowStep = { kind: kind as WorkflowStepKind };
    if (typeof record.id === 'string' && record.id.trim()) step.id = record.id.trim();
    if (typeof record.title === 'string' && record.title.trim()) step.title = record.title.trim();
    if (kind === 'prompt') {
      const prompt = typeof record.prompt === 'string' ? record.prompt : '';
      if (!prompt.trim()) throw new WorkflowCommandError(`Step ${index + 1}: enter a prompt for this prompt step.`, 'invalid_request');
      step.prompt = prompt;
    } else {
      const command = typeof record.command === 'string' ? record.command : '';
      if (!command.trim()) throw new WorkflowCommandError(`Step ${index + 1}: enter a command for this command step.`, 'invalid_request');
      step.command = command;
      if (typeof record.cwd === 'string' && record.cwd.trim()) step.cwd = record.cwd.trim();
      if (typeof record.timeoutMs === 'number' && Number.isFinite(record.timeoutMs)) step.timeoutMs = record.timeoutMs;
    }
    steps.push(step);
  });
  if (steps.length > 20) throw new WorkflowCommandError('An automation can have at most 20 steps.', 'invalid_request');
  return steps;
}

function workflowToolList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function delay(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n… (truncated ${text.length - max} chars)`;
}

interface ActiveRun {
  cancelled: boolean;
  abort: AbortController;
  promise: Promise<void>;
}

export function registerCommands(registry: CommandRegistry, deps: CommandDeps): void {
  const { db } = deps;
  purgeLegacyDemoData(db);

  const emit = (event: string, payload: Record<string, unknown>) => {
    deps.broadcast({ type: event, ...payload });
  };

  recoverInterruptedRuns(db, emit);

  const activeRuns = new Map<string, ActiveRun>();

  const persistRun = (run: WorkflowRun): WorkflowRun => {
    const saved = putRecord(db, 'workflow_runs', { ...run, updatedAt: nowIso() });
    return saved;
  };

  const emitRunUpdated = (run: WorkflowRun) => {
    emit(WORKFLOW_EVENTS.workflowRunUpdated, { workflowId: run.workflowId, runId: run.id, run });
  };

  const loadWorkflow = (id: string): Workflow => {
    const workflow = getRecord<Workflow>(db, 'workflows', id);
    if (!workflow) throw new WorkflowCommandError("That automation wasn't found. Choose another automation from the list.", 'workflow_not_found');
    return workflow;
  };

  const resolveWorkspaceDir = (workspaceId: string): { path: string; name?: string } => {
    const workspace = getRecord<{ id: string; path?: string; name?: string; archivedAt?: string | null }>(db, 'workspaces', workspaceId);
    if (!workspace || !workspace.path) throw new Error('The workspace for this automation was not found. Choose another workspace.');
    if (!existsSync(workspace.path) || !statSync(workspace.path).isDirectory()) {
      throw new Error(`Workspace folder does not exist: ${workspace.path}`);
    }
    return { path: workspace.path, name: workspace.name };
  };

  const resolvePromptTarget = (workflow: Workflow) => {
    const requested = typeof workflow.model === 'string' ? workflow.model.trim() : '';
    if (requested && requested !== 'auto') {
      const target = resolveProviderForModel(db, requested);
      if (target) return target;
      const hasProvider = listModelProviders(db).some((provider: ModelProviderRecord) => provider.enabled);
      throw new Error(
        hasProvider
          ? `Model "${requested}" isn't available. Pick a configured model in Settings → Model providers.`
          : NO_MODEL_PROVIDER_MESSAGE,
      );
    }
    const target = resolveActiveModelTarget(db);
    if (!target) throw new Error(NO_MODEL_PROVIDER_MESSAGE);
    return target;
  };

  const runPromptStep = async (workflow: Workflow, step: WorkflowRunStep, signal: AbortSignal, sessionKey: string): Promise<string> => {
    const prompt = (step.prompt ?? workflow.prompt ?? '').trim();
    if (!prompt) throw new Error('This prompt step is empty.');
    const target = resolvePromptTarget(workflow);
    step.logs.push({ timestamp: nowIso(), level: 'info', message: `Calling ${target.provider.name} (${target.model}).` });
    const result = await streamChat({
      provider: target.provider,
      model: target.model,
      messages: [{ role: 'user', content: prompt }],
      sessionId: sessionKey,
      signal,
    });
    return result.text.trim();
  };

  const runCommandStep = async (workflow: Workflow, step: WorkflowRunStep, signal: AbortSignal): Promise<{ exitCode: number | null; output: string }> => {
    const command = (step.command ?? '').trim();
    if (!command) throw new Error('This command step is empty.');
    if (!workflow.workspaceId) throw new Error('This automation has no workspace. Choose a workspace to run commands.');
    const workspace = resolveWorkspaceDir(workflow.workspaceId);
    let cwd = workspace.path;
    if (step.cwd) {
      const candidate = isAbsolute(step.cwd) ? resolve(step.cwd) : resolve(workspace.path, step.cwd);
      const rel = relative(workspace.path, candidate);
      if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(`Working directory must stay inside the workspace: ${step.cwd}`);
      if (!existsSync(candidate) || !statSync(candidate).isDirectory()) throw new Error(`Working directory not found: ${step.cwd}`);
      cwd = candidate;
    }
    const timeoutMs = Math.min(MAX_COMMAND_TIMEOUT_MS, Math.max(MIN_COMMAND_TIMEOUT_MS, step.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS));
    step.logs.push({ timestamp: nowIso(), level: 'info', message: `$ ${command} (cwd: ${cwd})` });

    return await new Promise<{ exitCode: number | null; output: string }>((resolveDone, reject) => {
      const child = spawn(command, { cwd, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
      let output = '';
      let timedOut = false;
      let settled = false;
      const append = (chunk: string) => {
        if (output.length < MAX_STEP_OUTPUT_CHARS * 2) output += chunk;
      };
      const kill = () => {
        try {
          if (process.platform === 'win32' && child.pid) {
            spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
          } else {
            child.kill('SIGTERM');
          }
        } catch {
          // The process may have exited between the check and the signal.
        }
      };
      const timer = setTimeout(() => {
        timedOut = true;
        kill();
      }, timeoutMs);
      const onAbort = () => kill();
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
      const cleanup = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
      };
      child.stdout?.on('data', (chunk: Buffer) => append(chunk.toString('utf8')));
      child.stderr?.on('data', (chunk: Buffer) => append(chunk.toString('utf8')));
      child.once('error', (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(`Could not start command: ${err.message}`));
      });
      child.once('close', (code) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (timedOut) {
          reject(new Error(`Command timed out after ${Math.round(timeoutMs / 1000)}s.`));
          return;
        }
        if (signal.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        resolveDone({ exitCode: code, output: truncate(output, MAX_STEP_OUTPUT_CHARS) });
      });
    });
  };

  const executeRun = async (runId: string, workflow: Workflow): Promise<void> => {
    const entry = activeRuns.get(runId);
    const run = getRecord<WorkflowRun>(db, 'workflow_runs', runId);
    if (!entry || !run) return;
    const steps = run.steps ?? [];
    let stepError: string | null = null;
    for (const step of steps) {
      if (entry.cancelled) {
        if (step.status === 'pending') step.status = 'cancelled';
        continue;
      }
      step.status = 'running';
      step.startedAt = nowIso();
      step.logs.push({ timestamp: step.startedAt, level: 'info', message: 'Step started.' });
      persistRun(run);
      emitRunUpdated(run);
      try {
        if (step.kind === 'prompt') {
          const text = await runPromptStep(workflow, step, entry.abort.signal, run.id);
          if (entry.cancelled) {
            step.status = 'cancelled';
          } else {
            step.output = truncate(text, MAX_STEP_OUTPUT_CHARS);
            step.status = 'succeeded';
            step.logs.push({ timestamp: nowIso(), level: 'info', message: `Prompt completed (${text.length} chars).` });
          }
        } else {
          const result = await runCommandStep(workflow, step, entry.abort.signal);
          if (entry.cancelled) {
            step.status = 'cancelled';
          } else {
            step.output = result.output;
            step.exitCode = result.exitCode;
            if (result.exitCode === 0) {
              step.status = 'succeeded';
              step.logs.push({ timestamp: nowIso(), level: 'info', message: 'Command exited with code 0.' });
            } else {
              step.status = 'failed';
              step.error = `Command exited with code ${result.exitCode ?? 'unknown'}.`;
              step.logs.push({ timestamp: nowIso(), level: 'error', message: step.error });
            }
          }
        }
      } catch (err) {
        if (entry.cancelled || (err instanceof Error && err.name === 'AbortError')) {
          step.status = 'cancelled';
          step.logs.push({ timestamp: nowIso(), level: 'info', message: 'Step cancelled.' });
        } else {
          const message = err instanceof Error ? err.message : String(err);
          step.status = 'failed';
          step.error = message;
          step.logs.push({ timestamp: nowIso(), level: 'error', message });
        }
      }
      step.finishedAt = nowIso();
      if (step.status === 'failed' && !stepError) stepError = step.error ?? 'Step failed.';
      persistRun(run);
      emitRunUpdated(run);
      if (step.status === 'failed' || step.status === 'cancelled') {
        for (const rest of steps) {
          if (rest.status === 'pending') {
            rest.status = step.status === 'cancelled' ? 'cancelled' : 'skipped';
            rest.logs.push({ timestamp: nowIso(), level: 'info', message: step.status === 'cancelled' ? 'Cancelled.' : 'Skipped after a failed step.' });
          }
        }
        break;
      }
    }
    run.finishedAt = nowIso();
    if (entry.cancelled) {
      run.status = 'cancelled';
    } else if (stepError) {
      run.status = 'failed';
      run.error = stepError;
    } else {
      run.status = 'succeeded';
      const lastOutput = [...steps].reverse().find((step) => step.kind === 'prompt' && step.output?.trim())?.output?.trim();
      run.summary = lastOutput ? truncate(lastOutput, MAX_SUMMARY_CHARS) : `Completed ${steps.length} step${steps.length === 1 ? '' : 's'}.`;
    }
    persistRun(run);
    emitRunUpdated(run);
    emit(WORKFLOW_EVENTS.workflowRunCompleted, { workflowId: run.workflowId, run });
  };

  const startRun = (workflow: Workflow, trigger: WorkflowRun['trigger']): WorkflowRun => {
    const steps = effectiveWorkflowSteps(workflow);
    if (steps.length === 0) throw new WorkflowCommandError('This automation has no steps to run.', 'invalid_request');
    const startedAt = nowIso();
    const run: WorkflowRun = {
      id: `run_${randomUUID()}`,
      workflowId: workflow.id,
      workflowName: workflow.name,
      status: 'running',
      trigger,
      startedAt,
      finishedAt: null,
      sessionId: null,
      workspaceId: workflow.workspaceId ?? null,
      repository: workflow.repository,
      steps: steps.map((step) => ({
        id: `step_${randomUUID()}`,
        kind: step.kind,
        title: step.title,
        prompt: step.kind === 'prompt' ? step.prompt ?? workflow.prompt : step.prompt,
        command: step.kind === 'run_command' ? step.command : undefined,
        cwd: step.cwd,
        timeoutMs: step.timeoutMs,
        status: 'pending',
        startedAt: null,
        finishedAt: null,
        output: '',
        error: null,
        exitCode: null,
        logs: [],
      })),
      updatedAt: startedAt,
    };
    putRecord(db, 'workflow_runs', run);
    putRecord(db, 'workflows', { ...workflow, lastRunAt: startedAt, updatedAt: workflow.updatedAt });
    emit(WORKFLOW_EVENTS.workflowRunStarted, { workflowId: workflow.id, run });
    const entry: ActiveRun = { cancelled: false, abort: new AbortController(), promise: Promise.resolve() };
    activeRuns.set(run.id, entry);
    entry.promise = executeRun(run.id, workflow)
      .catch((err) => {
        const current = getRecord<WorkflowRun>(db, 'workflow_runs', run.id);
        if (!current) return;
        const message = err instanceof Error ? err.message : String(err);
        const failed: WorkflowRun = { ...current, status: 'failed', error: message, finishedAt: nowIso(), updatedAt: nowIso() };
        persistRun(failed);
        emitRunUpdated(failed);
        emit(WORKFLOW_EVENTS.workflowRunCompleted, { workflowId: failed.workflowId, run: failed });
      })
      .finally(() => {
        activeRuns.delete(run.id);
      });
    return run;
  };

  const cancelActiveRun = async (runId: string): Promise<WorkflowRun | null> => {
    const run = getRecord<WorkflowRun>(db, 'workflow_runs', runId);
    if (!run) return null;
    if (run.status !== 'running' && run.status !== 'queued' && run.status !== 'pending') return run;
    const entry = activeRuns.get(runId);
    if (entry) {
      entry.cancelled = true;
      entry.abort.abort();
      await Promise.race([entry.promise, delay(2_000)]);
    }
    const latest = getRecord<WorkflowRun>(db, 'workflow_runs', runId) ?? run;
    if (latest.status === 'running' || latest.status === 'queued' || latest.status === 'pending') {
      const finishedAt = nowIso();
      const next: WorkflowRun = {
        ...latest,
        status: 'cancelled',
        finishedAt,
        steps: (latest.steps ?? []).map((step) =>
          step.status === 'running' || step.status === 'pending' ? { ...step, status: 'cancelled', finishedAt } : step,
        ),
        updatedAt: finishedAt,
      };
      persistRun(next);
      emitRunUpdated(next);
      emit(WORKFLOW_EVENTS.workflowRunCompleted, { workflowId: next.workflowId, run: next });
      return next;
    }
    return latest;
  };

  registry.register(WORKFLOW_RPC.listWorkflows, () => {
    const workflows = listRecords<Workflow>(db, 'workflows');
    return { workflows, hasLoaded: true };
  });

  registry.register(WORKFLOW_RPC.createWorkflow, (params, ctx) => {
    if (params.run_in_cloud === true) throw cloudNotConnected();
    const now = nowIso();
    const name = stringParam(params, 'name')?.trim();
    if (!name) throw new WorkflowCommandError('Enter a name for this automation.', 'invalid_request');
    const steps = params.steps !== undefined ? parseSteps(params.steps) : undefined;
    const firstPrompt = steps?.find((step) => step.kind === 'prompt')?.prompt;
    const prompt = stringParam(params, 'prompt') ?? firstPrompt ?? '';
    if ((!steps || steps.length === 0) && !prompt.trim()) {
      throw new WorkflowCommandError('Describe what this automation should do.', 'invalid_request');
    }
    const repository = repoFromParam(params.repository);
    const triggers = buildTriggersFromParams(params);
    const workflow: Workflow = {
      id: `wf_${randomUUID()}`,
      name,
      description: stringParam(params, 'description'),
      prompt,
      steps,
      workspaceId: stringParam(params, 'workspace_id') ?? stringParam(params, 'workspaceId') ?? null,
      repository,
      disabled: params.disabled === true,
      triggers,
      tools: workflowToolList(params.tools),
      model: stringParam(params, 'model'),
      reasoningEffort: stringParam(params, 'reasoning_effort'),
      runLimit: typeof params.run_limit === 'number' ? params.run_limit : undefined,
      usageLimits: params.usage_limits && typeof params.usage_limits === 'object' ? (params.usage_limits as Workflow['usageLimits']) : undefined,
      requireActorWritePermission: params.require_actor_write_permission === true,
      createdBy: currentActor(db),
      createdAt: now,
      updatedAt: now,
      currentRevisionId: `rev_${randomUUID()}`,
      source: 'local',
      groupIds: [],
      lastRunAt: null,
    };
    putRecord(db, 'workflows', workflow);
    emit(WORKFLOW_EVENTS.workflowCreated, { workflow });
    emit(WORKFLOW_EVENTS.workflowsChanged, {});
    if (params.run_now === true) {
      const run = startRun(workflow, 'manual');
      void ctx;
      return { workflow, run };
    }
    void ctx;
    return { workflow };
  });

  registry.register(WORKFLOW_RPC.updateWorkflow, (params) => {
    const id = requiredId(params, 'id', 'workflow_id');
    const existing = loadWorkflow(id);
    const next: Workflow = { ...existing, updatedAt: nowIso(), currentRevisionId: `rev_${randomUUID()}` };
    if (typeof params.name === 'string' && params.name.trim()) next.name = params.name.trim();
    if (typeof params.description === 'string') next.description = params.description;
    if (typeof params.prompt === 'string') next.prompt = params.prompt;
    if (params.steps !== undefined) {
      next.steps = parseSteps(params.steps);
      if (typeof params.prompt !== 'string') {
        const firstPrompt = next.steps.find((step) => step.kind === 'prompt')?.prompt;
        if (firstPrompt !== undefined) next.prompt = firstPrompt;
      }
    }
    if (params.workspace_id !== undefined || params.workspaceId !== undefined) {
      next.workspaceId = stringParam(params, 'workspace_id') ?? stringParam(params, 'workspaceId') ?? null;
    }
    if (typeof params.disabled === 'boolean') next.disabled = params.disabled;
    if (typeof params.model === 'string') next.model = params.model;
    if (typeof params.reasoning_effort === 'string') next.reasoningEffort = params.reasoning_effort;
    if (typeof params.run_limit === 'number') next.runLimit = params.run_limit;
    if (params.tools !== undefined) next.tools = workflowToolList(params.tools);
    if (params.triggers !== undefined || typeof params.interval === 'string') next.triggers = buildTriggersFromParams(params);
    if (params.repository !== undefined) next.repository = repoFromParam(params.repository);
    if (typeof params.require_actor_write_permission === 'boolean') next.requireActorWritePermission = params.require_actor_write_permission;
    if (params.usage_limits && typeof params.usage_limits === 'object') next.usageLimits = params.usage_limits as Workflow['usageLimits'];
    const saved = putRecord(db, 'workflows', next);
    emit(WORKFLOW_EVENTS.workflowUpdated, { workflow: saved });
    emit(WORKFLOW_EVENTS.workflowsChanged, {});
    return { workflow: saved };
  });

  registry.register(WORKFLOW_RPC.deleteWorkflow, (params) => {
    const id = requiredId(params, 'id', 'workflow_id');
    if (!deleteRecord(db, 'workflows', id)) {
      throw new WorkflowCommandError("That automation wasn't found. Choose another automation from the list.", 'workflow_not_found');
    }
    for (const run of listRecords<WorkflowRun>(db, 'workflow_runs')) {
      if (run.workflowId === id) {
        const entry = activeRuns.get(run.id);
        if (entry) {
          entry.cancelled = true;
          entry.abort.abort();
        }
        deleteRecord(db, 'workflow_runs', run.id);
      }
    }
    for (const group of listRecords<WorkflowGroup>(db, 'workflow_groups')) {
      if (group.memberIds.includes(id)) {
        putRecord(db, 'workflow_groups', { ...group, memberIds: group.memberIds.filter((memberId) => memberId !== id), updatedAt: nowIso() });
      }
    }
    emit(WORKFLOW_EVENTS.workflowDeleted, { workflowId: id });
    emit(WORKFLOW_EVENTS.workflowsChanged, {});
    return { ok: true };
  });

  registry.register(WORKFLOW_RPC.runWorkflowNow, (params) => {
    const id = requiredId(params, 'id', 'workflow_id', 'automation_id');
    const workflow = loadWorkflow(id);
    if (workflow.disabled) throw new WorkflowCommandError('Enable this automation before starting a run.', 'workflow_disabled');
    return { run: startRun(workflow, 'manual') };
  });

  registry.register(WORKFLOW_RPC.getWorkflowRun, (params) => {
    const id = requiredId(params, 'run_id', 'id');
    const run = getRecord<WorkflowRun>(db, 'workflow_runs', id);
    if (!run) throw new WorkflowCommandError("That automation run wasn't found. Open Automations to choose another run.", 'workflow_run_not_found');
    return { run };
  });

  registry.register(WORKFLOW_RPC.listWorkflowRuns, (params) => {
    const workflowId = stringParam(params, 'workflow_id') ?? stringParam(params, 'id');
    const limit = typeof params.limit === 'number' && params.limit > 0 ? params.limit : 50;
    const all = listRecords<WorkflowRun>(db, 'workflow_runs')
      .filter((run) => !workflowId || run.workflowId === workflowId)
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    const runs = all.slice(0, limit);
    return { runs, total: all.length, next_cursor: all.length > limit ? String(limit) : null };
  });

  registry.register(WORKFLOW_RPC.listWorkflowRunsBatch, (params) => {
    const ids = Array.isArray(params.workflow_ids) ? params.workflow_ids.filter((id): id is string => typeof id === 'string') : [];
    const runsByWorkflow: Record<string, WorkflowRun[]> = {};
    for (const id of ids) runsByWorkflow[id] = [];
    for (const run of listRecords<WorkflowRun>(db, 'workflow_runs').sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))) {
      if (!ids.length || ids.includes(run.workflowId)) {
        (runsByWorkflow[run.workflowId] ??= []).push(run);
      }
    }
    return { runs_by_workflow: runsByWorkflow };
  });

  registry.register(WORKFLOW_RPC.cancelWorkflowRun, async (params) => {
    const id = requiredId(params, 'run_id', 'id');
    const run = await cancelActiveRun(id);
    if (!run) throw new WorkflowCommandError("That automation run wasn't found. Open Automations to choose another run.", 'workflow_run_not_found');
    return { run };
  });

  registry.register(WORKFLOW_RPC.deleteWorkflowRun, async (params) => {
    const id = requiredId(params, 'run_id', 'id');
    const run = getRecord<WorkflowRun>(db, 'workflow_runs', id);
    if (!run) throw new WorkflowCommandError("That automation run wasn't found. Open Automations to choose another run.", 'workflow_run_not_found');
    if (run.status === 'running' || run.status === 'queued' || run.status === 'pending') await cancelActiveRun(id);
    deleteRecord(db, 'workflow_runs', id);
    emit(WORKFLOW_EVENTS.workflowRunDeleted, { runId: id });
    return { ok: true };
  });

  registry.register(WORKFLOW_RPC.listCloudWorkflows, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.getCloudWorkflow, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.createCloudWorkflow, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.updateCloudWorkflow, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.deleteCloudWorkflow, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.listCloudWorkflowRuns, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.getCloudWorkflowRunConversation, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.runCloudWorkflowNow, () => {
    throw cloudNotConnected();
  });

  registry.register(WORKFLOW_RPC.automationGrouping, (params) => {
    const operation = stringParam(params, 'operation') ?? stringParam(params, 'command') ?? 'list_groups';
    const groupId = stringParam(params, 'tag_id') ?? stringParam(params, 'group_id');
    const repo = repoFromParam(params.repository ?? params.repo);
    switch (operation) {
      case 'list':
      case 'list_groups':
        return { groups: listRecords<WorkflowGroup>(db, 'workflow_groups') };
      case 'get':
      case 'get_group': {
        const group = groupId ? getRecord<WorkflowGroup>(db, 'workflow_groups', groupId) : undefined;
        if (!group) throw new WorkflowCommandError("Couldn't load automation group", 'automation_grouping_http_404');
        return { group };
      }
      case 'create':
      case 'create_group': {
        const name = stringParam(params, 'name') ?? 'Group';
        const group: WorkflowGroup = {
          id: `grp_${randomUUID()}`,
          name,
          description: stringParam(params, 'description'),
          repository: repo,
          memberIds: [],
          version: 1,
          updatedAt: nowIso(),
          improverId: null,
        };
        putRecord(db, 'workflow_groups', group);
        return { group };
      }
      case 'update':
      case 'update_group': {
        const group = groupId ? getRecord<WorkflowGroup>(db, 'workflow_groups', groupId) : undefined;
        if (!group) throw new WorkflowCommandError("Couldn't load automation group", 'automation_grouping_http_404');
        const next: WorkflowGroup = {
          ...group,
          name: typeof params.name === 'string' ? params.name : group.name,
          description: typeof params.description === 'string' ? params.description : group.description,
          version: group.version + 1,
          updatedAt: nowIso(),
        };
        putRecord(db, 'workflow_groups', next);
        return { group: next };
      }
      case 'delete':
      case 'delete_group': {
        if (!groupId || !deleteRecord(db, 'workflow_groups', groupId)) {
          throw new WorkflowCommandError("Couldn't load automation group", 'automation_grouping_http_404');
        }
        for (const workflow of listRecords<Workflow>(db, 'workflows')) {
          if (workflow.groupIds?.includes(groupId)) {
            putRecord(db, 'workflows', { ...workflow, groupIds: workflow.groupIds.filter((id) => id !== groupId), updatedAt: workflow.updatedAt });
          }
        }
        return { ok: true };
      }
      case 'change_membership': {
        const automationId = stringParam(params, 'automation_id');
        const tagId = stringParam(params, 'tag_id');
        const attached = params.attached === true;
        if (!automationId || !tagId) throw new WorkflowCommandError('Missing automation or group', 'invalid_request');
        const group = getRecord<WorkflowGroup>(db, 'workflow_groups', tagId);
        if (!group) throw new WorkflowCommandError("Couldn't load automation group", 'automation_grouping_http_404');
        const expectedVersion = typeof params.expected_version === 'number' ? params.expected_version : undefined;
        if (expectedVersion !== undefined && expectedVersion !== group.version) {
          throw new WorkflowCommandError('Group access changed. Refresh before trying again.', 'automation_grouping_http_409');
        }
        if (attached && group.memberIds.includes(automationId)) {
          throw new WorkflowCommandError(
            'This automation already belongs to a group. Remove its existing membership before adding it to this group.',
            'automation_grouping_already_assigned',
          );
        }
        const memberIds = attached ? [...new Set([...group.memberIds, automationId])] : group.memberIds.filter((id) => id !== automationId);
        const next = putRecord(db, 'workflow_groups', { ...group, memberIds, version: group.version + 1, updatedAt: nowIso() });
        const workflow = getRecord<Workflow>(db, 'workflows', automationId);
        if (workflow) {
          const groupIds = attached ? [...new Set([...(workflow.groupIds ?? []), tagId])] : (workflow.groupIds ?? []).filter((id) => id !== tagId);
          putRecord(db, 'workflows', { ...workflow, groupIds, updatedAt: workflow.updatedAt });
        }
        return {
          membership: { automation_id: automationId, tag_ids: next.memberIds, tag_membership_version: next.version },
        };
      }
      case 'get_membership': {
        const automationId = stringParam(params, 'automation_id');
        const groups = listRecords<WorkflowGroup>(db, 'workflow_groups').filter((g) => groupsInclude(g, automationId));
        return {
          membership: {
            automation_id: automationId,
            tag_ids: groups.map((g) => g.id),
            tag_membership_version: groups.reduce((max, g) => Math.max(max, g.version), 0),
          },
        };
      }
      default:
        return { groups: listRecords<WorkflowGroup>(db, 'workflow_groups') };
    }
  });

  registry.register(WORKFLOW_RPC.getProjectTemplates, () => ({ templates: listRecords<ProjectTemplate>(db, 'project_templates') }));

  registry.register('save_project_template', (params) => {
    const name = stringParam(params, 'name')?.trim();
    if (!name) throw new WorkflowCommandError('Enter a name for this template.', 'invalid_request');
    const id = stringParam(params, 'id') ?? `tpl_${randomUUID()}`;
    const existing = getRecord<ProjectTemplate>(db, 'project_templates', id);
    const template: ProjectTemplate = {
      id,
      name,
      description: stringParam(params, 'description') ?? existing?.description ?? '',
      icon: stringParam(params, 'icon') ?? existing?.icon ?? '',
      color: stringParam(params, 'color') ?? existing?.color ?? '',
      prompt: stringParam(params, 'prompt') ?? existing?.prompt,
    };
    putRecord(db, 'project_templates', template);
    return { template };
  });

  registry.register('delete_project_template', (params) => {
    const id = requiredId(params, 'id', 'template_id');
    if (!deleteRecord(db, 'project_templates', id)) {
      throw new WorkflowCommandError("That template wasn't found.", 'not_found');
    }
    return { ok: true };
  });

  registry.register(WORKFLOW_RPC.listCloudProjects, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.getCloudProject, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.createCloudProject, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.updateCloudProject, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.deleteCloudProject, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.listDreamSummaries, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.getDreamMemoryMutations, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.listSoftwareFactories, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.createSoftwareFactory, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.getSoftwareFactoryLoop, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.getFactoryAutomationProposals, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.getFactoryAutomationProposal, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.decideFactoryAutomationProposal, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.takeoffHome, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.takeoffProjectLoop, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.takeoffListAutomations, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.takeoffGetAutomation, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.takeoffUpdateAutomation, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.takeoffSetAutomationEnabled, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.takeoffRunAutomation, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.takeoffStopAutomationRun, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.takeoffListRepositories, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.takeoffGetSettings, () => {
    throw cloudNotConnected();
  });
  registry.register(WORKFLOW_RPC.takeoffUpdateSettings, () => {
    throw cloudNotConnected();
  });
}

function groupsInclude(group: WorkflowGroup, automationId: string | undefined): boolean {
  return Boolean(automationId && group.memberIds.includes(automationId));
}
