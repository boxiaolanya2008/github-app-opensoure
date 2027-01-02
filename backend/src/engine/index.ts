import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { buildSystemPrompt, promptModeForSessionType } from '../../../shared/src/domain/prompts';
import { collectModelAttachments } from '../../../shared/src/domain/llm';
import {
  NO_MODEL_PROVIDER_MESSAGE,
  classifyFileToolOperation,
  isRecord,
  type SessionFileSnapshot,
} from '../../../shared/src/domain/sessions';
import { getRecord, listRecords, upsertRecord } from '../db';
import {
  defaultModelId,
  listModelOptions,
  resolveModelForRun,
  resolveModelSelection,
  streamChat,
  type ChatTurnMessage,
  type ChatUsage,
  type LlmToolDefinition,
  type ResolvedModel,
  type StreamChatResult,
  type ToolCallSpec,
} from './llmClient';
import {
  buildMessageCompletedEvent,
  buildMessageDeltaEvent,
  buildModelChangeEvent,
  buildPlanUpdatedEvent,
  buildReasoningDeltaEvent,
  buildReasoningEvent,
  buildSessionAbortEvent,
  buildSessionErrorEvent,
  buildSessionIdleEvent,
  buildTodosChangedEvent,
  buildToolCallDeltaEvent,
  buildToolCompleteEvent,
  buildToolStartEvent,
  buildToolUpdateEvent,
  buildTurnEndEvent,
  buildTurnStartEvent,
  buildUsageEvent,
  buildUserMessageEvent,
  createSessionEventEnvelope,
  type TurnContext,
} from './sessionEvents';
import {
  executeFallbackTool,
  FALLBACK_TOOL_DEFINITIONS,
  type SwarmToolScope,
  type ToolContext,
  type ToolResult,
} from './toolsFallback';
import {
  executeSwarmTool,
  isSwarmToolName,
  setSwarmToolHandler,
  type SWARM_TOOL_EXECUTOR,
  type SwarmToolHandler,
} from './swarmTools';

export { setSwarmToolHandler };
export type { SWARM_TOOL_EXECUTOR, SwarmToolHandler };

export interface AgentModelInfo {
  id: string;
  name: string;
  provider: string;
  description: string;
}

export type AgentRunPhase = 'start' | 'completed' | 'failed' | 'aborted';

export interface AgentRunStateChange {
  sessionId: string;
  runId: string;
  phase: AgentRunPhase;
  modelId?: string;
  error?: string;
}

export interface AgentEngineDeps {
  db: DatabaseSync;
  broadcast: (payload: unknown) => void;
  onRunStateChange?: (change: AgentRunStateChange) => void;
  swarmHandler?: SwarmToolHandler | SWARM_TOOL_EXECUTOR | null;
  swarmScope?: (sessionId: string) => SwarmToolScope | undefined;
}

export interface StartRunOptions {
  modelId?: string;
  attachments?: unknown[];
  workspaceId?: string;
  workspacePath?: string;
  userMessageId?: string;
  [key: string]: unknown;
}

export interface RunStartResult {
  runId: string;
  sessionId: string;
  userMessageId: string;
  assistantMessageId: string;
  modelId: string;
}

export interface AgentEngine {
  startRun(sessionId: string, userText: string, options?: StartRunOptions): RunStartResult;
  cancelRun(sessionId: string): boolean;
  isRunning(sessionId: string): boolean;
  listModels(): AgentModelInfo[];
  updatePlan(sessionId: string, plan: unknown, options?: { turnId?: string }): boolean;
  setTodos(sessionId: string, todos: unknown[], options?: { turnId?: string }): boolean;
  dispose(): void;
}

export class AgentEngineError extends Error {
  readonly code: string;

  constructor(message: string, code = 'bad_request') {
    super(message);
    this.name = 'AgentEngineError';
    this.code = code;
  }
}

export const DEFAULT_AGENT_MODEL = '';
export const AGENT_MODELS: readonly AgentModelInfo[] = [];

export type { ChatEventType } from '../../../shared/src/domain/sessions';
export type EventChannel = 'message' | 'delta' | 'status';

export type LegacyEventType =
  | 'user.message'
  | 'assistant.turn_start'
  | 'assistant.tool_call_delta'
  | 'tool.execution_start'
  | 'tool.execution_update'
  | 'tool.execution_complete'
  | 'assistant.message_delta'
  | 'assistant.message'
  | 'assistant.reasoning_delta'
  | 'assistant.reasoning'
  | 'session.abort'
  | 'session.error'
  | 'session.idle'
  | 'session.model_change'
  | 'session.plan_changed'
  | 'session.todos_changed'
  | 'assistant.usage';

export type MessageRole = 'user' | 'assistant' | 'tool' | 'system';
export type MessageKind = 'text' | 'tool_call' | 'error' | 'thought';

export interface StoredMessage {
  id: string;
  sessionId: string;
  role: MessageRole;
  content: string;
  kind: MessageKind;
  toolName?: string;
  toolCallId?: string;
  arguments?: unknown;
  result?: unknown;
  success?: boolean;
  status?: 'streaming' | 'complete' | 'interrupted' | 'cancelled' | 'error' | 'running' | 'failed';
  modelId?: string;
  attachments?: unknown[];
  fileSnapshots?: SessionFileSnapshot[];
  createdAt: string;
}

interface ActiveRun {
  runId: string;
  sessionId: string;
  turnId: string;
  startedAt: number;
  previousModelId?: string;
  modelId: string;
  modelName?: string;
  userMessageId: string;
  assistantMessageId: string;
  assistantMessageIdUsed: boolean;
  userText: string;
  options: StartRunOptions;
  cancelled: boolean;
  finished: boolean;
  abortController: AbortController;
  pendingMessages: Map<string, StoredMessage>;
  pendingToolMessages: Map<string, StoredMessage>;
}

const MESSAGE_COLLECTION = 'messages';
const SESSION_COLLECTION = 'sessions';
const WORKSPACE_COLLECTION = 'workspaces';
const HISTORY_MESSAGE_LIMIT = 40;
export const MAX_FILE_SNAPSHOT_BYTES = 512 * 1024;

function captureFileSnapshot(
  workspacePath: string | undefined,
  toolName: string,
  args: Record<string, unknown>,
  capturedAt: string,
): SessionFileSnapshot | null {
  const operation = classifyFileToolOperation(toolName, args);
  if (!operation) return null;
  const root = workspacePath ? resolve(workspacePath) : resolve('.');
  const target = isAbsolute(operation.path) ? resolve(operation.path) : resolve(root, operation.path);
  const relPath = relative(root, target).split('\\').join('/');
  const base = { path: relPath || operation.path, root, capturedAt };
  if (!existsSync(target)) return { ...base, existed: false };
  try {
    const stats = statSync(target);
    if (!stats.isFile()) return { ...base, existed: false };
    if (stats.size > MAX_FILE_SNAPSHOT_BYTES) return { ...base, existed: true, size: stats.size, truncated: true };
    const content = readFileSync(target, 'utf8');
    return { ...base, existed: true, size: stats.size, content };
  } catch {
    return null;
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function errorText(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  const text = String(error ?? '').trim();
  return text.length > 0 ? text : 'Request failed';
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && (error.name === 'AbortError' || /aborted/i.test(error.message)))
  );
}

function loadWorkspaceContext(
  db: DatabaseSync,
  sessionId: string,
  options: StartRunOptions,
): { workspacePath?: string; workspaceId?: string; sessionType?: string } {
  const session = getRecord<Record<string, unknown>>(db, SESSION_COLLECTION, sessionId);
  const sessionType = session && typeof session.sessionType === 'string' ? session.sessionType : undefined;
  const workspaceId =
    isNonEmptyString(options.workspaceId) && typeof options.workspaceId === 'string'
      ? options.workspaceId
      : session && typeof session.workspaceId === 'string'
        ? session.workspaceId
        : undefined;
  let workspacePath: string | undefined;
  if (isNonEmptyString(options.workspacePath) && existsSync(options.workspacePath)) workspacePath = options.workspacePath;
  if (!workspacePath && workspaceId) {
    const workspace = getRecord<Record<string, unknown>>(db, WORKSPACE_COLLECTION, workspaceId);
    const path = workspace && typeof workspace.path === 'string' ? workspace.path : undefined;
    if (path && existsSync(path)) workspacePath = path;
  }
  if (!workspacePath) {
    const cwd = session && typeof session.cwd === 'string' ? session.cwd : undefined;
    if (cwd && existsSync(cwd)) {
      try {
        if (statSync(cwd).isDirectory()) workspacePath = cwd;
      } catch {
        // cwd disappeared between checks
      }
    }
  }
  return {
    ...(workspacePath ? { workspacePath } : {}),
    ...(workspaceId ? { workspaceId } : {}),
    ...(sessionType ? { sessionType } : {}),
  };
}

function loadHistory(db: DatabaseSync, sessionId: string): StoredMessage[] {
  const rows = listRecords<StoredMessage>(db, MESSAGE_COLLECTION)
    .filter((message) => message && message.sessionId === sessionId)
    .filter((message) => typeof message.content === 'string');
  return rows.sort((left, right) => {
    const byTime = (left.createdAt ?? '').localeCompare(right.createdAt ?? '');
    return byTime !== 0 ? byTime : left.id.localeCompare(right.id);
  });
}

export function buildTurnMessages(history: StoredMessage[], systemPrompt: string): ChatTurnMessage[] {
  const turns: ChatTurnMessage[] = [];
  for (const message of history) {
    if (message.role === 'user') {
      const { images, fallbackText } = collectModelAttachments(message.attachments);
      const content = fallbackText
        ? message.content.trim().length > 0
          ? `${message.content}\n\n${fallbackText}`
          : fallbackText
        : message.content;
      if (content.trim().length > 0 || images.length > 0) {
        turns.push({ role: 'user', content, ...(images.length > 0 ? { images } : {}) });
      }
    } else if (
      message.role === 'assistant' &&
      message.kind === 'text' &&
      message.status !== 'error' &&
      message.content.trim().length > 0
    ) {
      turns.push({ role: 'assistant', content: message.content });
    }
  }
  const limited = turns.slice(-HISTORY_MESSAGE_LIMIT);
  return [{ role: 'system', content: systemPrompt }, ...limited];
}

type DynamicModule = Record<string, unknown>;
let toolsModulePromise: Promise<DynamicModule | null> | null = null;

async function loadToolsModule(): Promise<DynamicModule | null> {
  if (toolsModulePromise) return toolsModulePromise;
  toolsModulePromise = (async () => {
    try {
      const specifier = new URL('../agent/tools.ts', import.meta.url).href;
      const loaded: unknown = await import(specifier);
      return typeof loaded === 'object' && loaded !== null ? (loaded as DynamicModule) : null;
    } catch {
      return null;
    }
  })();
  return toolsModulePromise;
}

function normalizeToolDefinitions(raw: unknown): LlmToolDefinition[] {
  let entries: unknown = raw;
  if (entries && typeof entries === 'object' && !Array.isArray(entries)) {
    const record = entries as Record<string, unknown>;
    entries = record.openai ?? record.definitions ?? record.tools ?? null;
  }
  if (!Array.isArray(entries)) return [];
  const definitions: LlmToolDefinition[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const fn = record.function && typeof record.function === 'object' ? (record.function as Record<string, unknown>) : record;
    const name = typeof fn.name === 'string' ? fn.name : '';
    if (!name) continue;
    const description = typeof fn.description === 'string' ? fn.description : '';
    const parametersRaw = fn.parameters ?? fn.input_schema ?? fn.inputSchema;
    const parameters =
      parametersRaw && typeof parametersRaw === 'object' && !Array.isArray(parametersRaw)
        ? (parametersRaw as Record<string, unknown>)
        : { type: 'object', properties: {} };
    definitions.push({ name, description, parameters });
  }
  return definitions;
}

type ToolExecutor = (name: string, args: Record<string, unknown>, ctx: ToolContext) => unknown;

function normalizeToolResult(raw: unknown): ToolResult {
  if (raw === undefined || raw === null) return { ok: false, error: 'Tool returned no result' };
  if (typeof raw === 'string') return { ok: true, content: raw };
  if (typeof raw !== 'object') return { ok: true, content: String(raw) };
  const record = raw as Record<string, unknown>;
  const error = typeof record.error === 'string' && record.error.length > 0 ? record.error : undefined;
  const ok = record.ok === false || record.success === false || error !== undefined ? false : true;
  const metadata =
    record.metadata && typeof record.metadata === 'object' && !Array.isArray(record.metadata)
      ? (record.metadata as Record<string, unknown>)
      : undefined;
  let content: string | undefined;
  if (typeof record.content === 'string') content = record.content;
  else if (typeof record.result === 'string') content = record.result;
  else if (typeof record.output === 'string') content = record.output;
  else if (record.result !== undefined) {
    try {
      content = JSON.stringify(record.result);
    } catch {
      content = String(record.result);
    }
  }
  const withMetadata = metadata ? { metadata } : {};
  if (ok) return { ok: true, content: content ?? '', ...withMetadata };
  return { ok: false, error: error ?? content ?? 'Tool execution failed', ...(content !== undefined ? { content } : {}), ...withMetadata };
}

async function resolveTooling(): Promise<{ definitions: LlmToolDefinition[]; execute: (name: string, args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult> }> {
  const module = await loadToolsModule();
  const definitions = normalizeToolDefinitions(module?.TOOL_DEFINITIONS ?? module?.toolDefinitions);
  const externalExecutor = module?.executeTool;
  const executor: ToolExecutor =
    typeof externalExecutor === 'function' ? (externalExecutor as ToolExecutor) : (executeFallbackTool as ToolExecutor);
  return {
    definitions: definitions.length > 0 ? definitions : FALLBACK_TOOL_DEFINITIONS,
    execute: async (name, args, ctx) => {
      try {
        if (isSwarmToolName(name)) {
          return normalizeToolResult(await executeSwarmTool(name, args, ctx));
        }
        return normalizeToolResult(await executor(name, args, ctx));
      } catch (error) {
        return { ok: false, error: errorText(error) };
      }
    },
  };
}

function readUsageNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function accumulateSessionTokenUsage(db: DatabaseSync, sessionId: string, usage: ChatUsage): void {
  const session = getRecord<Record<string, unknown>>(db, SESSION_COLLECTION, sessionId);
  if (!session) return;
  const current = isRecord(session.tokenUsage) ? session.tokenUsage : {};
  const cachedDelta =
    typeof usage.cachedTokens === 'number' ? usage.cachedTokens : readUsageNumber(usage.cacheReadTokens);
  const next = {
    totalInputTokens: readUsageNumber(current.totalInputTokens) + readUsageNumber(usage.inputTokens),
    totalOutputTokens: readUsageNumber(current.totalOutputTokens) + readUsageNumber(usage.outputTokens),
    totalCachedTokens: readUsageNumber(current.totalCachedTokens) + cachedDelta,
    totalCacheReadTokens: readUsageNumber(current.totalCacheReadTokens) + readUsageNumber(usage.cacheReadTokens),
    totalCacheWriteTokens: readUsageNumber(current.totalCacheWriteTokens) + readUsageNumber(usage.cacheWriteTokens),
    totalReasoningTokens: readUsageNumber(current.totalReasoningTokens) + readUsageNumber(usage.reasoningTokens),
  };
  upsertRecord(db, SESSION_COLLECTION, sessionId, { ...session, tokenUsage: next });
}

export function createAgentEngine(deps: AgentEngineDeps): AgentEngine {
  const { db, broadcast, onRunStateChange } = deps;
  const activeRuns = new Map<string, ActiveRun>();
  let disposed = false;
  let lastTimestamp = 0;

  const nowIso = (): string => {
    const current = Date.now();
    const next = current > lastTimestamp ? current : lastTimestamp + 1;
    lastTimestamp = next;
    return new Date(next).toISOString();
  };

  const persistMessage = (message: StoredMessage): void => {
    upsertRecord(db, MESSAGE_COLLECTION, message.id, message);
  };

  const emitEnvelope = (envelope: ReturnType<typeof createSessionEventEnvelope>): void => {
    broadcast(envelope);
  };

  const turnContext = (run: ActiveRun, timestamp: string): TurnContext => ({
    sessionId: run.sessionId,
    turnId: run.turnId,
    timestamp,
  });

  const turnDurationMs = (run: ActiveRun): number => Math.max(0, Date.now() - run.startedAt);

  const notifyState = (run: ActiveRun, phase: AgentRunPhase, error?: string): void => {
    try {
      onRunStateChange?.({
        sessionId: run.sessionId,
        runId: run.runId,
        phase,
        ...(run.modelId ? { modelId: run.modelId } : {}),
        ...(error ? { error } : {}),
      });
    } catch {
      // Session state observers must not interrupt the event stream.
    }
  };

  const releaseRun = (run: ActiveRun): void => {
    run.finished = true;
    if (activeRuns.get(run.sessionId) === run) activeRuns.delete(run.sessionId);
  };

  const failRun = (run: ActiveRun, error: unknown, code = 'engine_error', errorType = 'engine'): void => {
    if (run.finished) return;
    releaseRun(run);
    const message = errorText(error);
    for (const pending of run.pendingMessages.values()) {
      if (pending.status === 'streaming') {
        pending.status = pending.content.length > 0 ? 'complete' : 'error';
        persistMessage(pending);
      }
    }
    run.pendingMessages.clear();
    for (const pending of run.pendingToolMessages.values()) {
      pending.status = 'failed';
      pending.success = false;
      pending.result = { content: message, error: message };
      persistMessage(pending);
    }
    run.pendingToolMessages.clear();
    const errorMessageId = run.assistantMessageIdUsed ? `msg_${randomUUID()}` : run.assistantMessageId;
    const errorMessage: StoredMessage = {
      id: errorMessageId,
      sessionId: run.sessionId,
      role: 'assistant',
      content: message,
      kind: 'error',
      status: 'error',
      ...(run.modelId ? { modelId: run.modelId } : {}),
      createdAt: nowIso(),
    };
    try {
      persistMessage(errorMessage);
    } catch {
      // Persistence failures must not hide the original error event.
    }
    const retryable = errorType === 'model_call' && code !== 'no_model_provider' && code !== 'invalid_model';
    emitEnvelope(
      buildSessionErrorEvent(turnContext(run, nowIso()), {
        errorType,
        code,
        message,
        retryable,
      }),
    );
    emitEnvelope(buildSessionIdleEvent(turnContext(run, nowIso()), { failed: true }));
    notifyState(run, 'failed', message);
  };

  const abortRun = (run: ActiveRun, reason: string): void => {
    if (run.finished) return;
    releaseRun(run);
    try {
      run.abortController.abort();
    } catch {
      // AbortController is single-use and never throws in Node, but keep the stream teardown safe.
    }
    try {
      for (const pending of run.pendingMessages.values()) {
        if (pending.status === 'streaming') {
          pending.status = pending.content.length > 0 ? 'interrupted' : 'cancelled';
          persistMessage(pending);
        }
      }
      run.pendingMessages.clear();
      for (const pending of run.pendingToolMessages.values()) {
        pending.status = 'cancelled';
        persistMessage(pending);
      }
      run.pendingToolMessages.clear();
    } catch {
      // Aborting must still emit lifecycle events even if SQLite is unavailable.
    }
    emitEnvelope(
      buildSessionAbortEvent(turnContext(run, nowIso()), {
        reason,
        durationMs: turnDurationMs(run),
      }),
    );
    emitEnvelope(buildSessionIdleEvent(turnContext(run, nowIso()), { interrupted: true }));
    notifyState(run, 'aborted');
  };

  const executeRun = async (run: ActiveRun): Promise<void> => {
    try {
      const requestedModel = isNonEmptyString(run.options.modelId) ? run.options.modelId : undefined;
      let resolved: ResolvedModel | null;
      try {
        resolved = await resolveModelForRun(db, requestedModel);
      } catch (error) {
        failRun(run, error, 'invalid_model');
        return;
      }
      if (disposed || run.cancelled || run.finished) return;
      if (!resolved) {
        failRun(run, new AgentEngineError(NO_MODEL_PROVIDER_MESSAGE, 'no_model_provider'), 'no_model_provider', 'model_call');
        return;
      }
      run.modelId = resolved.modelId;
      run.modelName = resolved.provider.name;

      if (
        isNonEmptyString(run.previousModelId) &&
        run.previousModelId !== resolved.modelId &&
        run.previousModelId !== resolved.model
      ) {
        emitEnvelope(
          buildModelChangeEvent(turnContext(run, nowIso()), {
            previousModel: run.previousModelId,
            newModel: resolved.modelId,
            modelId: resolved.modelId,
          }),
        );
      }

      emitEnvelope(
        buildTurnStartEvent(turnContext(run, nowIso()), {
          runId: run.runId,
          modelId: run.modelId,
          modelName: run.modelName,
        }),
      );

      const workspace = loadWorkspaceContext(db, run.sessionId, run.options);
      const history = loadHistory(db, run.sessionId);
      const tooling = await resolveTooling();
      const swarmScope = deps.swarmScope?.(run.sessionId);
      const swarmRole = swarmScope
        ? swarmScope.swarmRole ?? (swarmScope.parentAgentId === null ? 'main' : 'subagent')
        : undefined;
      const systemPrompt = buildSystemPrompt({
        cwd: workspace.workspacePath,
        tools: tooling.definitions.map((definition) => definition.name),
        mode: promptModeForSessionType(workspace.sessionType),
        model: resolved.model,
        platform: process.platform,
        ...(swarmRole ? { swarm: { role: swarmRole } } : {}),
      });
      const turnMessages = buildTurnMessages(history, systemPrompt);
      const assistantMessageId = run.assistantMessageId;

      for (;;) {
        if (disposed || run.cancelled || run.finished) return;
        const roundMessageId = run.assistantMessageIdUsed ? `msg_${randomUUID()}` : assistantMessageId;
        let roundMessage: StoredMessage | null = null;
        let roundText = '';
        const reasoningId = `rsn_${randomUUID()}`;

        const ensureRoundMessage = (): StoredMessage => {
          if (roundMessage) return roundMessage;
          if (roundMessageId === assistantMessageId) run.assistantMessageIdUsed = true;
          const created: StoredMessage = {
            id: roundMessageId,
            sessionId: run.sessionId,
            role: 'assistant',
            content: '',
            kind: 'text',
            status: 'streaming',
            modelId: run.modelId,
            createdAt: nowIso(),
          };
          roundMessage = created;
          run.pendingMessages.set(roundMessageId, created);
          persistMessage(created);
          return created;
        };
        let reasoningText = '';
        const reasoningState: { message: StoredMessage | null } = { message: null };
        let reasoningStartedAtMs: number | undefined;

        const ensureReasoningMessage = (): StoredMessage => {
          if (reasoningState.message) return reasoningState.message;
          const created: StoredMessage = {
            id: `msg_${randomUUID()}`,
            sessionId: run.sessionId,
            role: 'assistant',
            content: '',
            kind: 'thought',
            status: 'streaming',
            modelId: run.modelId,
            createdAt: nowIso(),
          };
          reasoningState.message = created;
          persistMessage(created);
          return created;
        };

        let result: StreamChatResult;
        try {
          result = await streamChat({
            provider: resolved.provider,
            model: resolved.model,
            messages: turnMessages,
            tools: tooling.definitions,
            sessionId: run.sessionId,
            ...(typeof run.options.reasoningEffort === 'string' && run.options.reasoningEffort.length > 0
              ? { reasoningEffort: run.options.reasoningEffort }
              : {}),
            ...(typeof run.options.contextWindow === 'number' && Number.isFinite(run.options.contextWindow)
              ? { contextWindow: run.options.contextWindow }
              : {}),
            signal: run.abortController.signal,
            onDelta: (text) => {
              if (run.cancelled || run.finished || disposed || text.length === 0) return;
              roundText += text;
              const message = ensureRoundMessage();
              message.content = roundText;
              message.status = 'streaming';
              persistMessage(message);
              emitEnvelope(
                buildMessageDeltaEvent(turnContext(run, nowIso()), {
                  messageId: roundMessageId,
                  deltaContent: text,
                }),
              );
            },
            onToolCallDelta: (delta) => {
              if (run.cancelled || run.finished || disposed) return;
              emitEnvelope(
                buildToolCallDeltaEvent(turnContext(run, nowIso()), {
                  toolCallId: delta.id || `call_${delta.index}`,
                  ...(delta.name ? { toolName: delta.name } : {}),
                  argumentsDelta: delta.argumentsDelta,
                  ...(delta.contentField ? { contentField: delta.contentField } : {}),
                  ...(delta.contentDelta ? { contentDelta: delta.contentDelta } : {}),
                  index: delta.index,
                }),
              );
            },
            onReasoningDelta: (text) => {
              if (run.cancelled || run.finished || disposed || text.length === 0) return;
              if (reasoningStartedAtMs === undefined) reasoningStartedAtMs = Date.now();
              reasoningText += text;
              const message = ensureReasoningMessage();
              message.content = reasoningText;
              persistMessage(message);
              emitEnvelope(
                buildReasoningDeltaEvent(turnContext(run, nowIso()), {
                  reasoningId,
                  messageId: message.id,
                  deltaContent: text,
                }),
              );
            },
          });
        } catch (error) {
          if (run.cancelled || run.finished || disposed) return;
          if (isAbortError(error)) {
            abortRun(run, 'user');
            return;
          }
          failRun(run, error, 'llm_error', 'model_call');
          return;
        }
        if (run.cancelled || run.finished || disposed) return;

        const completedReasoning = reasoningState.message;
        let reasoningDurationMs: number | undefined;
        if (reasoningText.length > 0 && completedReasoning) {
          completedReasoning.content = reasoningText;
          completedReasoning.status = 'complete';
          persistMessage(completedReasoning);
          if (reasoningStartedAtMs !== undefined) {
            reasoningDurationMs = Math.max(0, Date.now() - reasoningStartedAtMs);
          }
          emitEnvelope(
            buildReasoningEvent(turnContext(run, nowIso()), {
              reasoningId,
              content: reasoningText,
              reasoningText,
              messageId: completedReasoning.id,
              ...(reasoningDurationMs !== undefined ? { durationMs: reasoningDurationMs } : {}),
            }),
          );
        }

        const roundContent = result.content.length > 0 ? result.content : roundText;
        const toolCalls: ToolCallSpec[] = result.toolCalls;
        const usage = result.usage;

        const completesRound = toolCalls.length === 0 || roundContent.length > 0;
        if (completesRound) {
          const message = roundMessage ?? ensureRoundMessage();
          message.content = roundContent;
          message.status = 'complete';
          persistMessage(message);
          run.pendingMessages.delete(roundMessageId);
          emitEnvelope(
            buildMessageCompletedEvent(turnContext(run, nowIso()), {
              messageId: roundMessageId,
              content: roundContent,
              status: 'complete',
              modelId: run.modelId,
              ...(reasoningText.length > 0
                ? {
                    reasoningText,
                    reasoningId,
                    ...(reasoningDurationMs !== undefined ? { durationMs: reasoningDurationMs } : {}),
                  }
                : {}),
            }),
          );
        }

        if (usage) {
          const hasTokenCount = [
            usage.inputTokens,
            usage.outputTokens,
            usage.cachedTokens,
            usage.cacheWriteTokens,
            usage.reasoningTokens,
          ].some((value) => typeof value === 'number');
          if (hasTokenCount) {
            accumulateSessionTokenUsage(db, run.sessionId, usage);
            emitEnvelope(
              buildUsageEvent(turnContext(run, nowIso()), {
                model: resolved.model,
                messageId: roundMessageId,
                ...(usage.inputTokens !== undefined ? { inputTokens: usage.inputTokens } : {}),
                ...(usage.outputTokens !== undefined ? { outputTokens: usage.outputTokens } : {}),
                ...(usage.cachedTokens !== undefined ? { cachedTokens: usage.cachedTokens } : {}),
                ...(usage.cacheReadTokens !== undefined ? { cacheReadTokens: usage.cacheReadTokens } : {}),
                ...(usage.cacheWriteTokens !== undefined ? { cacheWriteTokens: usage.cacheWriteTokens } : {}),
                ...(usage.reasoningTokens !== undefined ? { reasoningTokens: usage.reasoningTokens } : {}),
              }),
            );
          }
        }

        if (toolCalls.length === 0) {
          emitEnvelope(
            buildTurnEndEvent(turnContext(run, nowIso()), {
              turnState: 'complete',
              durationMs: turnDurationMs(run),
            }),
          );
          emitEnvelope(buildSessionIdleEvent(turnContext(run, nowIso())));
          releaseRun(run);
          notifyState(run, 'completed');
          return;
        }

        turnMessages.push({ role: 'assistant', content: roundContent, toolCalls });
        for (const call of toolCalls) {
          if (disposed || run.cancelled || run.finished) return;
          const toolCallId = call.id || `call_${randomUUID()}`;
          const toolName = call.name;
          const args = call.arguments && typeof call.arguments === 'object' ? call.arguments : {};
          const startedAt = nowIso();
          const startedAtMs = Date.parse(startedAt);
          const snapshot = captureFileSnapshot(workspace.workspacePath, toolName, args, startedAt);
          const fileSnapshots: SessionFileSnapshot[] = snapshot ? [snapshot] : [];
          const toolMessage: StoredMessage = {
            id: `msg_${randomUUID()}`,
            sessionId: run.sessionId,
            role: 'tool',
            content: JSON.stringify(args),
            kind: 'tool_call',
            toolName,
            toolCallId,
            arguments: args,
            ...(fileSnapshots.length > 0 ? { fileSnapshots } : {}),
            status: 'running',
            createdAt: startedAt,
          };
          run.pendingToolMessages.set(toolMessage.id, toolMessage);
          persistMessage(toolMessage);
          emitEnvelope(
            buildToolStartEvent(turnContext(run, startedAt), {
              toolCallId,
              toolName,
              arguments: args,
              startedAt,
            }),
          );
          const initialUpdateAt = nowIso();
          emitEnvelope(
            buildToolUpdateEvent(turnContext(run, initialUpdateAt), {
              toolCallId,
              toolName,
              status: 'running',
              message: 'Running',
              updatedAt: initialUpdateAt,
            }),
          );

          const swarmScope = deps.swarmScope?.(run.sessionId);
          const outcome = await tooling.execute(toolName, args, {
            ...workspace,
            db,
            sessionId: run.sessionId,
            ...(swarmScope ? { swarm: swarmScope } : {}),
            ...(deps.swarmHandler !== undefined ? { swarmHandler: deps.swarmHandler } : {}),
            signal: run.abortController.signal,
            onProgress: (update) => {
              if (disposed || run.cancelled || run.finished) return;
              const updatedAt = nowIso();
              emitEnvelope(
                buildToolUpdateEvent(turnContext(run, updatedAt), {
                  toolCallId,
                  toolName,
                  status: 'running',
                  ...(update?.message !== undefined ? { message: update.message } : {}),
                  ...(update?.structured !== undefined ? { structured: update.structured } : {}),
                  updatedAt,
                }),
              );
            },
          });
          if (disposed || run.cancelled || run.finished) return;

          const completedAt = nowIso();
          const completedAtMs = Date.parse(completedAt);
          const durationMs = Number.isFinite(startedAtMs) && Number.isFinite(completedAtMs) ? Math.max(0, completedAtMs - startedAtMs) : 0;
          const ok = outcome.ok;
          const exitCode = typeof outcome.metadata?.exitCode === 'number' ? outcome.metadata.exitCode : undefined;
          const extraMetadata =
            outcome.metadata && Object.keys(outcome.metadata).length > 0
              ? Object.fromEntries(
                  Object.entries(outcome.metadata).filter(([key, value]) => key !== 'exitCode' && value !== undefined),
                )
              : {};
          const resultPayload = ok
            ? {
                content: outcome.content ?? '',
                ...(exitCode !== undefined ? { exitCode } : {}),
                ...(Object.keys(extraMetadata).length > 0 ? { metadata: extraMetadata } : {}),
              }
            : {
                content: outcome.error ?? outcome.content ?? 'Tool execution failed',
                error: outcome.error ?? 'Tool execution failed',
                ...(exitCode !== undefined ? { exitCode } : {}),
                ...(Object.keys(extraMetadata).length > 0 ? { metadata: extraMetadata } : {}),
              };
          toolMessage.result = resultPayload;
          toolMessage.success = ok;
          toolMessage.status = ok ? 'complete' : 'failed';
          persistMessage(toolMessage);
          run.pendingToolMessages.delete(toolMessage.id);
          emitEnvelope(
            buildToolCompleteEvent(turnContext(run, completedAt), {
              toolCallId,
              toolName,
              success: ok,
              status: ok ? 'complete' : 'failed',
              result: resultPayload,
              startedAt,
              completedAt,
              durationMs,
              ...(exitCode !== undefined ? { exitCode } : {}),
              ...(ok ? {} : { error: outcome.error ?? 'Tool execution failed' }),
            }),
          );
          turnMessages.push({
            role: 'tool',
            toolCallId,
            name: toolName,
            content: ok ? outcome.content ?? '' : `Error: ${outcome.error ?? 'Tool execution failed'}`,
          });
        }
      }
    } catch (error) {
      if (!run.finished) failRun(run, error, 'engine_error');
    }
  };

  const startRun = (sessionId: string, userText: string, options: StartRunOptions = {}): RunStartResult => {
    if (disposed) throw new AgentEngineError('Agent engine has been disposed', 'conflict');
    if (!isNonEmptyString(sessionId)) throw new AgentEngineError('sessionId must be a non-empty string');
    if (!isNonEmptyString(userText)) throw new AgentEngineError('userText must be a non-empty string');

    const existing = activeRuns.get(sessionId);
    if (existing && !existing.finished) abortRun(existing, 'replaced');

    const requestedModel = isNonEmptyString(options.modelId) ? options.modelId : undefined;
    let modelId = requestedModel ?? '';
    let modelName: string | undefined;
    if (!modelId) {
      try {
        const selection = resolveModelSelection(db);
        if (selection) {
          modelId = selection.modelId;
          modelName = selection.provider.name;
        } else {
          modelId = defaultModelId(db) ?? '';
        }
      } catch {
        modelId = '';
      }
    } else {
      try {
        const selection = resolveModelSelection(db, modelId);
        if (selection) {
          modelId = selection.modelId;
          modelName = selection.provider.name;
        }
      } catch {
        // Unknown models are reported asynchronously through the error event.
      }
    }

    const runId = `run_${randomUUID()}`;
    const turnId = `turn_${randomUUID()}`;
    const userMessageId = isNonEmptyString(options.userMessageId) ? options.userMessageId : `msg_${randomUUID()}`;
    const assistantMessageId = `msg_${randomUUID()}`;
    const createdAt = nowIso();
    const attachments = Array.isArray(options.attachments) && options.attachments.length > 0 ? options.attachments : undefined;
    let previousModelId: string | undefined;
    try {
      const session = getRecord<Record<string, unknown>>(db, SESSION_COLLECTION, sessionId);
      if (session) {
        const stored = isNonEmptyString(session.modelId)
          ? session.modelId
          : isNonEmptyString(session.model)
            ? session.model
            : undefined;
        if (stored) previousModelId = stored;
      }
    } catch {
      // Missing session records are allowed; model change detection is best-effort.
    }

    const run: ActiveRun = {
      runId,
      sessionId,
      turnId,
      startedAt: Date.now(),
      ...(previousModelId ? { previousModelId } : {}),
      modelId,
      ...(modelName ? { modelName } : {}),
      userMessageId,
      assistantMessageId,
      assistantMessageIdUsed: false,
      userText,
      options,
      cancelled: false,
      finished: false,
      abortController: new AbortController(),
      pendingMessages: new Map(),
      pendingToolMessages: new Map(),
    };
    activeRuns.set(sessionId, run);

    persistMessage({
      id: userMessageId,
      sessionId,
      role: 'user',
      content: userText,
      kind: 'text',
      ...(attachments ? { attachments } : {}),
      createdAt,
    });
    emitEnvelope(
      buildUserMessageEvent(turnContext(run, createdAt), {
        messageId: userMessageId,
        content: userText,
        transformedContent: userText,
        attachments: attachments ?? [],
      }),
    );
    notifyState(run, 'start');

    void executeRun(run);

    return { runId, sessionId, userMessageId, assistantMessageId, modelId };
  };

  const cancelRun = (sessionId: string): boolean => {
    const run = activeRuns.get(sessionId);
    if (!run || run.finished) return false;
    run.cancelled = true;
    abortRun(run, 'user');
    return true;
  };

  const isRunning = (sessionId: string): boolean => {
    const run = activeRuns.get(sessionId);
    return run !== undefined && !run.finished;
  };

  const updatePlan = (sessionId: string, plan: unknown, options: { turnId?: string } = {}): boolean => {
    if (disposed || !isNonEmptyString(sessionId)) return false;
    const timestamp = nowIso();
    emitEnvelope(
      buildPlanUpdatedEvent(sessionId, timestamp, {
        plan,
        ...(isNonEmptyString(options.turnId) ? { turnId: options.turnId } : {}),
        updatedAt: timestamp,
      }),
    );
    return true;
  };

  const setTodos = (sessionId: string, todos: unknown[], options: { turnId?: string } = {}): boolean => {
    if (disposed || !isNonEmptyString(sessionId) || !Array.isArray(todos)) return false;
    const timestamp = nowIso();
    emitEnvelope(
      buildTodosChangedEvent(sessionId, timestamp, {
        todos,
        ...(isNonEmptyString(options.turnId) ? { turnId: options.turnId } : {}),
        updatedAt: timestamp,
      }),
    );
    return true;
  };

  const listModels = (): AgentModelInfo[] =>
    listModelOptions(db).map((option) => ({
      id: option.id,
      name: option.model,
      provider: option.providerName,
      description: option.description,
    }));

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const run of [...activeRuns.values()]) {
      run.cancelled = true;
      try {
        run.abortController.abort();
      } catch {
        // ignore abort failures during shutdown
      }
      run.finished = true;
    }
    activeRuns.clear();
  };

  return { startRun, cancelRun, isRunning, listModels, updatePlan, setTodos, dispose };
}
