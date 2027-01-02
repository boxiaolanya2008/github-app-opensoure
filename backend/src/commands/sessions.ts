import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  NO_MODEL_PROVIDER_MESSAGE,
  SESSION_COLLECTION,
  SESSION_COMMANDS,
  SESSION_EVENTS,
  SESSION_READ_STATES_KV_KEY,
  SESSION_READ_VISIBILITY_KV_KEY,
  SESSION_PENDING_REVERT_KV_KEY,
  classifyFileToolOperation,
  isRecord,
  normalizeContextWindowSelection,
  normalizeReasoningEffort,
  normalizeSessionRecord,
  planFileRevert,
  sortSessionsByUpdatedAt,
  type AbortSessionResponse,
  type ArchiveSessionResponse,
  type CreateSessionResponse,
  type DeleteSessionResponse,
  type EditSessionMessageResponse,
  type FileToolOperation,
  type ForkSessionResponse,
  type GetSessionResponse,
  type RenameSessionResponse,
  type ResumeSessionResponse,
  type RevertedFile,
  type RevertSessionFilesResponse,
  type SendMessageResponse,
  type SessionFileSnapshot,
  type SessionReasoningEffort,
  type SetSessionModeResponse,
  type SetSessionPreferencesResponse,
  type SessionReadState,
  type SessionReadStatesResponse,
  type SessionMessageRecord,
  type SessionMessagesResponse,
  type SessionModelInfo,
  type SessionRecord,
  type SessionStateResponse,
  type SessionsModelsResponse,
  type SetSessionReadStateResponse,
  type SetSessionReadStatesResponse,
  type UpdateSessionResponse,
} from '../../../shared/src/domain/sessions';
import {
  getRecord,
  listRecords,
  readKv,
  upsertRecord,
  writeKv,
} from '../db';
import { createAgentEngine, type AgentEngine, type AgentRunStateChange } from '../engine/index';
import { createSwarmToolExecutor, setSwarmToolHandler } from '../engine/swarmTools';
import { createSwarmBridge, createSwarmToolManagerAdapter, type SwarmManagerLike } from '../swarm/bridge';
import { createSwarmManager } from '../swarm/manager';
import { findAgentBySession } from '../swarm/store';
import { defaultModelId, readActiveModelId, resolveModelSelection } from '../engine/llmClient';
import type { CommandContext, CommandRegistry } from '../registry';

interface SessionCommandDeps {
  db: DatabaseSync;
  broadcast: (payload: unknown) => void;
}

interface SessionSwarmRuntime {
  engine: AgentEngine;
  bridge: ReturnType<typeof createSwarmBridge>;
  manager: ReturnType<typeof createSwarmManager>;
}

const swarmRuntimes = new WeakMap<DatabaseSync, SessionSwarmRuntime>();

export function getSessionEngine(db: DatabaseSync): AgentEngine | undefined {
  return swarmRuntimes.get(db)?.engine;
}

export function getSessionSwarmManager(db: DatabaseSync): ReturnType<typeof createSwarmManager> | undefined {
  return swarmRuntimes.get(db)?.manager;
}

export function getSessionSwarmBridge(db: DatabaseSync): ReturnType<typeof createSwarmBridge> | undefined {
  return swarmRuntimes.get(db)?.bridge;
}

export function getSessionSwarmRuntime(db: DatabaseSync): SessionSwarmRuntime | undefined {
  return swarmRuntimes.get(db);
}

function sessionError(message: string, code: string): Error & { code: string } {
  const error = new Error(message) as Error & { code: string };
  error.code = code;
  return error;
}

function readSessionId(params: Record<string, unknown>): string {
  const candidate = params.session_id ?? params.sessionId ?? params.chatId ?? params.chat_id ?? params.id;
  if (typeof candidate !== 'string' || candidate.trim().length === 0) {
    throw sessionError('session_id is required', 'invalid_params');
  }
  return candidate.trim();
}

function readReadStates(db: DatabaseSync): Record<string, SessionReadState> {
  const stored = readKv<Record<string, SessionReadState>>(db, SESSION_READ_STATES_KV_KEY, {});
  if (!isRecord(stored)) return {};
  const states: Record<string, SessionReadState> = {};
  for (const [sessionId, state] of Object.entries(stored)) {
    if (!isRecord(state)) continue;
    if (typeof state.session_id !== 'string' || typeof state.is_read !== 'boolean') continue;
    states[sessionId] = {
      session_id: state.session_id,
      is_read: state.is_read,
      ...(typeof state.host_id === 'string' ? { host_id: state.host_id } : {}),
      ...(typeof state.updated_at === 'string' ? { updated_at: state.updated_at } : {}),
    };
  }
  return states;
}

function writeReadStates(db: DatabaseSync, states: Record<string, SessionReadState>): void {
  writeKv(db, SESSION_READ_STATES_KV_KEY, states);
}

function readVisibility(db: DatabaseSync): Set<string> {
  const stored = readKv<unknown>(db, SESSION_READ_VISIBILITY_KV_KEY, []);
  if (!Array.isArray(stored)) return new Set();
  return new Set(stored.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0));
}

export interface PendingRevertEntry {
  path: string;
  root: string;
  absPath: string;
  operations: FileToolOperation[];
  snapshot?: SessionFileSnapshot;
}

function readPendingRevert(db: DatabaseSync): Record<string, PendingRevertEntry[]> {
  const stored = readKv<unknown>(db, SESSION_PENDING_REVERT_KV_KEY, {});
  if (!isRecord(stored)) return {};
  const result: Record<string, PendingRevertEntry[]> = {};
  for (const [sessionId, entries] of Object.entries(stored)) {
    if (!Array.isArray(entries)) continue;
    const valid = entries.filter(
      (entry): entry is PendingRevertEntry =>
        isRecord(entry) &&
        typeof entry.path === 'string' &&
        typeof entry.root === 'string' &&
        typeof entry.absPath === 'string' &&
        Array.isArray(entry.operations),
    );
    if (valid.length > 0) result[sessionId] = valid;
  }
  return result;
}

function writePendingRevert(db: DatabaseSync, entries: Record<string, PendingRevertEntry[]>): void {
  writeKv(db, SESSION_PENDING_REVERT_KV_KEY, entries);
}

function stashPendingRevert(db: DatabaseSync, sessionId: string, entries: PendingRevertEntry[]): void {
  const all = readPendingRevert(db);
  if (entries.length === 0) {
    delete all[sessionId];
  } else {
    all[sessionId] = entries;
  }
  writePendingRevert(db, all);
}

function clearPendingRevert(db: DatabaseSync, sessionId: string): void {
  const all = readPendingRevert(db);
  if (!(sessionId in all)) return;
  delete all[sessionId];
  writePendingRevert(db, all);
}

function loadSessions(db: DatabaseSync): SessionRecord[] {
  const now = new Date().toISOString();
  const records = listRecords<unknown>(db, SESSION_COLLECTION);
  const sessions: SessionRecord[] = [];
  for (const record of records) {
    const normalized = normalizeSessionRecord(record, now);
    if (normalized) sessions.push(normalized);
  }
  return sessions;
}

function sessionWithReadState(session: SessionRecord, states: Record<string, SessionReadState>): SessionRecord {
  const state = states[session.id];
  if (!state) return session;
  const next: SessionRecord = { ...session, hasUnread: !state.is_read };
  if (state.is_read) {
    delete next.unreadSource;
    delete next.agentMergeUnreadIsBackground;
    delete next.agentMergeUnreadIsCoordination;
  }
  return next;
}

function loadSession(db: DatabaseSync, sessionId: string): SessionRecord | null {
  const raw = getRecord<unknown>(db, SESSION_COLLECTION, sessionId);
  return raw === undefined ? null : normalizeSessionRecord(raw);
}

interface WorkspaceInfo {
  id: string;
  name: string;
  path: string;
}

function readWorkspaceInfo(db: DatabaseSync, workspaceId: string | undefined): WorkspaceInfo | null {
  if (!workspaceId) return null;
  const raw = getRecord<unknown>(db, 'workspaces', workspaceId);
  if (!isRecord(raw)) return null;
  const path = typeof raw.path === 'string' ? raw.path : '';
  const name =
    typeof raw.name === 'string' && raw.name.trim().length > 0
      ? raw.name.trim()
      : path.split(/[\\/]/).filter(Boolean).pop() ?? workspaceId;
  return { id: workspaceId, name, path };
}

function enrichSessionWithWorkspace(db: DatabaseSync, session: SessionRecord): SessionRecord {
  const info = readWorkspaceInfo(db, session.workspaceId);
  if (!info) return session;
  return { ...session, workspaceName: info.name, workspacePath: info.path };
}

function saveSession(db: DatabaseSync, session: SessionRecord): void {
  upsertRecord(db, SESSION_COLLECTION, session.id, session);
}

function deleteReadState(db: DatabaseSync, sessionId: string): void {
  const states = readReadStates(db);
  if (!(sessionId in states)) return;
  delete states[sessionId];
  writeReadStates(db, states);
}

function patchSession(db: DatabaseSync, session: SessionRecord, patch: Partial<SessionRecord>): SessionRecord {
  const updated: SessionRecord = { ...session, ...patch, updatedAt: new Date().toISOString() };
  saveSession(db, updated);
  return updated;
}

function readStatesList(db: DatabaseSync, sessions: SessionRecord[]): SessionReadState[] {
  const states = readReadStates(db);
  return sessions.map((session) => {
    const state = states[session.id];
    if (state) return state;
    return { session_id: session.id, is_read: session.hasUnread !== true, host_id: 'local' };
  });
}


const MESSAGE_COLLECTIONS = ['messages', 'session_messages'] as const;

interface NormalizedSessionMessage extends SessionMessageRecord {
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  thoughtMs?: number;
  partialArguments?: string;
  streaming?: boolean;
  outputDelta?: string;
  output?: string;
  toolPhase?: string;
  progress?: string;
  exitCode?: number;
  error?: string;
  isError?: boolean;
  isThought?: boolean;
  isReasoning?: boolean;
}

function normalizeMessageContent(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function readNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function readFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function readNonNegativeNumber(value: unknown): number | undefined {
  const number = readFiniteNumber(value);
  return number !== undefined && number >= 0 ? number : undefined;
}

function readBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function normalizeSessionMessage(raw: unknown, sessionId: string, index: number): SessionMessageRecord | null {
  if (!isRecord(raw)) return null;
  const rawSessionId = raw.sessionId ?? raw.session_id;
  if (typeof rawSessionId === 'string' && rawSessionId.length > 0 && rawSessionId !== sessionId) return null;
  const kind = typeof raw.kind === 'string' && raw.kind.length > 0 ? raw.kind : typeof raw.messageKind === 'string' ? raw.messageKind : undefined;
  const rawRole = typeof raw.role === 'string' && raw.role.length > 0 ? raw.role : undefined;
  const role = rawRole ?? (kind === 'tool_call' || kind === 'tool_result' ? 'tool' : 'assistant');
  const idRaw = raw.id ?? raw.messageId ?? raw.message_id ?? raw.toolCallId ?? raw.tool_call_id;
  const id = typeof idRaw === 'string' && idRaw.length > 0 ? idRaw : `${sessionId}:${index}`;
  const startedAt = readNonEmptyString(raw.startedAt) ?? readNonEmptyString(raw.started_at);
  const completedAt = readNonEmptyString(raw.completedAt) ?? readNonEmptyString(raw.completed_at);
  const createdAt =
    readNonEmptyString(raw.createdAt) ?? readNonEmptyString(raw.created_at) ?? readNonEmptyString(raw.timestamp) ?? startedAt ?? '';
  const toolNameRaw = raw.toolName ?? raw.tool_name ?? raw.name;
  const toolCallIdRaw = raw.toolCallId ?? raw.tool_call_id;
  const statusRaw = raw.status ?? raw.state;
  const modelIdRaw = raw.modelId ?? raw.model_id;
  const message: NormalizedSessionMessage = {
    id,
    sessionId,
    role,
    content: normalizeMessageContent(raw.content ?? raw.text ?? raw.message),
    kind: kind ?? (role === 'tool' ? 'tool_call' : 'text'),
    createdAt,
  };
  if (typeof toolNameRaw === 'string' && toolNameRaw.length > 0) message.toolName = toolNameRaw;
  if (typeof toolCallIdRaw === 'string' && toolCallIdRaw.length > 0) message.toolCallId = toolCallIdRaw;
  if (raw.arguments !== undefined) message.arguments = raw.arguments;
  if (raw.result !== undefined) message.result = raw.result;
  if (typeof raw.success === 'boolean') message.success = raw.success;
  if (typeof statusRaw === 'string' && statusRaw.length > 0) message.status = statusRaw;
  if (typeof modelIdRaw === 'string' && modelIdRaw.length > 0) message.modelId = modelIdRaw;
  if (Array.isArray(raw.attachments)) message.attachments = raw.attachments;
  if (Array.isArray(raw.fileSnapshots)) {
    message.fileSnapshots = raw.fileSnapshots.filter(
      (entry): entry is SessionFileSnapshot =>
        isRecord(entry) && typeof entry.path === 'string' && typeof entry.root === 'string' && typeof entry.existed === 'boolean',
    );
  }

  if (startedAt !== undefined) message.startedAt = startedAt;
  if (completedAt !== undefined) message.completedAt = completedAt;
  const durationMs =
    readNonNegativeNumber(raw.durationMs) ??
    readNonNegativeNumber(raw.duration_ms) ??
    readNonNegativeNumber(raw.duration) ??
    durationBetweenTimestamps(startedAt, completedAt);
  if (durationMs !== undefined) message.durationMs = durationMs;
  const thoughtMs = readNonNegativeNumber(raw.thoughtMs) ?? readNonNegativeNumber(raw.thought_ms);
  if (thoughtMs !== undefined) message.thoughtMs = thoughtMs;
  const partialArguments = readNonEmptyString(raw.partialArguments) ?? readNonEmptyString(raw.partial_arguments);
  if (partialArguments !== undefined) message.partialArguments = partialArguments;
  const streaming = readBoolean(raw.streaming);
  if (streaming !== undefined) message.streaming = streaming;
  const outputDelta = readNonEmptyString(raw.outputDelta) ?? readNonEmptyString(raw.output_delta);
  if (outputDelta !== undefined) message.outputDelta = outputDelta;
  const outputRaw = raw.output ?? raw.stdout;
  if (typeof outputRaw === 'string') message.output = outputRaw;
  else if (outputRaw !== undefined && outputRaw !== null) message.output = normalizeMessageContent(outputRaw);
  const toolPhase = readNonEmptyString(raw.toolPhase) ?? readNonEmptyString(raw.tool_phase) ?? readNonEmptyString(raw.phase);
  if (toolPhase !== undefined) message.toolPhase = toolPhase;
  const progress = readNonEmptyString(raw.progress) ?? readNonEmptyString(raw.progressMessage) ?? readNonEmptyString(raw.progress_message);
  if (progress !== undefined) message.progress = progress;
  const exitCode = readFiniteNumber(raw.exitCode) ?? readFiniteNumber(raw.exit_code);
  if (exitCode !== undefined) message.exitCode = exitCode;
  const errorText = readNonEmptyString(raw.error) ?? readNonEmptyString(raw.errorMessage) ?? readNonEmptyString(raw.error_message);
  if (errorText !== undefined) message.error = errorText;
  const isError = readBoolean(raw.isError) ?? readBoolean(raw.is_error);
  if (isError !== undefined) message.isError = isError;
  const isThought =
    readBoolean(raw.isThought) ?? readBoolean(raw.is_thought) ?? readBoolean(raw.isReasoning) ?? readBoolean(raw.is_reasoning);
  if (isThought !== undefined) {
    message.isThought = isThought;
    if (isThought) message.isReasoning = true;
  }
  return message;
}

function durationBetweenTimestamps(startedAt: string | undefined, completedAt: string | undefined): number | undefined {
  if (!startedAt || !completedAt) return undefined;
  const start = Date.parse(startedAt);
  const end = Date.parse(completedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return undefined;
  return end - start;
}

function loadSessionMessages(db: DatabaseSync, sessionId: string): SessionMessageRecord[] {
  const byId = new Map<string, SessionMessageRecord>();
  let index = 0;
  for (const collection of MESSAGE_COLLECTIONS) {
    for (const raw of listRecords<unknown>(db, collection)) {
      const message = normalizeSessionMessage(raw, sessionId, index);
      index += 1;
      if (!message) continue;
      if (!byId.has(message.id)) byId.set(message.id, message);
    }
  }
  return [...byId.values()].sort((left, right) => {
    const byTime = left.createdAt.localeCompare(right.createdAt);
    return byTime !== 0 ? byTime : left.id.localeCompare(right.id);
  });
}

interface FileRevertTarget {
  path: string;
  root: string;
  absPath: string;
  operations: FileToolOperation[];
  snapshot?: SessionFileSnapshot;
}

interface FileRevertOutcome {
  revertedFiles: RevertedFile[];
  warnings: string[];
}

function isInsideRoot(root: string, candidate: string): boolean {
  const rootNorm = process.platform === 'win32' ? root.toLowerCase() : root;
  const candidateNorm = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
  return candidateNorm === rootNorm || candidateNorm.startsWith(`${rootNorm}${sep}`);
}

function resolveSnapshotAbsPath(snapshot: SessionFileSnapshot, workspacePath: string | undefined, sessionCwd: string): string | null {
  const snapshotRoot = typeof snapshot.root === 'string' && snapshot.root.length > 0 ? snapshot.root : workspacePath ?? sessionCwd;
  if (!snapshotRoot) return null;
  const root = resolve(snapshotRoot);
  const abs = isAbsolute(snapshot.path) ? resolve(snapshot.path) : resolve(root, snapshot.path);
  if (!isInsideRoot(root, abs)) return null;
  return abs;
}

function revertSessionFiles(targets: FileRevertTarget[]): FileRevertOutcome {
  const revertedFiles: RevertedFile[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const target of targets) {
    const root = resolve(target.root);
    const absPath = target.absPath;
    const dedupeKey = process.platform === 'win32' ? absPath.toLowerCase() : absPath;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    if (!isInsideRoot(root, absPath)) {
      warnings.push(`${target.path}: path is outside the workspace and was skipped`);
      continue;
    }
    let currentContent: string | null = null;
    let currentIsDirectory = false;
    if (existsSync(absPath)) {
      try {
        currentIsDirectory = statSync(absPath).isDirectory();
        if (!currentIsDirectory) currentContent = readFileSync(absPath, 'utf8');
      } catch (error) {
        warnings.push(`${target.path}: could not read the current file (${error instanceof Error ? error.message : String(error)})`);
        continue;
      }
    }
    const plan = planFileRevert({
      path: target.path,
      currentContent,
      ...(target.snapshot ? { snapshot: target.snapshot } : {}),
      operations: target.operations,
    });
    if (plan.action === 'keep') {
      warnings.push(plan.warning);
      continue;
    }
    try {
      if (plan.action === 'delete') {
        if (currentIsDirectory) {
          warnings.push(`${target.path}: expected a file but found a directory`);
          continue;
        }
        if (existsSync(absPath)) rmSync(absPath, { force: true });
        revertedFiles.push({ path: target.path, action: 'deleted' });
        continue;
      }
      if (currentIsDirectory) {
        warnings.push(`${target.path}: expected a file but found a directory`);
        continue;
      }
      mkdirSync(dirname(absPath), { recursive: true });
      writeFileSync(absPath, plan.content, 'utf8');
      revertedFiles.push({ path: target.path, action: 'restored' });
    } catch (error) {
      warnings.push(`${target.path}: could not ${plan.action === 'delete' ? 'delete' : 'restore'} the file (${error instanceof Error ? error.message : String(error)})`);
    }
  }
  return { revertedFiles, warnings };
}

function collectRevertTargets(
  messages: SessionMessageRecord[],
  options: { workspacePath?: string; sessionCwd: string },
): FileRevertTarget[] {
  const byPath = new Map<string, FileRevertTarget>();
  for (const message of messages) {
    if (message.role !== 'tool') continue;
    const operation = classifyFileToolOperation(message.toolName, message.arguments);
    if (!operation) continue;
    const snapshots = Array.isArray(message.fileSnapshots) ? (message.fileSnapshots as SessionFileSnapshot[]) : [];
    const snapshot = snapshots.find((entry) => entry.path === operation.path) ?? snapshots[0];
    let root: string | undefined;
    let key = operation.path;
    if (snapshot) {
      const abs = resolveSnapshotAbsPath(snapshot, options.workspacePath, options.sessionCwd);
      if (abs) {
        root = resolve(snapshot.root);
        key = abs;
      }
    }
    if (!root) {
      const base = options.workspacePath ?? options.sessionCwd;
      if (!base) continue;
      root = resolve(base);
      const abs = isAbsolute(operation.path) ? resolve(operation.path) : resolve(root, operation.path);
      key = abs;
    }
    const dedupeKey = process.platform === 'win32' ? key.toLowerCase() : key;
    const existing = byPath.get(dedupeKey);
    if (existing) {
      existing.operations.push(operation);
      if (!existing.snapshot && snapshot) existing.snapshot = snapshot;
    } else {
      const relPath = relative(root, key).split(sep).join('/');
      byPath.set(dedupeKey, {
        path: relPath && !relPath.startsWith('..') ? relPath : operation.path,
        root,
        absPath: key,
        operations: [operation],
        ...(snapshot ? { snapshot } : {}),
      });
    }
  }
  return [...byPath.values()];
}

export function registerCommands(registry: CommandRegistry, deps: SessionCommandDeps): void {
  const { db, broadcast } = deps;

  const register = (
    type: string,
    handler: (params: Record<string, unknown>, ctx: CommandContext) => unknown,
  ): void => {
    if (registry.has(type)) return;
    registry.register(type, (params, ctx) => handler(params, ctx));
  };

  const readRequestId = (params: Record<string, unknown>): string | undefined =>
    typeof params.request_id === 'string' && params.request_id.length > 0 ? params.request_id : undefined;

  const forwardSessionEvent = (payload: unknown): void => {
    try {
      swarmBridge?.handlePayload(payload);
    } catch {
      // Swarm sync is best-effort and must never block the session event stream.
    }
    broadcast(payload);
  };

  const broadcastSessionEvent = (sessionId: string, eventType: string, data?: Record<string, unknown>): void => {
    forwardSessionEvent({
      type: SESSION_EVENTS.event,
      session_id: sessionId,
      event: { type: eventType, ...(data ? { data } : {}) },
    });
  };

  const handleRunStateChange = (change: AgentRunStateChange): void => {
    try {
      swarmBridge?.handleRunStateChange(change);
    } catch {
      // Swarm sync failures must not interrupt session state updates.
    }
    const session = loadSession(db, change.sessionId);
    if (!session) return;
    const now = new Date().toISOString();
    const patch: Partial<SessionRecord> = { updatedAt: now };
    if (change.phase === 'start') {
      patch.status = 'working';
      patch.isRunning = true;
      patch.isLoading = false;
      patch.wasInterrupted = false;
      patch.interruptionReason = undefined;
      patch.hasUnread = false;
      if (change.modelId) {
        patch.modelId = change.modelId;
        patch.model = change.modelId;
      }
    } else if (change.phase === 'completed') {
      patch.status = 'completed';
      patch.isRunning = false;
      patch.isLoading = false;
    } else if (change.phase === 'failed') {
      patch.status = 'failed';
      patch.isRunning = false;
      patch.isLoading = false;
    } else if (change.phase === 'aborted') {
      patch.status = 'interrupted';
      patch.isRunning = false;
      patch.isLoading = false;
      patch.wasInterrupted = true;
      patch.interruptionReason = 'Aborted';
    }
    const updated = patchSession(db, session, patch);
    broadcast({ type: SESSION_EVENTS.updated, session_id: session.id, session: updated });
  };

  let swarmManagerRef: SwarmManagerLike | null = null;
  const engine = createAgentEngine({
    db,
    broadcast: forwardSessionEvent,
    onRunStateChange: handleRunStateChange,
    swarmScope: (sessionId) => {
      const agent = findAgentBySession(db, sessionId);
      if (agent) {
        return {
          swarmId: agent.swarmId,
          parentAgentId: agent.id,
          swarmRole: agent.parentAgentId === null ? 'main' : 'subagent',
        };
      }
      const fallback = swarmManagerRef?.findScopeBySession?.(sessionId);
      const fallbackAgentId = fallback?.agentId;
      if (fallback && fallbackAgentId) {
        const rootAgent = swarmManagerRef?.getAgent?.(fallbackAgentId);
        return {
          swarmId: fallback.swarmId,
          parentAgentId: fallbackAgentId,
          swarmRole: rootAgent && rootAgent.parentAgentId === null ? 'main' : 'subagent',
        };
      }
      const session = loadSession(db, sessionId);
      if (session && !session.parentSessionId) {
        return { swarmId: sessionId, parentAgentId: null, swarmRole: 'main' };
      }
      return undefined;
    },
  });
  const swarmBridge = createSwarmBridge({
    db,
    broadcast,
    get manager(): SwarmManagerLike | null {
      return swarmManagerRef;
    },
  });
  swarmBridge.attachToEngine(engine);
  const swarmManager = createSwarmManager({ db, broadcast, engine });
  swarmManagerRef = swarmManager;
  setSwarmToolHandler(createSwarmToolExecutor(createSwarmToolManagerAdapter(swarmManager)));
  swarmRuntimes.set(db, { engine, bridge: swarmBridge, manager: swarmManager });

  const notifySessionsChanged = (): void => {
    broadcast({ type: SESSION_EVENTS.changed });
  };

  const readText = (params: Record<string, unknown>): string => {
    const candidate = params.text ?? params.content ?? params.message ?? params.prompt;
    return typeof candidate === 'string' ? candidate.trim() : '';
  };

  const readModelParam = (params: Record<string, unknown>): string | undefined => {
    const candidate = params.model_id ?? params.modelId ?? params.model;
    return typeof candidate === 'string' && candidate.trim().length > 0 ? candidate.trim() : undefined;
  };

  const readReasoningEffortUpdate = (
    params: Record<string, unknown>,
  ): { present: boolean; value: SessionReasoningEffort | undefined } => {
    if (!('reasoningEffort' in params || 'reasoning_effort' in params)) return { present: false, value: undefined };
    const raw = params.reasoningEffort !== undefined ? params.reasoningEffort : params.reasoning_effort;
    return { present: true, value: normalizeReasoningEffort(raw) };
  };

  const readContextWindowUpdate = (params: Record<string, unknown>): { present: boolean; value: number | null | undefined } => {
    if (!('contextWindow' in params || 'context_window' in params)) return { present: false, value: undefined };
    const raw = params.contextWindow !== undefined ? params.contextWindow : params.context_window;
    return { present: true, value: normalizeContextWindowSelection(raw) };
  };

  const readModeParam = (params: Record<string, unknown>): string | undefined => {
    const raw = params.mode ?? params.currentMode ?? params.current_mode ?? params.session_mode;
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : undefined;
  };

  const applyPreferencePatch = (
    session: SessionRecord,
    patch: Partial<SessionRecord>,
    effort: { present: boolean; value: SessionReasoningEffort | undefined },
    context: { present: boolean; value: number | null | undefined },
    mode?: string,
  ): SessionRecord => {
    const nextPatch: Partial<SessionRecord> = { ...patch };
    if (effort.present) nextPatch.reasoningEffort = effort.value;
    if (context.present) nextPatch.contextWindow = context.value === undefined ? null : context.value;
    if (mode) nextPatch.currentMode = mode;
    const updated = patchSession(db, session, nextPatch);
    if (effort.present && effort.value === undefined) delete updated.reasoningEffort;
    return updated;
  };

  const deriveTitleFromText = (text: string): string => {
    const firstLine = text.trim().split(/\r?\n/)[0].trim();
    return firstLine.length > 80 ? `${firstLine.slice(0, 79)}…` : firstLine;
  };

  const copySessionMessages = (sourceId: string, targetId: string): number => {
    const sourceMessages = loadSessionMessages(db, sourceId);
    const now = new Date().toISOString();
    let copied = 0;
    for (const message of sourceMessages) {
      const id = `msg_${randomUUID()}`;
      const clone: SessionMessageRecord = {
        ...message,
        id,
        sessionId: targetId,
        createdAt: message.createdAt || now,
      };
      upsertRecord(db, 'messages', id, clone);
      copied += 1;
    }
    return copied;
  };

  const modelCatalog = (): { models: SessionModelInfo[]; activeModel: string | null } => {
    return { models: engine.listModels(), activeModel: readActiveModelId(db) };
  };

  const clearTrailingErrorMessages = (sessionId: string): void => {
    const rawMessages = listRecords<Record<string, unknown>>(db, 'messages')
      .filter((message) => message && message.sessionId === sessionId)
      .sort((left, right) =>
        String(left.createdAt ?? '').localeCompare(String(right.createdAt ?? '')) ||
        String(left.id ?? '').localeCompare(String(right.id ?? '')),
      );
    const deleteStatement = db.prepare('DELETE FROM records WHERE collection = ? AND id = ?');
    for (let index = rawMessages.length - 1; index >= 0; index -= 1) {
      const message = rawMessages[index];
      if (message.kind !== 'error' && message.status !== 'error') break;
      if (typeof message.id === 'string') deleteStatement.run('messages', message.id);
    }
  };

  const listHandler = (params: Record<string, unknown>): SessionReadStatesResponse & { sessions: SessionRecord[] } => {
    const states = readReadStates(db);
    let sessions = loadSessions(db).map((session) => enrichSessionWithWorkspace(db, sessionWithReadState(session, states)));
    if (params.include_archived === false) {
      sessions = sessions.filter((session) => session.archivedAt == null);
    }
    const sessionType = typeof params.session_type === 'string' ? params.session_type : undefined;
    if (sessionType) sessions = sessions.filter((session) => session.sessionType === sessionType);
    const workspaceId =
      typeof params.workspace_id === 'string'
        ? params.workspace_id
        : typeof params.workspaceId === 'string'
          ? params.workspaceId
          : undefined;
    if (workspaceId) sessions = sessions.filter((session) => session.workspaceId === workspaceId);
    return { sessions: sortSessionsByUpdatedAt(sessions), states: readStatesList(db, sessions) };
  };

  register(SESSION_COMMANDS.listGeneralChatSessions, (params) => listHandler(params));
  register(SESSION_COMMANDS.listSessions, (params) => listHandler(params));

  register(SESSION_COMMANDS.getSession, (params): GetSessionResponse => {
    const sessionId = readSessionId(params);
    const session = loadSession(db, sessionId);
    if (!session) return { session: null };
    return { session: enrichSessionWithWorkspace(db, sessionWithReadState(session, readReadStates(db))) };
  });

  register(SESSION_COMMANDS.getSessionState, (params): SessionStateResponse => {
    const sessionId = readSessionId(params);
    const session = loadSession(db, sessionId);
    const withRead = session ? sessionWithReadState(session, readReadStates(db)) : null;
    return {
      session_id: sessionId,
      status: withRead?.status ?? 'idle',
      is_running: withRead?.isRunning === true,
      runtime_connected: withRead?.runtimeConnected === true,
      session: withRead,
    };
  });

  const createSessionHandler = (params: Record<string, unknown>): CreateSessionResponse => {
    const now = new Date().toISOString();
    const id = randomUUID();
    const sessionTypeRaw = params.session_type ?? params.sessionType;
    const sessionType = typeof sessionTypeRaw === 'string' && sessionTypeRaw.length > 0 ? sessionTypeRaw : 'general_chat';
    const executionLocation = typeof params.execution_location === 'string' ? params.execution_location : 'local';
    const workspaceIdRaw =
      typeof params.workspace_id === 'string'
        ? params.workspace_id
        : typeof params.workspaceId === 'string'
          ? params.workspaceId
          : undefined;
    const workspaceId = workspaceIdRaw && workspaceIdRaw.trim().length > 0 ? workspaceIdRaw.trim() : undefined;
    const workspaceInfo = readWorkspaceInfo(db, workspaceId);
    const cwd =
      typeof params.cwd === 'string' && params.cwd.length > 0
        ? params.cwd
        : workspaceInfo?.path ?? '';
    if (workspaceId && !workspaceInfo) {
      throw sessionError(`Workspace not found: ${workspaceId}`, 'workspace_not_found');
    }
    const promptText = readText(params);
    const explicitTitle = typeof params.title === 'string' && params.title.trim().length > 0 ? params.title.trim() : undefined;
    const title = explicitTitle ?? (promptText ? deriveTitleFromText(promptText) : undefined);
    const requestedModel = readModelParam(params);
    const modelId = requestedModel ?? defaultModelId(db) ?? undefined;
    const attachments = Array.isArray(params.attachments) && params.attachments.length > 0 ? params.attachments : undefined;

    const session: SessionRecord = {
      id,
      ...(title !== undefined ? { title } : {}),
      cwd,
      createdAt: now,
      updatedAt: now,
      sessionType,
      executionLocation,
      ...(workspaceId ? { workspaceId, workspaceName: workspaceInfo?.name, workspacePath: workspaceInfo?.path } : {}),
      ...(typeof params.repository_id === 'string' ? { repositoryId: params.repository_id } : {}),
      ...(modelId ? { model: modelId, modelId } : {}),
      status: 'idle',
      isRunning: false,
      isLoading: false,
      hasUnread: false,
      pinned: false,
      archivedAt: null,
      currentMode: 'interactive',
      ...(promptText ? { lastMessagePreview: promptText.slice(0, 140) } : {}),
    };
    saveSession(db, session);

    const requestId =
      typeof params.request_id === 'string'
        ? params.request_id
        : typeof params.client_request_id === 'string'
          ? params.client_request_id
          : undefined;
    broadcast({
      type: SESSION_EVENTS.created,
      session_id: id,
      session,
      ...(workspaceId ? { workspace_id: workspaceId } : {}),
      ...(requestId ? { request_id: requestId } : {}),
    });
    broadcastSessionEvent(id, 'session.created');
    notifySessionsChanged();

    if (promptText) {
      engine.startRun(id, promptText, {
        ...(modelId ? { modelId } : {}),
        ...(attachments ? { attachments } : {}),
        ...(workspaceId ? { workspaceId } : {}),
      });
    }
    return { session_id: id, session: enrichSessionWithWorkspace(db, loadSession(db, id) ?? session) };
  };

  register(SESSION_COMMANDS.createSession, createSessionHandler);
  register(SESSION_COMMANDS.startSession, createSessionHandler);
  register('start_session', createSessionHandler);
  register(SESSION_COMMANDS.sessionsCreate, createSessionHandler);

  const deleteSessionHandler = (params: Record<string, unknown>): DeleteSessionResponse => {
    const sessionId = readSessionId(params);
    engine.cancelRun(sessionId);
    const existing = loadSession(db, sessionId);
    if (existing) {
      db.prepare('DELETE FROM records WHERE collection = ? AND id = ?').run(SESSION_COLLECTION, sessionId);
      deleteReadState(db, sessionId);
      const visibility = readVisibility(db);
      if (visibility.delete(sessionId)) writeKv(db, SESSION_READ_VISIBILITY_KV_KEY, [...visibility]);
    }
    const forkedChildren = loadSessions(db).filter((session) => session.forkedFromSessionId === sessionId);
    for (const child of forkedChildren) {
      patchSession(db, child, { forkedFromSessionId: undefined });
    }
    broadcast({ type: SESSION_EVENTS.deleted, session_id: sessionId, deletion_pending: false });
    broadcast({ type: SESSION_EVENTS.deletionSucceeded, session_id: sessionId });
    notifySessionsChanged();
    return { session_id: sessionId, deleted: existing !== null };
  };

  register(SESSION_COMMANDS.deleteSession, deleteSessionHandler);
  register(SESSION_COMMANDS.sessionsDelete, deleteSessionHandler);
  register(SESSION_COMMANDS.removeSession, deleteSessionHandler);

  register(SESSION_COMMANDS.renameSession, (params, ctx): RenameSessionResponse => {
    const sessionId = readSessionId(params);
    const titleRaw = params.title ?? params.name;
    const title = typeof titleRaw === 'string' ? titleRaw.trim() : '';
    const notifyRenameError = (message: string): void => {
      ctx.send({ type: SESSION_EVENTS.renameError, session_id: sessionId, message });
    };
    if (title.length === 0) {
      notifyRenameError('Rename needs a name');
      throw sessionError('Rename needs a name', 'invalid_params');
    }
    const session = loadSession(db, sessionId);
    if (!session) {
      const message = `Session not found: ${sessionId}`;
      notifyRenameError(message);
      throw sessionError(message, 'session_not_found');
    }
    const updated = patchSession(db, session, {
      title,
      promptDerivedTitle: undefined,
      promptDerivedTitleOrigin: undefined,
    });
    broadcast({ type: SESSION_EVENTS.renamed, session_id: sessionId, title, session: updated });
    broadcast({ type: SESSION_EVENTS.titleUpdated, session_id: sessionId, title });
    broadcast({
      type: SESSION_EVENTS.metadataUpdated,
      session_id: sessionId,
      title,
      updated_at: updated.updatedAt,
    });
    broadcastSessionEvent(sessionId, 'session.title_changed', { title });
    notifySessionsChanged();
    return { session_id: sessionId, title, session: updated };
  });

  register(SESSION_COMMANDS.archiveSession, (params): ArchiveSessionResponse => {
    const sessionId = readSessionId(params);
    const session = loadSession(db, sessionId);
    if (!session) throw sessionError(`Session not found: ${sessionId}`, 'session_not_found');
    const archived = params.archive !== false && params.restore !== true;
    const updated = patchSession(db, session, {
      archivedAt: archived ? new Date().toISOString() : null,
      pinned: archived ? false : session.pinned,
      status: archived ? 'idle' : session.status,
      hasUnread: archived ? false : session.hasUnread,
    });
    broadcast({
      type: archived ? SESSION_EVENTS.archived : SESSION_EVENTS.restored,
      session_id: sessionId,
      archived,
      session: updated,
    });
    broadcastSessionEvent(sessionId, archived ? 'session.archived' : 'session.restored');
    notifySessionsChanged();
    return { session_id: sessionId, archived, session: updated };
  });

  register(SESSION_COMMANDS.restoreSession, (params): ArchiveSessionResponse => {
    const sessionId = readSessionId(params);
    const session = loadSession(db, sessionId);
    if (!session) throw sessionError(`Session not found: ${sessionId}`, 'session_not_found');
    const updated = patchSession(db, session, { archivedAt: null });
    broadcast({ type: SESSION_EVENTS.restored, session_id: sessionId, archived: false, session: updated });
    broadcastSessionEvent(sessionId, 'session.restored');
    notifySessionsChanged();
    return { session_id: sessionId, archived: false, session: updated };
  });

  register(SESSION_COMMANDS.forkSession, (params): ForkSessionResponse => {
    const sourceId = readSessionId(params);
    const source = loadSession(db, sourceId);
    if (!source) throw sessionError(`Session not found: ${sourceId}`, 'session_not_found');
    const now = new Date().toISOString();
    const id = randomUUID();
    const title =
      typeof params.title === 'string' && params.title.trim().length > 0
        ? params.title.trim()
        : source.title;
    const forked: SessionRecord = {
      ...source,
      id,
      ...(title !== undefined ? { title } : {}),
      createdAt: now,
      updatedAt: now,
      status: 'idle',
      isRunning: false,
      isLoading: false,
      hasUnread: false,
      unreadSource: undefined,
      agentMergeUnreadIsBackground: undefined,
      agentMergeUnreadIsCoordination: undefined,
      archivedAt: null,
      pinned: false,
      pinnedOrder: undefined,
      forkedFromSessionId: source.id,
      parentSessionId: source.parentSessionId ?? source.id,
    };
    saveSession(db, forked);
    copySessionMessages(source.id, id);
    const requestId = typeof params.request_id === 'string' ? params.request_id : undefined;
    broadcast({
      type: SESSION_EVENTS.created,
      session_id: id,
      session: forked,
      forked_from_session_id: source.id,
      ...(requestId ? { request_id: requestId } : {}),
    });
    broadcastSessionEvent(id, 'session.created', { forked_from_session_id: source.id });
    notifySessionsChanged();
    return { session_id: id, forked_from_session_id: source.id, session: forked };
  });

  const abortSessionHandler = (params: Record<string, unknown>): AbortSessionResponse => {
    const sessionId = readSessionId(params);
    const cancelled = engine.cancelRun(sessionId);
    const session = loadSession(db, sessionId);
    if (!session) {
      broadcastSessionEvent(sessionId, 'session.aborted');
      return { session_id: sessionId, aborted: true };
    }
    const updated = patchSession(db, session, {
      isRunning: false,
      isLoading: false,
      status: 'interrupted',
      wasInterrupted: true,
      interruptionReason: 'Aborted',
    });
    broadcast({ type: SESSION_EVENTS.updated, session_id: sessionId, session: updated });
    broadcastSessionEvent(sessionId, 'session.aborted');
    return { session_id: sessionId, aborted: true, ...(cancelled ? { was_running: true } : {}) } as AbortSessionResponse;
  };

  register(SESSION_COMMANDS.abortSession, abortSessionHandler);
  register(SESSION_COMMANDS.sessionsAbort, abortSessionHandler);

  register(SESSION_COMMANDS.resumeSession, (params): ResumeSessionResponse => {
    const sessionId = readSessionId(params);
    const requestId = typeof params.request_id === 'string' ? params.request_id : undefined;
    const session = loadSession(db, sessionId);
    if (!session) throw sessionError(`Session not found: ${sessionId}`, 'session_not_found');
    const updated = patchSession(db, session, {
      isLoading: false,
      isRunning: false,
      ...(session.wasInterrupted ? { status: 'idle' as const, wasInterrupted: false, interruptionReason: undefined } : {}),
    });
    broadcast({
      type: SESSION_EVENTS.resumed,
      session_id: sessionId,
      session: updated,
      ...(requestId ? { request_id: requestId } : {}),
    });
    broadcast({ type: SESSION_EVENTS.updated, session_id: sessionId, session: updated });
    return { session_id: sessionId, session: updated, ...(requestId ? { request_id: requestId } : {}) };
  });

  register(SESSION_COMMANDS.setSessionMode, (params): SetSessionModeResponse => {
    const sessionId = readSessionId(params);
    const modeRaw = params.mode ?? params.session_mode;
    const mode = typeof modeRaw === 'string' ? modeRaw.trim() : '';
    if (mode.length === 0) throw sessionError('mode is required', 'invalid_params');
    const session = loadSession(db, sessionId);
    if (!session) throw sessionError(`Session not found: ${sessionId}`, 'session_not_found');
    const updated = patchSession(db, session, { currentMode: mode });
    broadcast({ type: SESSION_EVENTS.modeChanged, session_id: sessionId, mode, session: updated });
    return { session_id: sessionId, mode, session: updated };
  });

  const listMessagesHandler = (params: Record<string, unknown>): SessionMessagesResponse => {
    const sessionId = readSessionId(params);
    return { session_id: sessionId, messages: loadSessionMessages(db, sessionId) };
  };

  register(SESSION_COMMANDS.listSessionMessages, listMessagesHandler);
  register(SESSION_COMMANDS.getSessionMessages, listMessagesHandler);
  register(SESSION_COMMANDS.sessionsListMessages, listMessagesHandler);
  register('list_messages', listMessagesHandler);
  register('get_session_history', listMessagesHandler);

  const updateSessionHandler = (params: Record<string, unknown>): UpdateSessionResponse => {
    const sessionId = readSessionId(params);
    const session = loadSession(db, sessionId);
    if (!session) throw sessionError(`Session not found: ${sessionId}`, 'session_not_found');
    const patch: Partial<SessionRecord> = {};
    if (typeof params.title === 'string' && params.title.trim().length > 0) {
      patch.title = params.title.trim();
      patch.promptDerivedTitle = undefined;
      patch.promptDerivedTitleOrigin = undefined;
    }
    const model = readModelParam(params);
    if (model) {
      patch.model = model;
      patch.modelId = model;
    }
    const workspaceId =
      typeof params.workspace_id === 'string'
        ? params.workspace_id
        : typeof params.workspaceId === 'string'
          ? params.workspaceId
          : undefined;
    if (workspaceId) patch.workspaceId = workspaceId;
    if (typeof params.cwd === 'string') patch.cwd = params.cwd;
    if (typeof params.pinned === 'boolean') patch.pinned = params.pinned;
    if (typeof params.archived === 'boolean') patch.archivedAt = params.archived ? new Date().toISOString() : null;
    const mode = readModeParam(params);
    const updated = applyPreferencePatch(
      session,
      patch,
      readReasoningEffortUpdate(params),
      readContextWindowUpdate(params),
      mode,
    );
    broadcast({ type: SESSION_EVENTS.updated, session_id: sessionId, session: updated });
    if (mode) {
      broadcast({ type: SESSION_EVENTS.modeChanged, session_id: sessionId, mode, session: updated });
    }
    if (patch.title) {
      broadcast({ type: SESSION_EVENTS.titleUpdated, session_id: sessionId, title: patch.title });
      broadcastSessionEvent(sessionId, 'session.title_changed', { title: patch.title });
    }
    if (patch.title || typeof params.cwd === 'string') {
      broadcast({
        type: SESSION_EVENTS.metadataUpdated,
        session_id: sessionId,
        ...(patch.title ? { title: patch.title } : {}),
        updated_at: updated.updatedAt,
      });
    }
    if (typeof params.cwd === 'string') {
      broadcast({ type: SESSION_EVENTS.workingDirectoryChanged, session_id: sessionId, cwd: patch.cwd });
    }
    return { session_id: sessionId, session: updated };
  };

  register(SESSION_COMMANDS.updateSession, updateSessionHandler);
  register(SESSION_COMMANDS.sessionsUpdate, updateSessionHandler);

  register(SESSION_COMMANDS.setSessionPreferences, (params): SetSessionPreferencesResponse => {
    const sessionId = readSessionId(params);
    const session = loadSession(db, sessionId);
    if (!session) throw sessionError(`Session not found: ${sessionId}`, 'session_not_found');
    const patch: Partial<SessionRecord> = {};
    const model = readModelParam(params);
    if (model) {
      patch.model = model;
      patch.modelId = model;
    }
    const mode = readModeParam(params);
    const updated = applyPreferencePatch(
      session,
      patch,
      readReasoningEffortUpdate(params),
      readContextWindowUpdate(params),
      mode,
    );
    broadcast({ type: SESSION_EVENTS.updated, session_id: sessionId, session: updated });
    if (mode) {
      broadcast({ type: SESSION_EVENTS.modeChanged, session_id: sessionId, mode, session: updated });
    }
    return { session_id: sessionId, session: updated };
  });

  const sendMessageHandler = (params: Record<string, unknown>): SendMessageResponse => {
    const sessionId = readSessionId(params);
    const session = loadSession(db, sessionId);
    if (!session) throw sessionError(`Session not found: ${sessionId}`, 'session_not_found');
    const text = readText(params);
    if (!text) throw sessionError('Message text is required', 'invalid_params');
    const requestedModel = readModelParam(params) ?? session.modelId ?? session.model;
    let resolved: ReturnType<typeof resolveModelSelection>;
    try {
      resolved = resolveModelSelection(db, requestedModel);
    } catch (error) {
      throw sessionError(error instanceof Error ? error.message : NO_MODEL_PROVIDER_MESSAGE, 'invalid_model');
    }
    if (!resolved) throw sessionError(NO_MODEL_PROVIDER_MESSAGE, 'no_model_provider');

    const workspaceId =
      typeof params.workspace_id === 'string'
        ? params.workspace_id
        : typeof params.workspaceId === 'string'
          ? params.workspaceId
          : session.workspaceId;
    const attachments = Array.isArray(params.attachments) && params.attachments.length > 0 ? params.attachments : undefined;
    const title =
      session.title && session.title.trim().length > 0 ? session.title : deriveTitleFromText(text);
    const effortUpdate = readReasoningEffortUpdate(params);
    const contextUpdate = readContextWindowUpdate(params);
    const reasoningEffort = effortUpdate.present ? effortUpdate.value : session.reasoningEffort;
    const contextWindow = contextUpdate.present
      ? contextUpdate.value === undefined
        ? null
        : contextUpdate.value
      : session.contextWindow ?? null;

    clearTrailingErrorMessages(sessionId);
    const result = engine.startRun(sessionId, text, {
      modelId: resolved.modelId,
      ...(reasoningEffort ? { reasoningEffort } : {}),
      ...(typeof contextWindow === 'number' ? { contextWindow } : {}),
      ...(attachments ? { attachments } : {}),
      ...(workspaceId ? { workspaceId } : {}),
    });
    const latest = loadSession(db, sessionId);
    if (latest) {
      const needsTitle = !(latest.title && latest.title.trim().length > 0);
      const patch: Partial<SessionRecord> = {
        ...(needsTitle ? { title } : {}),
        model: resolved.modelId,
        modelId: resolved.modelId,
        lastMessagePreview: text.slice(0, 140),
      };
      if (effortUpdate.present) patch.reasoningEffort = effortUpdate.value;
      if (contextUpdate.present) patch.contextWindow = contextWindow;
      const persisted = patchSession(db, latest, patch);
      if (effortUpdate.present && effortUpdate.value === undefined) {
        delete persisted.reasoningEffort;
        saveSession(db, persisted);
      }
      if (needsTitle) broadcastSessionEvent(sessionId, 'session.title_changed', { title });
      broadcast({ type: SESSION_EVENTS.updated, session_id: sessionId, session: persisted });
    }
    return {
      session_id: sessionId,
      run_id: result.runId,
      user_message_id: result.userMessageId,
      assistant_message_id: result.assistantMessageId,
      model_id: resolved.modelId,
      model: resolved.modelId,
      status: 'running',
    };
  };

  register(SESSION_COMMANDS.sendMessage, sendMessageHandler);
  register(SESSION_COMMANDS.sessionsSendMessage, sendMessageHandler);

  register(SESSION_COMMANDS.editMessage, (params): EditSessionMessageResponse => {
    const sessionId = readSessionId(params);
    const session = loadSession(db, sessionId);
    if (!session) throw sessionError(`Session not found: ${sessionId}`, 'session_not_found');
    const messageIdRaw = params.message_id ?? params.messageId;
    const messageId = typeof messageIdRaw === 'string' ? messageIdRaw.trim() : '';
    if (!messageId) throw sessionError('message_id is required', 'invalid_params');
    const textRaw = params.text ?? params.content ?? params.message;
    const text = typeof textRaw === 'string' ? textRaw.trim() : '';
    if (!text) throw sessionError('Message text is required', 'invalid_params');

    engine.cancelRun(sessionId);
    const messages = loadSessionMessages(db, sessionId);
    const targetIndex = messages.findIndex((message) => message.id === messageId);
    if (targetIndex < 0) throw sessionError(`Message not found: ${messageId}`, 'message_not_found');
    const target = messages[targetIndex];
    if (target.role !== 'user') throw sessionError('Only user messages can be edited', 'invalid_message');

    const trailing = messages.slice(targetIndex + 1);
    const revertCode = params.revertCode === true || params.revert_code === true;
    const workspaceInfo = readWorkspaceInfo(db, session.workspaceId);
    const workspacePath = workspaceInfo?.path && existsSync(workspaceInfo.path) ? workspaceInfo.path : undefined;
    const targets =
      trailing.length > 0
        ? collectRevertTargets(trailing, {
            ...(workspacePath ? { workspacePath } : {}),
            sessionCwd: session.cwd,
          })
        : [];
    const revertibleFiles = targets.map((target) => ({ path: target.path }));
    let revertedFiles: RevertedFile[] = [];
    let warnings: string[] = [];
    if (revertCode && targets.length > 0) {
      const outcome = revertSessionFiles(targets);
      revertedFiles = outcome.revertedFiles;
      warnings = outcome.warnings;
    }
    stashPendingRevert(db, sessionId, revertCode ? [] : targets);

    const trailingIds = new Set(trailing.map((message) => message.id));
    const deleteMessageRecord = db.prepare('DELETE FROM records WHERE collection = ? AND id = ?');
    for (const collection of MESSAGE_COLLECTIONS) {
      for (const raw of listRecords<Record<string, unknown>>(db, collection)) {
        if (!isRecord(raw)) continue;
        const rawSessionId = raw.sessionId ?? raw.session_id;
        if (rawSessionId !== sessionId) continue;
        const rawId = raw.id ?? raw.messageId ?? raw.message_id ?? raw.toolCallId ?? raw.tool_call_id;
        if (typeof rawId !== 'string' || !trailingIds.has(rawId)) continue;
        deleteMessageRecord.run(collection, rawId);
      }
    }

    const updatedMessage: SessionMessageRecord = { ...target, content: text };
    upsertRecord(db, 'messages', target.id, updatedMessage);
    deleteMessageRecord.run('session_messages', target.id);

    const restartRequested = params.restart !== false;
    let run: ReturnType<typeof engine.startRun> | undefined;
    if (restartRequested) {
      const requestedModel = readModelParam(params) ?? session.modelId ?? session.model;
      let resolved: ReturnType<typeof resolveModelSelection>;
      try {
        resolved = resolveModelSelection(db, requestedModel);
      } catch (error) {
        throw sessionError(error instanceof Error ? error.message : NO_MODEL_PROVIDER_MESSAGE, 'invalid_model');
      }
      if (!resolved) throw sessionError(NO_MODEL_PROVIDER_MESSAGE, 'no_model_provider');
      run = engine.startRun(sessionId, text, {
        modelId: resolved.modelId,
        userMessageId: target.id,
        ...(typeof session.reasoningEffort === 'string' ? { reasoningEffort: session.reasoningEffort } : {}),
        ...(typeof session.contextWindow === 'number' ? { contextWindow: session.contextWindow } : {}),
        ...(session.workspaceId ? { workspaceId: session.workspaceId } : {}),
      });
    }

    const latest = loadSession(db, sessionId) ?? session;
    const persisted = patchSession(db, latest, {
      lastMessagePreview: text.slice(0, 140),
      ...(restartRequested ? { status: 'working', isRunning: true, isLoading: false } : { status: 'idle', isRunning: false, isLoading: false }),
    });
    broadcast({ type: SESSION_EVENTS.updated, session_id: sessionId, session: persisted });
    broadcastSessionEvent(sessionId, 'session.message_edited', { message_id: target.id });
    notifySessionsChanged();
    return {
      session_id: sessionId,
      message_id: target.id,
      text,
      session: enrichSessionWithWorkspace(db, persisted),
      removed_message_ids: trailing.map((message) => message.id),
      reverted_files: revertedFiles,
      revertible_files: revertibleFiles,
      warnings,
      restarted: run !== undefined,
      ...(run ? { run_id: run.runId, user_message_id: run.userMessageId, assistant_message_id: run.assistantMessageId } : {}),
    };
  });

  register(SESSION_COMMANDS.revertMessageFiles, (params): RevertSessionFilesResponse => {
    const sessionId = readSessionId(params);
    const session = loadSession(db, sessionId);
    if (!session) throw sessionError(`Session not found: ${sessionId}`, 'session_not_found');
    const messages = loadSessionMessages(db, sessionId);
    const messageIdRaw = params.message_id ?? params.messageId;
    const messageId = typeof messageIdRaw === 'string' ? messageIdRaw.trim() : '';
    const requestedRaw = params.files ?? params.paths;
    const requested = Array.isArray(requestedRaw)
      ? requestedRaw.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0).map((entry) => entry.trim())
      : [];
    if (!Array.isArray(requestedRaw) || requested.length === 0) {
      throw sessionError('files is required', 'invalid_params');
    }
    const workspaceInfo = readWorkspaceInfo(db, session.workspaceId);
    const workspacePath = workspaceInfo?.path && existsSync(workspaceInfo.path) ? workspaceInfo.path : undefined;
    const scope = (() => {
      if (!messageId) return messages;
      const targetIndex = messages.findIndex((message) => message.id === messageId);
      if (targetIndex < 0) throw sessionError(`Message not found: ${messageId}`, 'message_not_found');
      return messages.slice(targetIndex + 1);
    })();
    const messageTargets = collectRevertTargets(scope, {
      ...(workspacePath ? { workspacePath } : {}),
      sessionCwd: session.cwd,
    });
    const pending = readPendingRevert(db)[sessionId] ?? [];
    const targets = messageTargets.length > 0 ? messageTargets : pending;
    const normalizePath = (value: string): string => value.replace(/\\/g, '/').replace(/^\.\//, '');
    const selected = new Set(requested.map(normalizePath));
    const filtered = targets.filter((target) => selected.has(normalizePath(target.path)));
    const outcome = revertSessionFiles(filtered);
    const matched = new Set(filtered.map((target) => normalizePath(target.path)));
    const warnings = [...outcome.warnings];
    for (const path of requested) {
      if (!matched.has(normalizePath(path))) warnings.push(`${path}: no file operation recorded`);
    }
    if (messageTargets.length === 0 && pending.length > 0) {
      const remaining = pending.filter((target) => !matched.has(normalizePath(target.path)));
      stashPendingRevert(db, sessionId, remaining);
    }
    return { session_id: sessionId, reverted_files: outcome.revertedFiles, warnings };
  });

  const modelsHandler = (): SessionsModelsResponse => {
    const catalog = modelCatalog();
    return { models: catalog.models, active_model: catalog.activeModel ?? defaultModelId(db) };
  };
  register(SESSION_COMMANDS.sessionsModels, modelsHandler);
  const activeModelHandler = (): { model_id: string | null } => ({
    model_id: readActiveModelId(db) ?? defaultModelId(db),
  });
  register(SESSION_COMMANDS.sessionsActiveModel, activeModelHandler);

  register(SESSION_COMMANDS.sessionsList, (params) => listHandler(params));
  register(SESSION_COMMANDS.sessionsGet, (params): GetSessionResponse => {
    const sessionId = readSessionId(params);
    const session = loadSession(db, sessionId);
    if (!session) return { session: null };
    return { session: sessionWithReadState(session, readReadStates(db)) };
  });

  register(SESSION_COMMANDS.getSessionReadStates, (params, ctx): SessionReadStatesResponse => {
    const sessions = loadSessions(db);
    const states = readStatesList(db, sessions);
    const requestId = readRequestId(params);
    if (requestId) ctx.send({ type: SESSION_EVENTS.readStates, request_id: requestId, states });
    return { states };
  });

  register(SESSION_COMMANDS.setSessionReadState, (params, ctx): SetSessionReadStateResponse => {
    const sessionId = readSessionId(params);
    const isRead = params.is_read === true || params.isRead === true || params.read === true;
    const states = readReadStates(db);
    const state: SessionReadState = {
      session_id: sessionId,
      is_read: isRead,
      host_id: typeof params.host_id === 'string' ? params.host_id : 'local',
      updated_at: new Date().toISOString(),
    };
    states[sessionId] = state;
    writeReadStates(db, states);

    const session = loadSession(db, sessionId);
    if (session) {
      const patch: Partial<SessionRecord> = { hasUnread: !isRead };
      if (isRead) {
        patch.unreadSource = undefined;
        patch.agentMergeUnreadIsBackground = undefined;
        patch.agentMergeUnreadIsCoordination = undefined;
        if (session.status === 'completed' || session.status === 'agent-merge-updates') patch.status = 'idle';
      }
      saveSession(db, { ...session, ...patch });
    }

    const requestId = readRequestId(params);
    broadcast({ type: SESSION_EVENTS.readStateSet, session_id: sessionId, is_read: isRead });
    if (requestId) {
      ctx.send({
        type: SESSION_EVENTS.readStateSet,
        session_id: sessionId,
        request_id: requestId,
        is_read: isRead,
      });
    }
    return { session_id: sessionId, is_read: isRead };
  });

  register(SESSION_COMMANDS.setSessionReadStates, (params): SetSessionReadStatesResponse => {
    const rawStates = Array.isArray(params.states) ? params.states : [];
    const states = readReadStates(db);
    const updated: SessionReadState[] = [];
    for (const entry of rawStates) {
      if (!isRecord(entry)) continue;
      const sessionId = typeof entry.session_id === 'string' ? entry.session_id : typeof entry.sessionId === 'string' ? entry.sessionId : '';
      if (!sessionId) continue;
      const isRead = entry.is_read === true || entry.isRead === true;
      const state: SessionReadState = {
        session_id: sessionId,
        is_read: isRead,
        host_id: typeof entry.host_id === 'string' ? entry.host_id : 'local',
        updated_at: new Date().toISOString(),
      };
      states[sessionId] = state;
      updated.push(state);
      const session = loadSession(db, sessionId);
      if (session) saveSession(db, { ...session, hasUnread: !isRead });
    }
    writeReadStates(db, states);
    for (const state of updated) {
      broadcast({ type: SESSION_EVENTS.readStateSet, session_id: state.session_id, is_read: state.is_read });
    }
    return { states: updated };
  });

  register(SESSION_COMMANDS.setSessionReadVisibility, (params): { session_ids: string[]; republished: boolean } => {
    const rawIds = Array.isArray(params.session_ids) ? params.session_ids : [];
    const sessionIds = rawIds.filter((id): id is string => typeof id === 'string' && id.length > 0);
    writeKv(db, SESSION_READ_VISIBILITY_KV_KEY, sessionIds);
    return { session_ids: sessionIds, republished: params.republished === true };
  });

  register(SESSION_COMMANDS.setSessionPinned, (params): { session_id: string; pinned: boolean; session: SessionRecord | null } => {
    const sessionId = readSessionId(params);
    const session = loadSession(db, sessionId);
    const pinned = params.pinned !== false;
    if (!session) {
      broadcastSessionEvent(sessionId, pinned ? 'session.pinned' : 'session.unpinned');
      return { session_id: sessionId, pinned, session: null };
    }
    const updated = patchSession(db, session, { pinned });
    broadcast({ type: SESSION_EVENTS.updated, session_id: sessionId, session: updated });
    return { session_id: sessionId, pinned, session: updated };
  });

  register(SESSION_COMMANDS.markAllSessionsRead, (): SessionReadStatesResponse => {
    const sessions = loadSessions(db);
    const states = readReadStates(db);
    const now = new Date().toISOString();
    for (const session of sessions) {
      states[session.id] = { session_id: session.id, is_read: true, host_id: 'local', updated_at: now };
      if (session.hasUnread || session.status === 'completed' || session.status === 'agent-merge-updates') {
        saveSession(db, { ...session, hasUnread: false, status: session.status === 'completed' || session.status === 'agent-merge-updates' ? 'idle' : session.status });
      }
    }
    writeReadStates(db, states);
    broadcast({ type: SESSION_EVENTS.readStates, states: sessions.map((session) => states[session.id]) });
    return { states: sessions.map((session) => states[session.id]) };
  });

}
