// Session wire contract extracted from github-exe-extracted/assets:
// list_general_chat_sessions, general_chat_sessions_changed, session_created,
// session_deleted, session_event, get/set_session_read_state(s), set_session_read_visibility.

export const SESSION_COLLECTION = 'sessions';
export const SESSION_READ_STATES_KV_KEY = 'sessions:read-states';
export const SESSION_READ_VISIBILITY_KV_KEY = 'sessions:read-visibility';
export const SESSION_PENDING_REVERT_KV_KEY = 'sessions:pending-revert';

export const SESSION_COMMANDS = {
  listGeneralChatSessions: 'list_general_chat_sessions',
  listSessions: 'list_sessions',
  getSession: 'get_session',
  getSessionState: 'get_session_state',
  listSessionMessages: 'list_session_messages',
  getSessionMessages: 'get_session_messages',
  createSession: 'create_session',
  startSession: 'start_session',
  updateSession: 'update_session',
  deleteSession: 'delete_session',
  renameSession: 'rename_session',
  archiveSession: 'archive_session',
  restoreSession: 'restore_session',
  forkSession: 'fork_session',
  abortSession: 'abort_session',
  resumeSession: 'resume_session',
  setSessionMode: 'set_session_mode',
  removeSession: 'remove_session',
  sendMessage: 'send_message',
  editMessage: 'session_edit_message',
  revertMessageFiles: 'session_revert_files',
  getSessionReadStates: 'get_session_read_states',
  setSessionReadState: 'set_session_read_state',
  setSessionReadStates: 'set_session_read_states',
  setSessionReadVisibility: 'set_session_read_visibility',
  setSessionPinned: 'set_session_pinned',
  markAllSessionsRead: 'mark_all_sessions_read',
  sessionsList: 'sessions.list',
  sessionsGet: 'sessions.get',
  sessionsCreate: 'sessions.create',
  sessionsUpdate: 'sessions.update',
  sessionsDelete: 'sessions.delete',
  setSessionPreferences: 'session_set_preferences',
  sessionsSendMessage: 'sessions.send_message',
  sessionsAbort: 'sessions.abort',
  sessionsListMessages: 'sessions.list_messages',
  sessionsModels: 'sessions.models',
  sessionsActiveModel: 'sessions.active_model',
} as const;

export const NO_MODEL_PROVIDER_MESSAGE =
  'No model provider configured. Add an API key in Settings → Model providers.';

export const SESSION_REASONING_EFFORTS = ['low', 'high', 'max'] as const;

export type SessionReasoningEffort = (typeof SESSION_REASONING_EFFORTS)[number];

export function normalizeReasoningEffort(value: unknown): SessionReasoningEffort | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  return (SESSION_REASONING_EFFORTS as readonly string[]).includes(normalized)
    ? (normalized as SessionReasoningEffort)
    : undefined;
}

export function normalizeContextWindowSelection(value: unknown): number | null | undefined {
  if (value === null || value === '') return null;
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric) || numeric <= 0) return undefined;
  return Math.floor(numeric);
}

export type ChatEventType =
  | 'user_message'
  | 'message_delta'
  | 'message_completed'
  | 'reasoning_delta'
  | 'reasoning'
  | 'tool_call'
  | 'tool_call_delta'
  | 'tool_update'
  | 'tool_result'
  | 'plan_update'
  | 'todos_update'
  | 'model_change'
  | 'usage'
  | 'status'
  | 'swarm_update'
  | 'error';

export type SessionEventChannel = 'message' | 'delta' | 'status';

// Original dot-named runtime event kept in event.source_type alongside the canonical ChatEventType alias.
export const SESSION_EVENT_SOURCE_TYPES = {
  userMessage: 'user.message',
  turnStart: 'assistant.turn_start',
  turnEnd: 'assistant.turn_end',
  messageDelta: 'assistant.message_delta',
  message: 'assistant.message',
  reasoningDelta: 'assistant.reasoning_delta',
  reasoning: 'assistant.reasoning',
  toolStart: 'tool.execution_start',
  toolCallDelta: 'assistant.tool_call_delta',
  toolUpdate: 'tool.execution_update',
  toolComplete: 'tool.execution_complete',
  planChanged: 'session.plan_changed',
  todosChanged: 'session.todos_changed',
  modelChange: 'session.model_change',
  usage: 'assistant.usage',
  abort: 'session.abort',
  error: 'session.error',
  idle: 'session.idle',
} as const;

export interface SessionEventEnvelope {
  type: 'session_event';
  session_id: string;
  event: SessionEventRecord;
}

export interface SessionEventRecord {
  id: string;
  type: ChatEventType;
  source_type: string;
  timestamp: string;
  kind: SessionEventChannel;
  ephemeral?: boolean;
  parentId?: string;
  data: Record<string, unknown>;
}

export interface SessionEventOptions {
  sessionId: string;
  type: ChatEventType;
  sourceType: string;
  kind: SessionEventChannel;
  timestamp: string;
  data: Record<string, unknown>;
  ephemeral?: boolean;
  parentId?: string;
}

export interface SessionReasoningDeltaEventData {
  reasoningId: string;
  deltaContent: string;
  turnId?: string;
  messageId?: string;
}

export interface SessionReasoningEventData {
  reasoningId: string;
  content: string;
  reasoningText?: string;
  turnId?: string;
  messageId?: string;
  durationMs?: number;
}

export interface SessionToolStartEventData {
  toolCallId: string;
  toolName: string;
  arguments: unknown;
  turnId?: string;
  status: 'running';
  startedAt: string;
}

export interface SessionToolCallDeltaEventData {
  toolCallId: string;
  toolName?: string;
  turnId?: string;
  argumentsDelta: string;
  contentField?: string;
  contentDelta?: string;
  index?: number;
}

export interface SessionToolUpdateEventData {
  toolCallId: string;
  toolName?: string;
  turnId?: string;
  status: 'running' | 'complete' | 'failed';
  message?: string;
  structured?: unknown;
  updatedAt: string;
}

export interface SessionToolResultPayload {
  content: string;
  error?: string;
  exitCode?: number;
}

export interface SessionToolCompleteEventData {
  toolCallId: string;
  toolName: string;
  turnId?: string;
  success: boolean;
  status: 'complete' | 'failed';
  result: SessionToolResultPayload;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  exitCode?: number;
  error?: string;
}

export interface SessionPlanEventData {
  plan: unknown;
  turnId?: string;
  updatedAt: string;
}

export interface SessionTodosEventData {
  todos: unknown[];
  turnId?: string;
  updatedAt: string;
}

export interface SessionModelChangeEventData {
  previousModel?: string;
  newModel: string;
  modelId?: string;
  turnId?: string;
  selectionReason?: string;
}

export interface SessionUsageEventData {
  model?: string;
  turnId?: string;
  messageId?: string;
  usageScope: 'turn';
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
}

export interface SessionErrorEventData {
  errorType: string;
  code: string;
  message: string;
  retryable: boolean;
  turnId?: string;
}

export interface SessionTurnEndEventData {
  phase: 'turn_end';
  turnId?: string;
  turnState: 'complete' | 'cancelled' | 'error';
  durationMs?: number;
}

export interface SessionAbortEventData {
  phase: 'aborted';
  reason: string;
  turnId?: string;
  turnState: 'cancelled';
  durationMs?: number;
}

export interface SessionIdleEventData {
  phase: 'idle';
  turnId?: string;
  interrupted?: boolean;
  failed?: boolean;
}

export type SessionCommandName = (typeof SESSION_COMMANDS)[keyof typeof SESSION_COMMANDS];

export const SESSION_EVENTS = {
  list: 'general_chat_sessions_list',
  changed: 'general_chat_sessions_changed',
  created: 'session_created',
  deleted: 'session_deleted',
  deletionSucceeded: 'session_deletion_succeeded',
  updated: 'session_updated',
  renamed: 'session_renamed',
  archived: 'session_archived',
  restored: 'session_restored',
  readStates: 'session_read_states',
  readStateSet: 'session_read_state_set',
  resumed: 'session_resumed',
  modeChanged: 'session_mode_changed',
  titleUpdated: 'session_title_updated',
  metadataUpdated: 'session_metadata_updated',
  workingDirectoryChanged: 'session_working_directory_changed',
  renameError: 'session_rename_error',
  event: 'session_event',
} as const;

export const SESSION_STATUSES = [
  'answer-required',
  'failed',
  'interrupted',
  'paused',
  'working',
  'loading',
  'completed',
  'merge-ready',
  'agent-merge-updates',
  'idle',
] as const;

export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const SESSION_STATUS_PRIORITY: Record<SessionStatus, number> = {
  'answer-required': 0,
  failed: 1,
  interrupted: 2,
  paused: 3,
  working: 4,
  loading: 5,
  completed: 6,
  'merge-ready': 7,
  'agent-merge-updates': 8,
  idle: 9,
};

export const SESSION_STATUS_LABELS: Record<SessionStatus, string | null> = {
  working: 'Working',
  failed: 'Failed',
  completed: 'Done',
  'agent-merge-updates': null,
  'answer-required': 'Needs input',
  'merge-ready': 'Ready to merge',
  interrupted: 'Interrupted',
  paused: 'Paused',
  loading: 'Loading',
  idle: null,
};

export const SESSION_STATE_PILL_LABELS: Record<SessionStatus, string> = {
  idle: 'Idle',
  working: 'Working',
  failed: 'Failed',
  completed: 'Done',
  'agent-merge-updates': 'Agent merge',
  'answer-required': 'Needs input',
  'merge-ready': 'Ready to merge',
  interrupted: 'Interrupted',
  paused: 'Paused',
  loading: 'Loading',
};

export function isSessionStatus(value: unknown): value is SessionStatus {
  return typeof value === 'string' && (SESSION_STATUSES as readonly string[]).includes(value);
}

export type SessionExecutionLocation = 'local' | 'cloud' | (string & {});
export type SessionType =
  | 'general_chat'
  | 'side_chat'
  | 'agent'
  | 'project'
  | 'cloud_project_session'
  | 'workflow'
  | 'workflow_workspace'
  | (string & {});

export type SessionUnreadSource = 'agent-merge' | (string & {});

export interface SessionPullRequestFact {
  number?: number;
  state?: 'open' | 'draft' | 'merged' | 'closed' | 'queued' | 'unknown';
  mergeReady?: boolean;
  agentMerge?: boolean;
  title?: string;
  url?: string;
  repoFullName?: string;
}

export interface SessionRecord {
  id: string;
  title?: string;
  promptDerivedTitle?: string;
  promptDerivedTitleOrigin?: string;
  cwd: string;
  createdAt: string;
  updatedAt: string;
  sessionType: SessionType;
  executionLocation?: SessionExecutionLocation;
  workspaceId?: string;
  workspaceName?: string;
  workspacePath?: string | null;
  repositoryId?: string;
  projectId?: string;
  accountId?: string;
  model?: string;
  modelId?: string;
  status?: SessionStatus;
  isRunning?: boolean;
  isLoading?: boolean;
  wasInterrupted?: boolean;
  interruptionReason?: string;
  hasUnread?: boolean;
  unreadSource?: SessionUnreadSource;
  agentMergeUnreadIsBackground?: boolean;
  agentMergeUnreadIsCoordination?: boolean;
  archivedAt?: string | null;
  pinned?: boolean;
  pinnedOrder?: number;
  workflowId?: string;
  workflowTakenOverAt?: string | null;
  workflowOwned?: boolean;
  scheduled?: boolean;
  ownWindow?: boolean;
  pullRequest?: SessionPullRequestFact | null;
  location?: string;
  currentMode?: string;
  parentSessionId?: string;
  swarmAgentId?: string;
  swarmId?: string;
  forkedFromSessionId?: string;
  lastMessagePreview?: string;
  messageCount?: number;
  tokenUsage?: unknown;
  reasoningEffort?: SessionReasoningEffort;
  contextWindow?: number | null;
  aiCreditUsage?: unknown;
  sessionAutomation?: unknown;
  remoteAvailability?: string;
  remoteAvailabilityRevision?: number;
  runtimeConnected?: boolean;
}

export interface SessionReadState {
  session_id: string;
  is_read: boolean;
  host_id?: string;
  updated_at?: string;
}

export interface SessionReadStatesResponse {
  states: SessionReadState[];
}

export interface SessionListResponse {
  sessions: SessionRecord[];
  request_id?: string;
}

export interface GetSessionResponse {
  session: SessionRecord | null;
}

export interface SessionMessageRecord {
  id: string;
  sessionId: string;
  role: string;
  content: string;
  kind?: string;
  toolName?: string;
  toolCallId?: string;
  arguments?: unknown;
  result?: unknown;
  success?: boolean;
  status?: string;
  modelId?: string;
  attachments?: unknown[];
  fileSnapshots?: SessionFileSnapshot[];
  createdAt: string;
}

export interface SessionMessagesResponse {
  session_id: string;
  messages: SessionMessageRecord[];
}

export interface SessionStateResponse {
  session_id: string;
  status: SessionStatus;
  is_running: boolean;
  runtime_connected: boolean;
  session: SessionRecord | null;
}

export interface CreateSessionParams {
  cwd?: string;
  prompt?: string;
  title?: string;
  session_type?: string;
  sessionType?: string;
  workspace_id?: string;
  workspaceId?: string;
  project_id?: string;
  repository_id?: string;
  model?: string;
  model_id?: string;
  execution_location?: string;
  request_id?: string;
  client_request_id?: string;
  [key: string]: unknown;
}

export interface CreateSessionResponse {
  session_id: string;
  session: SessionRecord;
}

export interface RenameSessionResponse {
  session_id: string;
  title: string;
  session: SessionRecord;
}

export interface ArchiveSessionResponse {
  session_id: string;
  archived: boolean;
  session: SessionRecord;
}

export interface ForkSessionResponse {
  session_id: string;
  forked_from_session_id: string;
  session: SessionRecord;
}

export interface AbortSessionResponse {
  session_id: string;
  aborted: boolean;
}

export interface DeleteSessionResponse {
  session_id: string;
  deleted: boolean;
}

export interface ResumeSessionParams {
  session_id: string;
  include_history?: boolean;
  request_id?: string;
}

export interface ResumeSessionResponse {
  session_id: string;
  session: SessionRecord | null;
  request_id?: string;
}

export interface SetSessionModeParams {
  session_id: string;
  mode: string;
}

export interface SetSessionModeResponse {
  session_id: string;
  mode: string;
  session: SessionRecord | null;
}

export interface SendMessageParams {
  session_id?: string;
  sessionId?: string;
  text?: string;
  content?: string;
  mode?: string;
  model?: string;
  model_id?: string;
  modelId?: string;
  reasoningEffort?: SessionReasoningEffort | string | null;
  reasoning_effort?: SessionReasoningEffort | string | null;
  contextWindow?: number | string | null;
  context_window?: number | string | null;
  workspaceId?: string;
  workspace_id?: string;
  attachments?: unknown[];
}

export interface SendMessageResponse {
  session_id: string;
  run_id: string;
  user_message_id: string;
  assistant_message_id: string;
  model_id: string;
  model: string;
  status: 'running';
}

export type FileToolOperationKind = 'write' | 'edit' | 'delete';

export interface FileToolOperation {
  kind: FileToolOperationKind;
  path: string;
  content?: string;
  oldString?: string;
  newString?: string;
}

export interface SessionFileSnapshot {
  path: string;
  root: string;
  existed: boolean;
  content?: string;
  size?: number;
  truncated?: boolean;
  capturedAt: string;
}

export interface RevertedFile {
  path: string;
  action: 'deleted' | 'restored';
}

export type FileRevertPlan =
  | { action: 'delete' }
  | { action: 'write'; content: string }
  | { action: 'keep'; warning: string };

export interface EditSessionMessageParams {
  session_id?: string;
  sessionId?: string;
  message_id?: string;
  messageId?: string;
  text?: string;
  revertCode?: boolean;
  revert_code?: boolean;
  restart?: boolean;
  model?: string;
  model_id?: string;
  modelId?: string;
  workspace_id?: string;
  workspaceId?: string;
}

export interface RevertibleFile {
  path: string;
  action?: 'restored' | 'deleted';
}

export interface EditSessionMessageResponse {
  session_id: string;
  message_id: string;
  text: string;
  session: SessionRecord;
  removed_message_ids: string[];
  reverted_files: RevertedFile[];
  revertible_files: RevertibleFile[];
  warnings: string[];
  restarted: boolean;
  run_id?: string;
  user_message_id?: string;
  assistant_message_id?: string;
}

export interface RevertSessionFilesParams {
  session_id?: string;
  sessionId?: string;
  message_id?: string;
  messageId?: string;
  files?: string[];
  paths?: string[];
  revertible_files?: Array<string | { path: string }>;
}

export interface RevertSessionFilesResponse {
  session_id: string;
  reverted_files: RevertedFile[];
  warnings: string[];
}

const WRITE_FILE_TOOL_NAMES = new Set(['write', 'write_file', 'create', 'create_file', 'write_to_file', 'save_file', 'new_file']);
const EDIT_FILE_TOOL_NAMES = new Set(['edit', 'edit_file', 'replace_file_content', 'str_replace_editor', 'apply_patch']);
const DELETE_FILE_TOOL_NAMES = new Set(['delete', 'delete_file', 'remove', 'remove_file', 'rm', 'unlink']);

function parseToolArguments(raw: unknown): Record<string, unknown> | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return null;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return isRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return isRecord(raw) ? raw : null;
}

function pickStringArg(args: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === 'string') return value;
  }
  return undefined;
}

export function classifyFileToolOperation(toolName: unknown, rawArguments: unknown): FileToolOperation | null {
  if (typeof toolName !== 'string') return null;
  const name = toolName.trim().toLowerCase();
  const kind: FileToolOperationKind | null = WRITE_FILE_TOOL_NAMES.has(name)
    ? 'write'
    : EDIT_FILE_TOOL_NAMES.has(name)
      ? 'edit'
      : DELETE_FILE_TOOL_NAMES.has(name)
        ? 'delete'
        : null;
  if (!kind) return null;
  const args = parseToolArguments(rawArguments);
  if (!args) return null;
  const path = pickStringArg(args, ['path', 'file_path', 'filePath', 'target_file', 'filename', 'file']);
  if (!path || path.trim().length === 0) return null;
  const operation: FileToolOperation = { kind, path: path.trim() };
  if (kind === 'write') {
    const content = pickStringArg(args, ['content', 'file_text', 'text', 'new_string', 'newString', 'contents']);
    if (content !== undefined) operation.content = content;
  }
  if (kind === 'edit') {
    const oldString = pickStringArg(args, ['old_string', 'old_str', 'oldString', 'oldText', 'old_content']);
    const newString = pickStringArg(args, ['new_string', 'new_str', 'newString', 'newText', 'new_content']);
    if (oldString !== undefined) operation.oldString = oldString;
    if (newString !== undefined) operation.newString = newString;
  }
  return operation;
}

export function revertEditInContent(
  current: string,
  oldString: string,
  newString: string,
): { ok: true; content: string } | { ok: false; reason: string } {
  if (newString.length === 0) return { ok: false, reason: 'edit operation has an empty new_string' };
  const index = current.indexOf(newString);
  if (index < 0) return { ok: false, reason: 'edited text is no longer present in the file' };
  return { ok: true, content: `${current.slice(0, index)}${oldString}${current.slice(index + newString.length)}` };
}

export function planFileRevert(options: {
  path: string;
  currentContent: string | null;
  snapshot?: SessionFileSnapshot;
  operations: FileToolOperation[];
}): FileRevertPlan {
  const { path, currentContent, snapshot, operations } = options;
  if (snapshot) {
    if (!snapshot.existed) return { action: 'delete' };
    if (snapshot.truncated === true || typeof snapshot.content !== 'string') {
      return { action: 'keep', warning: `${path}: snapshot is truncated and cannot be restored` };
    }
    return { action: 'write', content: snapshot.content };
  }
  if (operations.length === 0) return { action: 'keep', warning: `${path}: no file operation recorded` };
  if (currentContent === null) return { action: 'keep', warning: `${path}: file is missing and no snapshot is available` };
  if (operations.every((operation) => operation.kind === 'edit')) {
    let content = currentContent;
    for (let index = operations.length - 1; index >= 0; index -= 1) {
      const operation = operations[index];
      if (typeof operation.oldString !== 'string' || typeof operation.newString !== 'string' || operation.newString.length === 0) {
        return { action: 'keep', warning: `${path}: edit arguments are incomplete; cannot revert` };
      }
      const reverted = revertEditInContent(content, operation.oldString, operation.newString);
      if (!reverted.ok) return { action: 'keep', warning: `${path}: ${reverted.reason}` };
      content = reverted.content;
    }
    return { action: 'write', content };
  }
  if (operations.every((operation) => operation.kind === 'delete')) {
    return { action: 'keep', warning: `${path}: no snapshot is available to restore the deleted file` };
  }
  if (operations.every((operation) => operation.kind === 'write')) {
    return { action: 'keep', warning: `${path}: no snapshot is available to restore the previous file` };
  }
  return { action: 'keep', warning: `${path}: mixed file operations without a snapshot cannot be reverted` };
}

export interface UpdateSessionParams {
  session_id?: string;
  sessionId?: string;
  title?: string;
  model?: string;
  model_id?: string;
  modelId?: string;
  workspaceId?: string;
  workspace_id?: string;
  cwd?: string;
  pinned?: boolean;
  reasoningEffort?: SessionReasoningEffort | string | null;
  reasoning_effort?: SessionReasoningEffort | string | null;
  contextWindow?: number | string | null;
  context_window?: number | string | null;
  mode?: string;
  currentMode?: string;
  current_mode?: string;
}

export interface SetSessionPreferencesParams {
  session_id?: string;
  sessionId?: string;
  model?: string;
  model_id?: string;
  modelId?: string;
  reasoningEffort?: SessionReasoningEffort | string | null;
  reasoning_effort?: SessionReasoningEffort | string | null;
  contextWindow?: number | string | null;
  context_window?: number | string | null;
  mode?: string;
  currentMode?: string;
  current_mode?: string;
}

export interface SetSessionPreferencesResponse {
  session_id: string;
  session: SessionRecord;
}

export interface UpdateSessionResponse {
  session_id: string;
  session: SessionRecord;
}

export interface SessionModelInfo {
  id: string;
  name: string;
  provider: string;
  description: string;
}

export interface SessionsModelsResponse {
  models: SessionModelInfo[];
  active_model: string | null;
}

export interface SetSessionReadStateResponse {
  session_id: string;
  is_read: boolean;
}

export interface SetSessionReadStatesResponse {
  states: SessionReadState[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeSessionRecord(raw: unknown, now = new Date().toISOString()): SessionRecord | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : typeof raw.session_id === 'string' ? raw.session_id : '';
  if (!id) return null;
  const createdAt = typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now;
  const updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : createdAt;
  const archivedFlag = raw.archived === true;
  const archivedAt =
    typeof raw.archivedAt === 'string'
      ? raw.archivedAt
      : archivedFlag
        ? updatedAt
        : raw.archivedAt === null
          ? null
          : undefined;
  const hasUnread = typeof raw.hasUnread === 'boolean' ? raw.hasUnread : raw.unread === true;
  let status: SessionStatus | undefined = isSessionStatus(raw.status) ? raw.status : undefined;
  if (!status) {
    if (raw.isRunning === true && raw.wasInterrupted !== true) status = 'working';
    else if (raw.wasInterrupted === true) status = 'interrupted';
    else if (hasUnread) status = raw.unreadSource === 'agent-merge' ? 'agent-merge-updates' : 'completed';
    else status = 'idle';
  }
  const sessionType = typeof raw.sessionType === 'string' && raw.sessionType ? raw.sessionType : typeof raw.session_type === 'string' && raw.session_type ? raw.session_type : 'general_chat';
  const executionLocation =
    typeof raw.executionLocation === 'string'
      ? raw.executionLocation
      : typeof raw.execution_location === 'string'
        ? raw.execution_location
        : 'local';

  const record: SessionRecord = {
    ...(raw as Partial<SessionRecord>),
    id,
    cwd: typeof raw.cwd === 'string' ? raw.cwd : '',
    createdAt,
    updatedAt,
    sessionType,
    executionLocation,
    hasUnread,
    status,
    archivedAt,
  };
  const workspaceId =
    typeof raw.workspaceId === 'string' && raw.workspaceId.length > 0
      ? raw.workspaceId
      : typeof raw.workspace_id === 'string' && raw.workspace_id.length > 0
        ? raw.workspace_id
        : undefined;
  if (workspaceId) record.workspaceId = workspaceId;
  else delete record.workspaceId;
  const workspaceName =
    typeof raw.workspaceName === 'string' && raw.workspaceName.length > 0
      ? raw.workspaceName
      : typeof raw.workspace_name === 'string' && raw.workspace_name.length > 0
        ? raw.workspace_name
        : undefined;
  if (workspaceName) record.workspaceName = workspaceName;
  else delete record.workspaceName;
  const workspacePath =
    typeof raw.workspacePath === 'string' && raw.workspacePath.length > 0
      ? raw.workspacePath
      : typeof raw.workspace_path === 'string' && raw.workspace_path.length > 0
        ? raw.workspace_path
        : raw.workspacePath === null || raw.workspace_path === null
          ? null
          : undefined;
  if (workspacePath !== undefined) record.workspacePath = workspacePath;
  else delete record.workspacePath;
  if (raw.title === undefined || raw.title === null) delete record.title;
  else record.title = String(raw.title);
  if (raw.pinnedOrder === undefined && raw.pinnedOrderId !== undefined) record.pinnedOrder = Number(raw.pinnedOrderId);
  const reasoningEffort = normalizeReasoningEffort(raw.reasoningEffort ?? raw.reasoning_effort);
  if (reasoningEffort) record.reasoningEffort = reasoningEffort;
  else delete record.reasoningEffort;
  const rawContextWindow = raw.contextWindow !== undefined ? raw.contextWindow : raw.context_window;
  if (rawContextWindow === null) record.contextWindow = null;
  else {
    const contextWindow = normalizeContextWindowSelection(rawContextWindow);
    if (typeof contextWindow === 'number') record.contextWindow = contextWindow;
    else delete record.contextWindow;
  }
  return record;
}

export function sortSessionsByUpdatedAt(sessions: SessionRecord[]): SessionRecord[] {
  return [...sessions].sort((left, right) => {
    const pinnedLeft = left.pinned === true ? 1 : 0;
    const pinnedRight = right.pinned === true ? 1 : 0;
    if (pinnedLeft !== pinnedRight) return pinnedRight - pinnedLeft;
    return right.updatedAt.localeCompare(left.updatedAt);
  });
}

export function isSessionArchived(session: SessionRecord): boolean {
  return typeof session.archivedAt === 'string' && session.archivedAt.length > 0;
}
