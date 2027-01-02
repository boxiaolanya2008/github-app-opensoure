import {
  SESSION_COMMANDS,
  SESSION_EVENTS,
  isRecord,
  normalizeContextWindowSelection,
  normalizeReasoningEffort,
  normalizeSessionRecord,
  type AbortSessionResponse,
  type ArchiveSessionResponse,
  type CreateSessionParams,
  type CreateSessionResponse,
  type DeleteSessionResponse,
  type EditSessionMessageResponse,
  type ForkSessionResponse,
  type RevertedFile,
  type GetSessionResponse,
  type RenameSessionResponse,
  type SendMessageResponse,
  type SessionModelInfo,
  type SessionReadState,
  type SessionReadStatesResponse,
  type SessionReasoningEffort,
  type SessionRecord,
  type SessionsModelsResponse,
  type SetSessionPreferencesResponse,
  type SetSessionReadStateResponse,
} from '@shared/domain/sessions';
import { createStore, useStore } from '@/lib/store';
import { onServerEvent, onSocketStatus, wsInvoke } from '@/protocol/client';
import {
  applyChatEvent,
  normalizeStoredMessages,
  type ChatMessage,
  type SessionChatEvent,
} from '@/features/chats/chatEvents';
import {
  SESSION_EMPTY_FILTERS,
  hasActiveSessionFilters,
  patchDetailField,
  patchFilterList,
  type SessionDetailField,
  type SessionEnvironmentFilter,
  type SessionFilterState,
  type SessionPullRequestFilter,
  type SessionSortMode,
  type SessionSourceFilter,
  type SessionStatusFilter,
  type SessionViewMode,
} from '@/features/chats/sessionPresentation';

export interface SessionWorkspaceInfo {
  id: string;
  name: string;
  path: string | null;
}

export interface SessionWorkspaceGroup {
  workspaceId: string;
  workspaceName: string;
  workspacePath: string | null;
  sessions: SessionRecordState[];
}

export const UNASSIGNED_WORKSPACE_GROUP_ID = '__unassigned__';

export interface SessionRecordState extends SessionRecord {
  hasUnread: boolean;
  unread?: boolean;
  hasHistoryLoaded?: boolean;
  workspace?: SessionWorkspaceInfo | null;
}

export interface SessionStoreState {
  sessions: Map<string, SessionRecordState>;
  activeSessionId: string | null;
  activeWorkspaceId: string | null;
  loaded: boolean;
  loading: boolean;
  loadError: string | null;
  lastLoadedAt: number | null;
  readStates: Map<string, SessionReadState>;
  repositoryNames: Record<string, string>;
  workspaceNames: Record<string, string>;
  workspaces: Record<string, SessionWorkspaceInfo>;
  viewMode: SessionViewMode;
  sortMode: SessionSortMode;
  statusFilters: SessionStatusFilter[];
  pullRequestFilters: SessionPullRequestFilter[];
  environmentFilters: SessionEnvironmentFilter[];
  sourceFilters: SessionSourceFilter[];
  detailFields: SessionDetailField[];
  hiddenSessionIds: string[];
  collapsedIds: Record<string, boolean>;
  collapsedSectionIds: string[];
  gridSelectedIds: string[];
  pendingNavigationPath: string | null;
  editingSessionId: string | null;
  renameBlurGuardId: string | null;
  messagesBySession: Map<string, ChatMessage[]>;
  messagesLoaded: Record<string, boolean>;
  messagesLoading: Record<string, boolean>;
  messagesError: Record<string, string | null>;
  runningSessions: Record<string, boolean>;
  sendErrors: Record<string, string | null>;
  lastUserMessage: Record<string, { text: string; modelId?: string } | undefined>;
  models: SessionModelInfo[];
  activeModelId: string | null;
  modelsLoaded: boolean;
}

const SESSION_PREFS_STORAGE_KEY = 'github-sidebar-session-prefs';

interface PersistedSessionPrefs {
  viewMode: SessionViewMode;
  sortMode: SessionSortMode;
  statusFilters: SessionStatusFilter[];
  pullRequestFilters: SessionPullRequestFilter[];
  environmentFilters: SessionEnvironmentFilter[];
  sourceFilters: SessionSourceFilter[];
  detailFields: SessionDetailField[];
  collapsedIds: Record<string, boolean>;
  collapsedSectionIds: string[];
  hiddenSessionIds: string[];
}

const VIEW_MODES: readonly SessionViewMode[] = ['grouped', 'flat', 'state', 'environment'];
const SORT_MODES: readonly SessionSortMode[] = ['activity', 'creation', 'status', 'alphabetically-asc', 'alphabetically-desc'];
const STATUS_FILTERS: readonly SessionStatusFilter[] = ['needs-attention', 'unread', 'working', 'done'];
const PULL_REQUEST_FILTERS: readonly SessionPullRequestFilter[] = ['draft', 'open', 'merged', 'closed', 'none'];
const ENVIRONMENT_FILTERS: readonly SessionEnvironmentFilter[] = ['local', 'cloud'];
const SOURCE_FILTERS: readonly SessionSourceFilter[] = ['desktop', 'cli', 'automation'];
const DETAIL_FIELDS: readonly SessionDetailField[] = ['project', 'branch'];

function readPersistedPrefs(): Partial<PersistedSessionPrefs> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SESSION_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const prefs: Partial<PersistedSessionPrefs> = {};
    if (typeof parsed.viewMode === 'string' && (VIEW_MODES as readonly string[]).includes(parsed.viewMode)) {
      prefs.viewMode = parsed.viewMode as SessionViewMode;
    }
    if (typeof parsed.sortMode === 'string' && (SORT_MODES as readonly string[]).includes(parsed.sortMode)) {
      prefs.sortMode = parsed.sortMode as SessionSortMode;
    }
    prefs.statusFilters = filterValues(parsed.statusFilters, STATUS_FILTERS);
    prefs.pullRequestFilters = filterValues(parsed.pullRequestFilters, PULL_REQUEST_FILTERS);
    prefs.environmentFilters = filterValues(parsed.environmentFilters, ENVIRONMENT_FILTERS);
    prefs.sourceFilters = filterValues(parsed.sourceFilters, SOURCE_FILTERS);
    prefs.detailFields = filterValues(parsed.detailFields, DETAIL_FIELDS);
    if (isRecord(parsed.collapsedIds)) {
      const collapsed: Record<string, boolean> = {};
      for (const [key, value] of Object.entries(parsed.collapsedIds)) {
        if (value === true) collapsed[key] = true;
      }
      prefs.collapsedIds = collapsed;
    }
    prefs.collapsedSectionIds = filterValues(parsed.collapsedSectionIds, undefined);
    prefs.hiddenSessionIds = filterValues(parsed.hiddenSessionIds, undefined);
    return prefs;
  } catch {
    return {};
  }
}

function filterValues<T extends string>(value: unknown, allowed: readonly T[] | undefined): T[] {
  if (!Array.isArray(value)) return [];
  const strings = value.filter((entry): entry is string => typeof entry === 'string');
  if (!allowed) return strings as T[];
  return strings.filter((entry): entry is T => (allowed as readonly string[]).includes(entry));
}

function writePersistedPrefs(state: SessionStoreState): void {
  if (typeof localStorage === 'undefined') return;
  const prefs: PersistedSessionPrefs = {
    viewMode: state.viewMode,
    sortMode: state.sortMode,
    statusFilters: state.statusFilters,
    pullRequestFilters: state.pullRequestFilters,
    environmentFilters: state.environmentFilters,
    sourceFilters: state.sourceFilters,
    detailFields: state.detailFields,
    collapsedIds: state.collapsedIds,
    collapsedSectionIds: state.collapsedSectionIds,
    hiddenSessionIds: state.hiddenSessionIds,
  };
  try {
    localStorage.setItem(SESSION_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage can be unavailable in private or sandboxed browsing contexts.
  }
}

const persistedPrefs = readPersistedPrefs();

const initialState: SessionStoreState = {
  sessions: new Map(),
  activeSessionId: null,
  activeWorkspaceId: null,
  loaded: false,
  loading: false,
  loadError: null,
  lastLoadedAt: null,
  readStates: new Map(),
  repositoryNames: {},
  workspaceNames: {},
  workspaces: {},
  viewMode: persistedPrefs.viewMode ?? 'grouped',
  sortMode: persistedPrefs.sortMode ?? 'activity',
  statusFilters: persistedPrefs.statusFilters ?? [...SESSION_EMPTY_FILTERS.statusFilters],
  pullRequestFilters: persistedPrefs.pullRequestFilters ?? [...SESSION_EMPTY_FILTERS.pullRequestFilters],
  environmentFilters: persistedPrefs.environmentFilters ?? [...SESSION_EMPTY_FILTERS.environmentFilters],
  sourceFilters: persistedPrefs.sourceFilters ?? [...SESSION_EMPTY_FILTERS.sourceFilters],
  detailFields: persistedPrefs.detailFields ?? [],
  hiddenSessionIds: persistedPrefs.hiddenSessionIds ?? [],
  collapsedIds: persistedPrefs.collapsedIds ?? {},
  collapsedSectionIds: persistedPrefs.collapsedSectionIds ?? [],
  gridSelectedIds: [],
  pendingNavigationPath: null,
  editingSessionId: null,
  renameBlurGuardId: null,
  messagesBySession: new Map(),
  messagesLoaded: {},
  messagesLoading: {},
  messagesError: {},
  runningSessions: {},
  sendErrors: {},
  lastUserMessage: {},
  models: [],
  activeModelId: null,
  modelsLoaded: false,
};

export const sessionStore = createStore<SessionStoreState>(initialState, 'SessionStore');

function toSessionRecordState(raw: unknown, existing?: SessionRecordState): SessionRecordState | null {
  const normalized = normalizeSessionRecord(raw);
  if (!normalized) return null;
  const base = existing ?? undefined;
  const info = normalized.workspaceId ? sessionStore.getState().workspaces[normalized.workspaceId] : undefined;
  const workspaceId = normalized.workspaceId ?? info?.id;
  const workspaceName = normalized.workspaceName ?? info?.name;
  const workspacePath = normalized.workspacePath !== undefined ? normalized.workspacePath : info?.path ?? null;
  const merged: SessionRecordState = {
    ...(base ?? {}),
    ...normalized,
    ...(workspaceId ? { workspaceId } : {}),
    ...(workspaceName ? { workspaceName } : {}),
    ...(workspaceId ? { workspacePath } : {}),
    workspace: workspaceId
      ? { id: workspaceId, name: workspaceName ?? workspaceId, path: workspacePath ?? null }
      : null,
    hasUnread: normalized.hasUnread === true,
    unread: normalized.hasUnread === true,
  };
  return merged;
}

function applyReadStateToSession(session: SessionRecordState, state: SessionReadState | undefined): SessionRecordState {
  if (!state) return session;
  const hasUnread = !state.is_read;
  const next: SessionRecordState = { ...session, hasUnread, unread: hasUnread };
  if (state.is_read) {
    delete next.unreadSource;
    delete next.agentMergeUnreadIsBackground;
    delete next.agentMergeUnreadIsCoordination;
    if (next.status === 'completed' || next.status === 'agent-merge-updates') next.status = 'idle';
  }
  return next;
}

function applySessionList(list: unknown, states?: unknown): void {
  const entries = Array.isArray(list) ? list : [];
  const current = sessionStore.getState();
  const nextSessions = new Map<string, SessionRecordState>();
  for (const entry of entries) {
    const raw = entry as Record<string, unknown>;
    const id = typeof raw?.id === 'string' ? raw.id : typeof raw?.session_id === 'string' ? raw.session_id : '';
    if (!id) continue;
    const existing = current.sessions.get(id);
    const normalized = toSessionRecordState(entry, existing);
    if (!normalized) continue;
    const readState = current.readStates.get(id);
    nextSessions.set(id, applyReadStateToSession(normalized, readState));
  }
  for (const [id, existing] of current.sessions) {
    if (!nextSessions.has(id) && existing.archivedAt != null) nextSessions.set(id, existing);
  }
  sessionStore.setState({
    sessions: nextSessions,
    loaded: true,
    loading: false,
    loadError: null,
    lastLoadedAt: Date.now(),
  });
  if (Array.isArray(states)) applyReadStates(states);
}

function applyReadStates(rawStates: unknown): void {
  if (!Array.isArray(rawStates)) return;
  const current = sessionStore.getState();
  let readStates: Map<string, SessionReadState> | null = null;
  let sessions: Map<string, SessionRecordState> | null = null;
  for (const entry of rawStates) {
    if (!isRecord(entry)) continue;
    const sessionId = typeof entry.session_id === 'string' ? entry.session_id : typeof entry.sessionId === 'string' ? entry.sessionId : '';
    if (!sessionId) continue;
    const isRead = entry.is_read === true || entry.isRead === true;
    const state: SessionReadState = {
      session_id: sessionId,
      is_read: isRead,
      ...(typeof entry.host_id === 'string' ? { host_id: entry.host_id } : {}),
      ...(typeof entry.updated_at === 'string' ? { updated_at: entry.updated_at } : {}),
    };
    readStates ??= new Map(current.readStates);
    readStates.set(sessionId, state);
    const session = (sessions ?? current.sessions).get(sessionId);
    if (!session) continue;
    const updated = applyReadStateToSession(session, state);
    if (!sameSessionRecord(session, updated)) {
      sessions ??= new Map(current.sessions);
      sessions.set(sessionId, updated);
    }
  }
  if (!readStates) return;
  sessionStore.setState(sessions ? { readStates, sessions } : { readStates });
}

function applyReadState(sessionId: string, isRead: boolean): void {
  const state = sessionStore.getState();
  const readStates = new Map(state.readStates);
  readStates.set(sessionId, {
    session_id: sessionId,
    is_read: isRead,
    host_id: 'local',
    updated_at: new Date().toISOString(),
  });
  const session = state.sessions.get(sessionId);
  const updated = session ? applyReadStateToSession(session, readStates.get(sessionId)) : undefined;
  if (session && updated && !sameSessionRecord(session, updated)) {
    const sessions = new Map(state.sessions);
    sessions.set(sessionId, updated);
    sessionStore.setState({ readStates, sessions });
    return;
  }
  sessionStore.setState({ readStates });
}

function upsertSession(raw: unknown): SessionRecordState | null {
  const state = sessionStore.getState();
  const rawRecord = isRecord(raw) ? raw : null;
  const id = rawRecord && typeof rawRecord.id === 'string' ? rawRecord.id : '';
  if (!id) return null;
  const existing = state.sessions.get(id);
  const next = toSessionRecordState(raw, existing);
  if (!next) return null;
  const withRead = applyReadStateToSession(next, state.readStates.get(id));
  if (!existing || !sameSessionRecord(existing, withRead)) {
    const sessions = new Map(state.sessions);
    sessions.set(id, withRead);
    sessionStore.setState({ sessions });
  }
  return withRead;
}

function removeSessionLocal(sessionId: string): void {
  pendingChatEvents.delete(sessionId);
  const state = sessionStore.getState();
  const sessions = new Map(state.sessions);
  sessions.delete(sessionId);
  const readStates = new Map(state.readStates);
  readStates.delete(sessionId);
  const messagesBySession = new Map(state.messagesBySession);
  messagesBySession.delete(sessionId);
  const omitKey = <T,>(record: Record<string, T>): Record<string, T> => {
    const next = { ...record };
    delete next[sessionId];
    return next;
  };
  sessionStore.setState({
    sessions,
    readStates,
    messagesBySession,
    messagesLoaded: omitKey(state.messagesLoaded),
    messagesLoading: omitKey(state.messagesLoading),
    messagesError: omitKey(state.messagesError),
    runningSessions: omitKey(state.runningSessions),
    sendErrors: omitKey(state.sendErrors),
    lastUserMessage: omitKey(state.lastUserMessage),
    activeSessionId: state.activeSessionId === sessionId ? null : state.activeSessionId,
    gridSelectedIds: state.gridSelectedIds.filter((id) => id !== sessionId),
    editingSessionId: state.editingSessionId === sessionId ? null : state.editingSessionId,
  });
}

function patchChangesSession(existing: SessionRecordState, patch: Partial<SessionRecordState>): boolean {
  const record = existing as unknown as Record<string, unknown>;
  for (const key of Object.keys(patch) as Array<keyof SessionRecordState>) {
    if (!Object.is(record[key], patch[key])) return true;
  }
  return false;
}

function sameSessionRecord(left: SessionRecordState, right: SessionRecordState): boolean {
  if (left === right) return true;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  const leftRecord = left as unknown as Record<string, unknown>;
  const rightRecord = right as unknown as Record<string, unknown>;
  for (const key of leftKeys) {
    if (!Object.is(leftRecord[key], rightRecord[key])) return false;
  }
  return true;
}

function updateSessionLocal(sessionId: string, patch: Partial<SessionRecordState>): void {
  const state = sessionStore.getState();
  const existing = state.sessions.get(sessionId);
  if (!existing || !patchChangesSession(existing, patch)) return;
  const sessions = new Map(state.sessions);
  sessions.set(sessionId, { ...existing, ...patch });
  sessionStore.setState({ sessions });
}

function applyRepositoryNames(value: unknown): void {
  const list = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.repositories)
      ? value.repositories
      : [];
  const names: Record<string, string> = {};
  for (const entry of list) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || entry.id.length === 0) continue;
    const label =
      typeof entry.name === 'string' && entry.name.trim().length > 0
        ? entry.name.trim()
        : typeof entry.fullName === 'string' && entry.fullName.trim().length > 0
          ? entry.fullName.trim()
          : entry.id;
    names[entry.id] = label;
  }
  if (Object.keys(names).length > 0) sessionStore.setState({ repositoryNames: names });
}

function applyWorkspaceNames(value: unknown): void {
  const list = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.workspaces)
      ? value.workspaces
      : [];
  const names: Record<string, string> = {};
  const workspaces: Record<string, SessionWorkspaceInfo> = {};
  for (const entry of list) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || entry.id.length === 0) continue;
    const path =
      typeof entry.path === 'string' && entry.path.length > 0
        ? entry.path
        : typeof entry.displayPath === 'string' && entry.displayPath.length > 0
          ? entry.displayPath
          : null;
    const label =
      typeof entry.name === 'string' && entry.name.trim().length > 0
        ? entry.name.trim()
        : path ?? entry.id;
    names[entry.id] = label;
    workspaces[entry.id] = { id: entry.id, name: label, path };
  }
  if (Object.keys(names).length > 0) {
    const currentSessions = sessionStore.getState().sessions;
    let sessions: Map<string, SessionRecordState> | null = null;
    for (const [id, session] of currentSessions) {
      if (!session.workspaceId) continue;
      const info = workspaces[session.workspaceId];
      if (!info) continue;
      if (session.workspace?.name === info.name && session.workspace?.path === info.path) continue;
      sessions ??= new Map(currentSessions);
      sessions.set(id, {
        ...session,
        workspaceName: info.name,
        workspacePath: info.path,
        workspace: info,
      });
    }
    sessionStore.setState(sessions ? { workspaceNames: names, workspaces, sessions } : { workspaceNames: names, workspaces });
  }
}

let loadPromise: Promise<void> | null = null;
let lastLoadAt = 0;

async function loadSessions(force = false): Promise<void> {
  const state = sessionStore.getState();
  if (loadPromise && !force) return loadPromise;
  if (!force && state.loading) return;
  if (!force && state.loaded && Date.now() - lastLoadAt < 1000) return;
  lastLoadAt = Date.now();
  sessionStore.setState({ loading: true });
  const run = (async () => {
    try {
      const [sessionResult, repositoryResult, workspaceResult] = await Promise.allSettled([
        wsInvoke<SessionReadStatesResponse & { sessions?: unknown }>(
          SESSION_COMMANDS.listGeneralChatSessions,
          {},
          { timeoutMs: 8000 },
        ),
        wsInvoke<unknown>('list_repositories', {}, { timeoutMs: 8000 }),
        wsInvoke<unknown>('list_workspaces', { include_archived: true }, { timeoutMs: 8000 }),
      ]);
      if (repositoryResult.status === 'fulfilled') applyRepositoryNames(repositoryResult.value);
      if (workspaceResult.status === 'fulfilled') applyWorkspaceNames(workspaceResult.value);
      if (sessionResult.status !== 'fulfilled') throw sessionResult.reason;
      const response = sessionResult.value;
      const list = Array.isArray(response?.sessions)
        ? response.sessions
        : Array.isArray(response as unknown)
          ? (response as unknown)
          : [];
      applySessionList(list, response?.states);
    } catch (error) {
      sessionStore.setState({
        loading: false,
        loaded: true,
        loadError: error instanceof Error ? error.message : String(error),
      });
    } finally {
      loadPromise = null;
    }
  })();
  loadPromise = run;
  return run;
}

async function createSession(params: CreateSessionParams = {}): Promise<CreateSessionResponse> {
  const response = await wsInvoke<CreateSessionResponse>(SESSION_COMMANDS.createSession, params);
  const workspaceId = typeof params.workspace_id === 'string' ? params.workspace_id : typeof params.workspaceId === 'string' ? params.workspaceId : undefined;
  if (response?.session) upsertSession(workspaceId && !response.session.workspaceId ? { ...response.session, workspaceId } : response.session);
  return response;
}

async function createSessionInWorkspace(
  workspaceId: string,
  params: Omit<CreateSessionParams, 'workspace_id' | 'workspaceId'> = {},
): Promise<CreateSessionResponse> {
  const trimmed = workspaceId.trim();
  if (!trimmed) throw new Error('workspaceId is required');
  const response = await createSession({ ...params, workspace_id: trimmed });
  const sessionId = response?.session_id;
  if (sessionId) {
    sessionStore.setState({ activeSessionId: sessionId, activeWorkspaceId: trimmed });
  }
  return response;
}

async function renameSession(sessionId: string, title: string): Promise<void> {
  const trimmed = title.trim();
  if (trimmed.length === 0) throw new Error('Rename needs a name');
  const previous = sessionStore.getState().sessions.get(sessionId)?.title;
  updateSessionLocal(sessionId, { title: trimmed });
  try {
    const response = await wsInvoke<RenameSessionResponse>(SESSION_COMMANDS.renameSession, {
      session_id: sessionId,
      title: trimmed,
    });
    if (response?.session) upsertSession(response.session);
  } catch (error) {
    updateSessionLocal(sessionId, { title: previous });
    throw error;
  }
}

async function deleteSession(sessionId: string): Promise<void> {
  const previous = sessionStore.getState().sessions.get(sessionId);
  removeSessionLocal(sessionId);
  try {
    await wsInvoke<DeleteSessionResponse>(SESSION_COMMANDS.deleteSession, { session_id: sessionId });
  } catch (error) {
    if (previous) {
      const sessions = new Map(sessionStore.getState().sessions);
      sessions.set(sessionId, previous);
      sessionStore.setState({ sessions });
    }
    throw error;
  }
}

async function archiveSession(sessionId: string, archived = true): Promise<void> {
  const previous = sessionStore.getState().sessions.get(sessionId);
  const now = new Date().toISOString();
  updateSessionLocal(sessionId, {
    archivedAt: archived ? now : null,
    ...(archived ? { pinned: false, hasUnread: false, unread: false } : {}),
  });
  try {
    const command = archived ? SESSION_COMMANDS.archiveSession : SESSION_COMMANDS.restoreSession;
    const response = await wsInvoke<ArchiveSessionResponse>(command, { session_id: sessionId });
    if (response?.session) upsertSession(response.session);
  } catch (error) {
    if (previous) updateSessionLocal(sessionId, previous);
    throw error;
  }
}

async function forkSession(sessionId: string, extras: Record<string, unknown> = {}): Promise<ForkSessionResponse> {
  const response = await wsInvoke<ForkSessionResponse>(SESSION_COMMANDS.forkSession, {
    session_id: sessionId,
    ...extras,
  });
  if (response?.session) upsertSession(response.session);
  return response;
}

async function abortSession(sessionId: string): Promise<void> {
  flushChatEventQueue();
  const state = sessionStore.getState();
  const previous = state.sessions.get(sessionId);
  updateSessionLocal(sessionId, { isRunning: false, isLoading: false, status: 'interrupted', wasInterrupted: true, interruptionReason: 'Aborted' });
  const messages = state.messagesBySession.get(sessionId);
  if (messages) {
    const settled = messages.map((message) =>
      message.status === 'streaming' || message.status === 'running'
        ? { ...message, status: message.status === 'streaming' && message.content.length > 0 ? 'interrupted' : 'cancelled' }
        : message,
    );
    const messagesBySession = new Map(state.messagesBySession);
    messagesBySession.set(sessionId, settled);
    sessionStore.setState({ messagesBySession, runningSessions: { ...state.runningSessions, [sessionId]: false } });
  } else {
    sessionStore.setState({ runningSessions: { ...state.runningSessions, [sessionId]: false } });
  }
  try {
    await wsInvoke<AbortSessionResponse>(SESSION_COMMANDS.abortSession, { session_id: sessionId });
  } catch (error) {
    if (previous) updateSessionLocal(sessionId, previous);
    sessionStore.setState({ runningSessions: { ...sessionStore.getState().runningSessions, [sessionId]: true } });
    throw error;
  }
}

function setSessionRunning(sessionId: string, running: boolean): void {
  const state = sessionStore.getState();
  if (state.runningSessions[sessionId] === running) return;
  sessionStore.setState({ runningSessions: { ...state.runningSessions, [sessionId]: running } });
}

async function loadSession(sessionId: string): Promise<SessionRecordState | null> {
  if (!sessionId) return null;
  try {
    const response = await wsInvoke<GetSessionResponse>(SESSION_COMMANDS.getSession, { session_id: sessionId }, { timeoutMs: 8000 });
    const session = response?.session ? upsertSession(response.session) : null;
    if (session) {
      const running = session.isRunning === true || session.status === 'working' || session.status === 'loading';
      setSessionRunning(sessionId, running);
    }
    return session ?? sessionStore.getState().sessions.get(sessionId) ?? null;
  } catch {
    return sessionStore.getState().sessions.get(sessionId) ?? null;
  }
}

async function loadSessionMessages(sessionId: string, force = false): Promise<void> {
  if (!sessionId) return;
  flushChatEventQueue();
  const state = sessionStore.getState();
  if (!force && (state.messagesLoading[sessionId] || state.messagesLoaded[sessionId])) return;
  if (force && state.messagesLoading[sessionId]) return;
  sessionStore.setState({
    messagesLoading: { ...sessionStore.getState().messagesLoading, [sessionId]: true },
    messagesError: { ...sessionStore.getState().messagesError, [sessionId]: null },
  });
  try {
    const response = await wsInvoke<unknown>(
      SESSION_COMMANDS.listSessionMessages,
      { session_id: sessionId },
      { timeoutMs: 10000 },
    );
    const fetched = normalizeStoredMessages(response, sessionId);
    const latest = sessionStore.getState();
    const live = latest.runningSessions[sessionId] === true;
    const current = latest.messagesBySession.get(sessionId) ?? [];
    const nextMessages = live && current.length > fetched.length ? current : fetched;
    const messagesBySession = new Map(latest.messagesBySession);
    messagesBySession.set(sessionId, nextMessages);
    sessionStore.setState({
      messagesBySession,
      messagesLoaded: { ...latest.messagesLoaded, [sessionId]: true },
      messagesLoading: { ...latest.messagesLoading, [sessionId]: false },
      messagesError: { ...latest.messagesError, [sessionId]: null },
    });
  } catch (error) {
    sessionStore.setState({
      messagesLoading: { ...sessionStore.getState().messagesLoading, [sessionId]: false },
      messagesLoaded: { ...sessionStore.getState().messagesLoaded, [sessionId]: true },
      messagesError: {
        ...sessionStore.getState().messagesError,
        [sessionId]: error instanceof Error ? error.message : String(error),
      },
    });
  }
}

export interface SessionPreferencesUpdate {
  modelId?: string;
  reasoningEffort?: SessionReasoningEffort | string | null;
  contextWindow?: number | string | null;
  mode?: string;
}

export interface SendChatMessageOptions {
  modelId?: string;
  mode?: string;
  workspaceId?: string;
  attachments?: unknown[];
  reasoningEffort?: SessionReasoningEffort;
  contextWindow?: number | null;
}

async function sendMessage(
  sessionId: string,
  text: string,
  options: SendChatMessageOptions = {},
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = text.trim();
  if (!sessionId || !trimmed) return { ok: false, error: 'Message text is required' };
  const state = sessionStore.getState();
  sessionStore.setState({
    sendErrors: { ...state.sendErrors, [sessionId]: null },
    lastUserMessage: {
      ...state.lastUserMessage,
      [sessionId]: { text: trimmed, ...(options.modelId ? { modelId: options.modelId } : {}) },
    },
  });
  updateSessionLocal(sessionId, { status: 'working', isRunning: true, hasUnread: false });
  setSessionRunning(sessionId, true);
  try {
    await wsInvoke<SendMessageResponse>(
      SESSION_COMMANDS.sendMessage,
      {
        session_id: sessionId,
        text: trimmed,
        content: trimmed,
        mode: options.mode ?? 'interactive',
        ...(options.modelId ? { model_id: options.modelId, model: options.modelId } : {}),
        ...(options.reasoningEffort
          ? { reasoningEffort: options.reasoningEffort, reasoning_effort: options.reasoningEffort }
          : {}),
        ...(options.contextWindow !== undefined
          ? { contextWindow: options.contextWindow, context_window: options.contextWindow }
          : {}),
        ...(options.workspaceId ? { workspaceId: options.workspaceId } : {}),
        ...(options.attachments && options.attachments.length > 0 ? { attachments: options.attachments } : {}),
      },
      { timeoutMs: 20000 },
    );
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    sessionStore.setState({ sendErrors: { ...sessionStore.getState().sendErrors, [sessionId]: message } });
    setSessionRunning(sessionId, false);
    updateSessionLocal(sessionId, { status: 'failed', isRunning: false });
    return { ok: false, error: message };
  }
}

async function retryLastMessage(sessionId: string): Promise<{ ok: boolean; error?: string }> {
  flushChatEventQueue();
  const state = sessionStore.getState();
  const last = state.lastUserMessage[sessionId];
  if (!last) {
    const messages = state.messagesBySession.get(sessionId) ?? [];
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === 'user') {
        return sendMessage(sessionId, messages[index].content, { modelId: state.activeModelId ?? undefined });
      }
    }
    return { ok: false, error: 'Nothing to retry' };
  }
  const current = state.messagesBySession.get(sessionId);
  if (current) {
    let end = current.length;
    while (end > 0 && (current[end - 1].kind === 'error' || current[end - 1].status === 'error')) end -= 1;
    const messagesBySession = new Map(state.messagesBySession);
    messagesBySession.set(sessionId, current.slice(0, end));
    sessionStore.setState({ messagesBySession });
  }
  return sendMessage(sessionId, last.text, { modelId: last.modelId ?? state.activeModelId ?? undefined });
}

export interface EditChatMessageOptions {
  revertCode?: boolean;
  restart?: boolean;
  modelId?: string;
}

export interface EditChatMessageResult {
  ok: boolean;
  error?: string;
  revertedFiles?: RevertedFile[];
  revertibleFiles?: string[];
  warnings?: string[];
  restarted?: boolean;
  removedMessageIds?: string[];
  session?: SessionRecord | null;
}

export interface RevertChatFilesResult {
  ok: boolean;
  error?: string;
  revertedFiles: RevertedFile[];
  warnings: string[];
}

function normalizeRevertibleFiles(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const paths: string[] = [];
  for (const entry of raw) {
    const path =
      typeof entry === 'string'
        ? entry.trim()
        : isRecord(entry) && typeof entry.path === 'string'
          ? entry.path.trim()
          : '';
    if (path.length > 0 && !paths.includes(path)) paths.push(path);
  }
  return paths;
}

async function editMessage(
  sessionId: string,
  messageId: string,
  text: string,
  options: EditChatMessageOptions = {},
): Promise<EditChatMessageResult> {
  const trimmed = text.trim();
  if (!sessionId || !messageId || !trimmed) return { ok: false, error: 'Message text is required' };
  flushChatEventQueue();
  const state = sessionStore.getState();
  const previousMessages = state.messagesBySession.get(sessionId);
  const previousSession = state.sessions.get(sessionId);
  const previousRunning = state.runningSessions[sessionId] === true;
  sessionStore.setState({
    sendErrors: { ...state.sendErrors, [sessionId]: null },
    lastUserMessage: {
      ...state.lastUserMessage,
      [sessionId]: { text: trimmed, ...(options.modelId ? { modelId: options.modelId } : {}) },
    },
  });
  const currentMessages = previousMessages ?? [];
  const targetIndex = currentMessages.findIndex((message) => message.id === messageId);
  if (targetIndex >= 0) {
    const nextMessages = currentMessages.slice(0, targetIndex + 1);
    nextMessages[targetIndex] = { ...nextMessages[targetIndex], content: trimmed };
    const messagesBySession = new Map(state.messagesBySession);
    messagesBySession.set(sessionId, nextMessages);
    sessionStore.setState({ messagesBySession });
  }
  updateSessionLocal(sessionId, { status: 'working', isRunning: true, hasUnread: false });
  setSessionRunning(sessionId, true);
  try {
    const response = await wsInvoke<EditSessionMessageResponse>(
      SESSION_COMMANDS.editMessage,
      {
        session_id: sessionId,
        message_id: messageId,
        text: trimmed,
        content: trimmed,
        revertCode: options.revertCode === true,
        ...(options.restart === false ? { restart: false } : {}),
        ...(options.modelId ? { model_id: options.modelId, model: options.modelId } : {}),
      },
      { timeoutMs: 20000 },
    );
    const restarted = response?.restarted === true;
    const removedIds = new Set(Array.isArray(response?.removed_message_ids) ? response.removed_message_ids : []);
    const latest = sessionStore.getState();
    const restartedMessages = latest.messagesBySession.get(sessionId) ?? [];
    const trimmedMessages =
      targetIndex >= 0
        ? restartedMessages.slice(0, targetIndex + 1)
        : restartedMessages.filter((message) => !removedIds.has(message.id));
    if (targetIndex >= 0) {
      const edited = trimmedMessages[targetIndex];
      trimmedMessages[targetIndex] = {
        ...edited,
        content: typeof response?.text === 'string' && response.text.length > 0 ? response.text : trimmed,
      };
    }
    const messagesBySession = new Map(latest.messagesBySession);
    messagesBySession.set(sessionId, trimmedMessages);
    sessionStore.setState({ messagesBySession });
    if (response?.session) upsertSession(response.session);
    const status = restarted ? 'working' : 'idle';
    updateSessionLocal(sessionId, { status, isRunning: restarted, hasUnread: false });
    setSessionRunning(sessionId, restarted);
    const revertibleRaw = (response as (EditSessionMessageResponse & { revertible_files?: unknown }) | null)
      ?.revertible_files;
    return {
      ok: true,
      revertedFiles: Array.isArray(response?.reverted_files) ? response.reverted_files : [],
      revertibleFiles: normalizeRevertibleFiles(revertibleRaw),
      warnings: Array.isArray(response?.warnings) ? response.warnings : [],
      restarted,
      removedMessageIds: Array.isArray(response?.removed_message_ids) ? response.removed_message_ids : [],
      session: response?.session ?? null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const rollback = new Map(sessionStore.getState().messagesBySession);
    if (previousMessages === undefined) rollback.delete(sessionId);
    else rollback.set(sessionId, previousMessages);
    sessionStore.setState({
      messagesBySession: rollback,
      sendErrors: { ...sessionStore.getState().sendErrors, [sessionId]: message },
    });
    if (previousSession) {
      updateSessionLocal(sessionId, { status: previousSession.status, isRunning: previousSession.isRunning });
    } else {
      updateSessionLocal(sessionId, { status: 'failed', isRunning: false });
    }
    setSessionRunning(sessionId, previousRunning);
    return { ok: false, error: message };
  }
}

async function revertFiles(sessionId: string, files: string[]): Promise<RevertChatFilesResult> {
  const targets = files.map((entry) => entry.trim()).filter((entry) => entry.length > 0);
  if (!sessionId || targets.length === 0) {
    return { ok: false, error: 'Files are required', revertedFiles: [], warnings: [] };
  }
  try {
    const response = await wsInvoke<{ reverted_files?: RevertedFile[]; warnings?: string[] }>(
      'session_revert_files',
      { session_id: sessionId, files: targets },
    );
    return {
      ok: true,
      revertedFiles: Array.isArray(response?.reverted_files) ? response.reverted_files : [],
      warnings: Array.isArray(response?.warnings) ? response.warnings : [],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: message, revertedFiles: [], warnings: [] };
  }
}

async function loadModels(force = false): Promise<void> {
  const state = sessionStore.getState();
  if (!force && state.modelsLoaded) return;
  try {
    const response = await wsInvoke<SessionsModelsResponse>(SESSION_COMMANDS.sessionsModels, {}, { timeoutMs: 8000 });
    const models = Array.isArray(response?.models) ? response.models : [];
    sessionStore.setState({
      models,
      activeModelId: typeof response?.active_model === 'string' && response.active_model.length > 0 ? response.active_model : null,
      modelsLoaded: true,
    });
  } catch {
    sessionStore.setState({ models: [], activeModelId: null, modelsLoaded: true });
  }
}

function isChatActivityEvent(event: SessionChatEvent): boolean {
  const canonicalType = typeof event.type === 'string' ? event.type : '';
  const sourceType = typeof event.source_type === 'string' ? event.source_type : canonicalType;
  return (
    canonicalType === 'user_message' ||
    canonicalType === 'message_delta' ||
    canonicalType === 'tool_call' ||
    sourceType === 'user.message' ||
    sourceType === 'assistant.message_delta' ||
    sourceType === 'tool.execution_start' ||
    sourceType === 'assistant.turn_start'
  );
}

function applyChatEventBatch(sessionId: string, events: SessionChatEvent[]): void {
  if (!sessionId || events.length === 0) return;
  const state = sessionStore.getState();
  let messages = state.messagesBySession.get(sessionId) ?? [];
  let messagesApplied = false;
  let running: boolean | undefined;
  let sessionTitle: string | undefined;
  let activity = false;
  for (const event of events) {
    const result = applyChatEvent(messages, sessionId, event);
    if (result.messages) {
      messages = result.messages;
      messagesApplied = true;
    }
    if (result.running !== undefined) running = result.running;
    if (result.sessionTitle) sessionTitle = result.sessionTitle;
    if (isChatActivityEvent(event)) activity = true;
  }
  const updates: Partial<SessionStoreState> = {};
  if (messagesApplied) {
    const messagesBySession = new Map(state.messagesBySession);
    messagesBySession.set(sessionId, messages);
    updates.messagesBySession = messagesBySession;
    updates.messagesLoaded = { ...state.messagesLoaded, [sessionId]: true };
    updates.messagesError = { ...state.messagesError, [sessionId]: null };
  }
  if (running !== undefined) {
    updates.runningSessions = { ...state.runningSessions, [sessionId]: running };
  }
  if (activity) {
    updates.sendErrors = { ...state.sendErrors, [sessionId]: null };
  }
  const existingSession = state.sessions.get(sessionId);
  const sessionPatch: Partial<SessionRecordState> = {};
  if (sessionTitle) sessionPatch.title = sessionTitle;
  if (running === true) {
    sessionPatch.status = 'working';
    sessionPatch.isRunning = true;
    sessionPatch.hasUnread = false;
  }
  if (existingSession && patchChangesSession(existingSession, sessionPatch)) {
    const sessions = new Map(state.sessions);
    sessions.set(sessionId, { ...existingSession, ...sessionPatch });
    updates.sessions = sessions;
  }
  if (running === true && existingSession?.hasUnread) {
    const readStates = new Map(state.readStates);
    readStates.set(sessionId, {
      session_id: sessionId,
      is_read: true,
      host_id: 'local',
      updated_at: new Date().toISOString(),
    });
    updates.readStates = readStates;
  }
  if (Object.keys(updates).length > 0) sessionStore.setState(updates);
}

const pendingChatEvents = new Map<string, SessionChatEvent[]>();
let chatFlushScheduled = false;

export function flushChatEventQueue(): void {
  chatFlushScheduled = false;
  if (pendingChatEvents.size === 0) return;
  const batches = Array.from(pendingChatEvents.entries());
  pendingChatEvents.clear();
  for (const [sessionId, events] of batches) applyChatEventBatch(sessionId, events);
}

function scheduleChatEventFlush(): void {
  if (chatFlushScheduled) return;
  chatFlushScheduled = true;
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => flushChatEventQueue());
    return;
  }
  queueMicrotask(() => flushChatEventQueue());
}

function applyChatEventToSession(sessionId: string, event: SessionChatEvent): void {
  if (!sessionId) return;
  const queued = pendingChatEvents.get(sessionId);
  if (queued) queued.push(event);
  else pendingChatEvents.set(sessionId, [event]);
  scheduleChatEventFlush();
}

async function setSessionPreferences(sessionId: string, update: SessionPreferencesUpdate): Promise<void> {
  const existing = sessionStore.getState().sessions.get(sessionId);
  if (!existing) return;
  const previousEffort = existing.reasoningEffort;
  const previousContext = existing.contextWindow;
  const previousModel = existing.modelId ?? existing.model;
  const previousMode = existing.currentMode;
  const effortProvided = 'reasoningEffort' in update;
  const contextProvided = 'contextWindow' in update;
  const modelValue = typeof update.modelId === 'string' && update.modelId.trim().length > 0
    ? update.modelId.trim()
    : undefined;
  const modelProvided = modelValue !== undefined;
  const modeValue = typeof update.mode === 'string' && update.mode.trim().length > 0
    ? update.mode.trim()
    : undefined;
  const modeProvided = modeValue !== undefined;
  const effortValue = effortProvided ? normalizeReasoningEffort(update.reasoningEffort) : undefined;
  const contextValue = contextProvided
    ? normalizeContextWindowSelection(update.contextWindow) ?? null
    : undefined;
  const optimistic: Partial<SessionRecordState> = {};
  if (effortProvided) optimistic.reasoningEffort = effortValue;
  if (contextProvided) optimistic.contextWindow = contextValue;
  if (modelProvided) {
    optimistic.modelId = modelValue;
    optimistic.model = modelValue;
  }
  if (modeProvided) optimistic.currentMode = modeValue;
  updateSessionLocal(sessionId, optimistic);
  try {
    const response = await wsInvoke<SetSessionPreferencesResponse>(SESSION_COMMANDS.setSessionPreferences, {
      session_id: sessionId,
      ...(effortProvided ? { reasoningEffort: effortValue ?? null } : {}),
      ...(contextProvided ? { contextWindow: contextValue } : {}),
      ...(modelProvided ? { model_id: modelValue, model: modelValue } : {}),
      ...(modeProvided ? { mode: modeValue } : {}),
    });
    if (response?.session) upsertSession(response.session);
  } catch (error) {
    const rollback: Partial<SessionRecordState> = {};
    if (effortProvided) rollback.reasoningEffort = previousEffort;
    if (contextProvided) rollback.contextWindow = previousContext;
    if (modelProvided) {
      rollback.modelId = previousModel;
      rollback.model = previousModel;
    }
    if (modeProvided) rollback.currentMode = previousMode;
    updateSessionLocal(sessionId, rollback);
    throw error;
  }
}

async function setSessionPinned(sessionId: string, pinned: boolean): Promise<void> {
  const previous = sessionStore.getState().sessions.get(sessionId)?.pinned;
  updateSessionLocal(sessionId, { pinned });
  try {
    await wsInvoke(SESSION_COMMANDS.setSessionPinned, { session_id: sessionId, pinned });
  } catch (error) {
    updateSessionLocal(sessionId, { pinned: previous });
    throw error;
  }
}

function setSessionReadStateLocal(sessionId: string, isRead: boolean): void {
  applyReadState(sessionId, isRead);
}

async function setSessionReadState(sessionId: string, isRead: boolean): Promise<void> {
  applyReadState(sessionId, isRead);
  try {
    await wsInvoke<SetSessionReadStateResponse>(
      SESSION_COMMANDS.setSessionReadState,
      { session_id: sessionId, is_read: isRead },
      { queueIfDisconnected: false, timeoutMs: 5000 },
    );
  } catch {
    // Read-state sync is best effort; the next session_read_states sync reconciles it.
  }
}

function setActiveSession(sessionId: string | null): void {
  const session = sessionId ? sessionStore.getState().sessions.get(sessionId) : undefined;
  sessionStore.setState({
    activeSessionId: sessionId,
    ...(session?.workspaceId ? { activeWorkspaceId: session.workspaceId } : sessionId === null ? { activeWorkspaceId: null } : {}),
  });
}

function openSession(sessionId: string): void {
  const session = sessionStore.getState().sessions.get(sessionId);
  sessionStore.setState({
    activeSessionId: sessionId,
    ...(session?.workspaceId ? { activeWorkspaceId: session.workspaceId } : {}),
  });
  if (session?.hasUnread) void setSessionReadState(sessionId, true);
}

function setActiveWorkspace(workspaceId: string | null): void {
  sessionStore.setState({ activeWorkspaceId: workspaceId });
}

function switchWorkspace(workspaceId: string | null): SessionRecordState | null {
  const state = sessionStore.getState();
  sessionStore.setState({ activeWorkspaceId: workspaceId });
  if (!workspaceId) return null;
  const sessions = Array.from(state.sessions.values())
    .filter((session) => session.workspaceId === workspaceId && session.archivedAt == null)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const latest = sessions[0] ?? null;
  if (latest) sessionStore.setState({ activeSessionId: latest.id });
  return latest;
}

async function markAllSessionsRead(): Promise<void> {
  const state = sessionStore.getState();
  const sessions = new Map(state.sessions);
  const readStates = new Map(state.readStates);
  const now = new Date().toISOString();
  for (const [id, session] of sessions) {
    readStates.set(id, { session_id: id, is_read: true, host_id: 'local', updated_at: now });
    sessions.set(id, applyReadStateToSession(session, readStates.get(id)));
  }
  sessionStore.setState({ sessions, readStates });
  try {
    await wsInvoke(SESSION_COMMANDS.markAllSessionsRead, {}, { queueIfDisconnected: false, timeoutMs: 5000 });
  } catch {
    // Reconciled on the next session_read_states sync.
  }
}

function setViewMode(viewMode: SessionViewMode): void {
  sessionStore.setState({ viewMode });
}

function setSortMode(sortMode: SessionSortMode): void {
  sessionStore.setState({ sortMode });
}

function toggleStatusFilter(value: SessionStatusFilter): void {
  const state = sessionStore.getState();
  sessionStore.setState({ statusFilters: patchFilterList(state.statusFilters, value, !state.statusFilters.includes(value)) });
}

function togglePullRequestFilter(value: SessionPullRequestFilter): void {
  const state = sessionStore.getState();
  sessionStore.setState({
    pullRequestFilters: patchFilterList(state.pullRequestFilters, value, !state.pullRequestFilters.includes(value)),
  });
}

function toggleEnvironmentFilter(value: SessionEnvironmentFilter): void {
  const state = sessionStore.getState();
  sessionStore.setState({
    environmentFilters: patchFilterList(state.environmentFilters, value, !state.environmentFilters.includes(value)),
  });
}

function toggleSourceFilter(value: SessionSourceFilter): void {
  const state = sessionStore.getState();
  sessionStore.setState({ sourceFilters: patchFilterList(state.sourceFilters, value, !state.sourceFilters.includes(value)) });
}

function toggleDetailField(field: SessionDetailField): void {
  const state = sessionStore.getState();
  sessionStore.setState({ detailFields: patchDetailField(state.detailFields, field, !state.detailFields.includes(field)) });
}

function resetFilters(): void {
  sessionStore.setState({
    statusFilters: [],
    pullRequestFilters: [],
    environmentFilters: [],
    sourceFilters: [],
  });
}

function toggleSessionCollapsed(sessionId: string): void {
  const state = sessionStore.getState();
  const collapsedIds = { ...state.collapsedIds };
  if (collapsedIds[sessionId]) delete collapsedIds[sessionId];
  else collapsedIds[sessionId] = true;
  sessionStore.setState({ collapsedIds });
}

function setSessionsCollapsed(sessionIds: string[], collapsed: boolean): void {
  const state = sessionStore.getState();
  const collapsedIds = { ...state.collapsedIds };
  for (const id of sessionIds) {
    if (collapsed) collapsedIds[id] = true;
    else delete collapsedIds[id];
  }
  sessionStore.setState({ collapsedIds });
}

function toggleSectionCollapsed(sectionId: string): void {
  const state = sessionStore.getState();
  const collapsed = state.collapsedSectionIds.includes(sectionId);
  sessionStore.setState({
    collapsedSectionIds: collapsed
      ? state.collapsedSectionIds.filter((id) => id !== sectionId)
      : [...state.collapsedSectionIds, sectionId],
  });
}

function setSectionsCollapsed(sectionIds: string[], collapsed: boolean): void {
  const state = sessionStore.getState();
  if (collapsed) {
    sessionStore.setState({ collapsedSectionIds: [...new Set([...state.collapsedSectionIds, ...sectionIds])] });
  } else {
    const remove = new Set(sectionIds);
    sessionStore.setState({ collapsedSectionIds: state.collapsedSectionIds.filter((id) => !remove.has(id)) });
  }
}

function hideSession(sessionId: string): void {
  const state = sessionStore.getState();
  if (state.hiddenSessionIds.includes(sessionId)) return;
  sessionStore.setState({ hiddenSessionIds: [...state.hiddenSessionIds, sessionId] });
}

function unhideSession(sessionId: string): void {
  sessionStore.setState({ hiddenSessionIds: sessionStore.getState().hiddenSessionIds.filter((id) => id !== sessionId) });
}

function setEditingSession(sessionId: string | null): void {
  sessionStore.setState({ editingSessionId: sessionId });
}

function setRenameBlurGuard(sessionId: string | null): void {
  sessionStore.setState({ renameBlurGuardId: sessionId });
}

function addGridSession(sessionId: string): void {
  const state = sessionStore.getState();
  if (state.gridSelectedIds.includes(sessionId)) return;
  sessionStore.setState({
    gridSelectedIds: [...state.gridSelectedIds.slice(-5), sessionId],
    pendingNavigationPath: null,
  });
}

function removeGridSession(sessionId: string): void {
  const state = sessionStore.getState();
  if (!state.gridSelectedIds.includes(sessionId)) return;
  sessionStore.setState({
    gridSelectedIds: state.gridSelectedIds.filter((id) => id !== sessionId),
    pendingNavigationPath: null,
  });
}

function replaceGridSession(previousId: string, nextId: string): void {
  const state = sessionStore.getState();
  const index = state.gridSelectedIds.indexOf(previousId);
  if (index === -1 || previousId === nextId) return;
  const next = [...state.gridSelectedIds];
  next[index] = nextId;
  sessionStore.setState({
    gridSelectedIds: [...new Set(next)],
    pendingNavigationPath: null,
  });
}

function setGridSelection(sessionIds: string[]): void {
  sessionStore.setState({ gridSelectedIds: [...new Set(sessionIds)].slice(0, 6), pendingNavigationPath: null });
}

function openSessionsInGrid(sessionIds: string[]): void {
  const valid = sessionIds.filter((id) => sessionStore.getState().sessions.has(id));
  sessionStore.setState({ gridSelectedIds: valid.slice(0, 6), pendingNavigationPath: null });
}

function clearGridForNavigation(path: string): void {
  const state = sessionStore.getState();
  sessionStore.setState({
    gridSelectedIds: [],
    pendingNavigationPath: state.gridSelectedIds.length >= 2 ? path : null,
  });
}

function clearGridSelection(): void {
  const state = sessionStore.getState();
  sessionStore.setState({ gridSelectedIds: [], pendingNavigationPath: null, activeSessionId: state.activeSessionId });
}

export const sessionActions = {
  loadSessions,
  refreshSessions: () => loadSessions(true),
  createSession,
  createSessionInWorkspace,
  setActiveWorkspace,
  switchWorkspace,
  renameSession,
  deleteSession,
  archiveSession,
  restoreSession: (sessionId: string) => archiveSession(sessionId, false),
  forkSession,
  abortSession,
  abortRun: abortSession,
  loadSession,
  loadSessionMessages,
  sendMessage,
  retryLastMessage,
  editMessage,
  revertFiles,
  loadModels,
  applyChatEventToSession,
  flushChatEventQueue,
  setSessionPreferences,
  setSessionPinned,
  setSessionReadState,
  setSessionReadStateLocal,
  markSessionAsRead: (sessionId: string) => setSessionReadState(sessionId, true),
  markSessionAsUnread: (sessionId: string) => setSessionReadState(sessionId, false),
  markAllSessionsRead,
  setActiveSession,
  openSession,
  upsertSession,
  updateSessionLocal,
  removeSessionLocal,
  setViewMode,
  setSortMode,
  toggleStatusFilter,
  togglePullRequestFilter,
  toggleEnvironmentFilter,
  toggleSourceFilter,
  toggleDetailField,
  resetFilters,
  toggleSessionCollapsed,
  setSessionsCollapsed,
  toggleSectionCollapsed,
  setSectionsCollapsed,
  hideSession,
  unhideSession,
  setEditingSession,
  setRenameBlurGuard,
  addGridSession,
  removeGridSession,
  replaceGridSession,
  setGridSelection,
  openSessionsInGrid,
  clearGridForNavigation,
  clearGridSelection,
  applyReadStates,
};

export type SessionActions = typeof sessionActions;

sessionStore.subscribe((state, previous) => {
  if (
    state.viewMode !== previous.viewMode ||
    state.sortMode !== previous.sortMode ||
    state.statusFilters !== previous.statusFilters ||
    state.pullRequestFilters !== previous.pullRequestFilters ||
    state.environmentFilters !== previous.environmentFilters ||
    state.sourceFilters !== previous.sourceFilters ||
    state.detailFields !== previous.detailFields ||
    state.collapsedIds !== previous.collapsedIds ||
    state.collapsedSectionIds !== previous.collapsedSectionIds ||
    state.hiddenSessionIds !== previous.hiddenSessionIds
  ) {
    writePersistedPrefs(state);
  }
});

let listenerAttached = false;

export function initSessionStore(): void {
  if (listenerAttached) return;
  listenerAttached = true;

  onServerEvent((event) => {
    switch (event.type) {
      case SESSION_EVENTS.list:
        applySessionList(event.sessions, event.states);
        break;
      case SESSION_EVENTS.changed:
        void loadSessions(true);
        break;
      case SESSION_EVENTS.created:
      case SESSION_EVENTS.updated:
      case SESSION_EVENTS.renamed:
      case SESSION_EVENTS.archived:
      case SESSION_EVENTS.restored:
      case SESSION_EVENTS.resumed: {
        if (isRecord(event.session)) {
          const stored = upsertSession(event.session);
          if (stored) {
            const running = stored.isRunning === true || stored.status === 'working' || stored.status === 'loading';
            setSessionRunning(stored.id, running);
          }
        } else if (typeof event.session_id === 'string') {
          const patch: Partial<SessionRecordState> = {};
          if (typeof event.title === 'string') patch.title = event.title;
          if (event.type === SESSION_EVENTS.archived) patch.archivedAt = new Date().toISOString();
          if (event.type === SESSION_EVENTS.restored) patch.archivedAt = null;
          if (Object.keys(patch).length > 0) updateSessionLocal(event.session_id, patch);
        }
        break;
      }
      case SESSION_EVENTS.deleted:
      case SESSION_EVENTS.deletionSucceeded:
        if (typeof event.session_id === 'string') removeSessionLocal(event.session_id);
        break;
      case SESSION_EVENTS.modeChanged:
        if (isRecord(event.session)) upsertSession(event.session);
        else if (typeof event.session_id === 'string' && typeof event.mode === 'string') {
          updateSessionLocal(event.session_id, { currentMode: event.mode });
        }
        break;
      case SESSION_EVENTS.titleUpdated:
      case SESSION_EVENTS.metadataUpdated:
        if (typeof event.session_id === 'string' && typeof event.title === 'string') {
          updateSessionLocal(event.session_id, {
            title: event.title,
            ...(typeof event.updated_at === 'string' ? { updatedAt: event.updated_at } : {}),
          });
        } else if (typeof event.session_id === 'string' && typeof event.updated_at === 'string') {
          updateSessionLocal(event.session_id, { updatedAt: event.updated_at });
        }
        break;
      case SESSION_EVENTS.workingDirectoryChanged:
        if (typeof event.session_id === 'string' && typeof event.cwd === 'string') {
          updateSessionLocal(event.session_id, { cwd: event.cwd });
        }
        break;
      case SESSION_EVENTS.readStates:
        applyReadStates(event.states);
        break;
      case SESSION_EVENTS.readStateSet:
        if (typeof event.session_id === 'string' && typeof event.error !== 'string') {
          applyReadState(event.session_id, event.is_read === true);
        }
        break;
      case SESSION_EVENTS.event:
        handleSessionEventFrame(event);
        break;
      case 'model_provider_upserted':
      case 'model_provider_deleted':
      case 'active_model_changed':
        void loadModels(true);
        break;
      default:
        break;
    }
  });

  onSocketStatus((status) => {
    if (status === 'open') void loadSessions(true);
  });
}

function handleSessionEventFrame(event: Record<string, unknown>): void {
  const sessionId = typeof event.session_id === 'string' ? event.session_id : '';
  if (!sessionId) return;
  const inner = isRecord(event.event) ? event.event : null;
  if (!inner || typeof inner.type !== 'string') return;
  const data = isRecord(inner.data) ? inner.data : {};
  const innerType = inner.type;
  const sourceType = typeof inner.source_type === 'string' ? inner.source_type : innerType;

  if (innerType === 'session.title_changed' || sourceType === 'session.title_changed') {
    if (typeof data.title === 'string') updateSessionLocal(sessionId, { title: data.title });
    return;
  }
  if (innerType === 'session.archived') {
    updateSessionLocal(sessionId, { archivedAt: new Date().toISOString(), pinned: false, hasUnread: false, unread: false });
    return;
  }
  if (innerType === 'session.restored') {
    updateSessionLocal(sessionId, { archivedAt: null });
    return;
  }
  if (innerType === 'session.aborted') {
    updateSessionLocal(sessionId, {
      isRunning: false,
      isLoading: false,
      status: 'interrupted',
      wasInterrupted: true,
      interruptionReason: 'Aborted',
    });
    return;
  }

  const chatEvent: SessionChatEvent = {
    id: typeof inner.id === 'string' ? inner.id : undefined,
    type: innerType,
    source_type: sourceType,
    kind: typeof inner.kind === 'string' ? inner.kind : undefined,
    timestamp: typeof inner.timestamp === 'string' ? inner.timestamp : undefined,
    data,
  };
  applyChatEventToSession(sessionId, chatEvent);

  const phase = typeof data.phase === 'string' ? data.phase : undefined;
  if ((innerType === 'status' && phase === 'idle') || sourceType === 'session.idle') {
    flushChatEventQueue();
    const interrupted = data.interrupted === true;
    updateSessionLocal(sessionId, {
      isRunning: false,
      isLoading: false,
      status: interrupted ? 'interrupted' : 'completed',
      ...(interrupted ? { wasInterrupted: true, interruptionReason: 'Aborted' } : {}),
    });
    window.setTimeout(() => {
      if (sessionStore.getState().messagesLoaded[sessionId]) void loadSessionMessages(sessionId, true);
    }, 180);
  } else if (innerType === 'status' && phase === 'aborted') {
    flushChatEventQueue();
    updateSessionLocal(sessionId, {
      isRunning: false,
      isLoading: false,
      status: 'interrupted',
      wasInterrupted: true,
      interruptionReason: 'Aborted',
    });
  }
}

initSessionStore();

export function useSessionStore<U>(selector: (state: SessionStoreState) => U, isEqual: (left: U, right: U) => boolean = Object.is): U {
  return useStore(sessionStore, selector, isEqual);
}

export function selectVisibleSessions(state: SessionStoreState): SessionRecordState[] {
  const hidden = new Set(state.hiddenSessionIds);
  const rows: SessionRecordState[] = [];
  for (const session of state.sessions.values()) {
    if (hidden.has(session.id)) continue;
    rows.push(session);
  }
  return rows.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export function selectWorkspaceSessionGroups(state: SessionStoreState): SessionWorkspaceGroup[] {
  const groups = new Map<string, SessionWorkspaceGroup>();
  for (const info of Object.values(state.workspaces)) {
    groups.set(info.id, {
      workspaceId: info.id,
      workspaceName: info.name,
      workspacePath: info.path,
      sessions: [],
    });
  }
  for (const session of state.sessions.values()) {
    const workspaceId = session.workspaceId ?? '';
    if (!workspaceId) continue;
    let group = groups.get(workspaceId);
    if (!group) {
      const info = state.workspaces[workspaceId];
      group = {
        workspaceId,
        workspaceName: session.workspaceName ?? info?.name ?? state.workspaceNames[workspaceId] ?? workspaceId,
        workspacePath: session.workspacePath ?? info?.path ?? null,
        sessions: [],
      };
      groups.set(workspaceId, group);
    }
    group.sessions.push(session);
  }
  const result = Array.from(groups.values());
  for (const group of result) {
    group.sessions.sort((left, right) => {
      const pinnedLeft = left.pinned === true ? 1 : 0;
      const pinnedRight = right.pinned === true ? 1 : 0;
      if (pinnedLeft !== pinnedRight) return pinnedRight - pinnedLeft;
      return right.updatedAt.localeCompare(left.updatedAt);
    });
  }
  return result.sort((left, right) => {
    const leftLatest = left.sessions[0]?.updatedAt ?? '';
    const rightLatest = right.sessions[0]?.updatedAt ?? '';
    if (leftLatest !== rightLatest) return rightLatest.localeCompare(leftLatest);
    return left.workspaceName.localeCompare(right.workspaceName);
  });
}

export function selectSessionsByWorkspace(state: SessionStoreState): Record<string, SessionRecordState[]> {
  const byWorkspace: Record<string, SessionRecordState[]> = {};
  for (const group of selectWorkspaceSessionGroups(state)) {
    if (group.sessions.length > 0) byWorkspace[group.workspaceId] = group.sessions;
  }
  return byWorkspace;
}

export function getSession(sessionId: string): SessionRecordState | undefined {
  return sessionStore.getState().sessions.get(sessionId);
}

export function getActiveSession(): SessionRecordState | undefined {
  const state = sessionStore.getState();
  return state.activeSessionId ? state.sessions.get(state.activeSessionId) : undefined;
}

export function getFilterState(state: SessionStoreState): SessionFilterState {
  return {
    statusFilters: state.statusFilters,
    pullRequestFilters: state.pullRequestFilters,
    environmentFilters: state.environmentFilters,
    sourceFilters: state.sourceFilters,
  };
}

export { hasActiveSessionFilters };
