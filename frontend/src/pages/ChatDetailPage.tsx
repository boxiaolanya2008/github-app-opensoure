import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ConversationStatusBar, ConversationTimeline } from '@/features/conversation';
import type { ConversationMessage } from '@/features/conversation';
import { ConversationEmptyState } from '@/features/conversation/ConversationEmptyState';
import { ArrowDownIcon } from '@/features/conversation/icons';
import { useConversationScroll } from '@/features/conversation/useConversationScroll';
import { formatSessionTitle } from '@/features/chats/sessionPresentation';
import {
  MessageComposer,
  type ComposerAttachment,
  type ComposerMode,
  type ComposerModelOption,
} from '@/features/composer';
import { DEFAULT_SMALL_BUTTON_CLASS, GHOST_ICON_BUTTON_CLASS } from '@/shell/classes';
import { PlayIcon } from '@/shell/icons';
import { RightPanel, RightPanelToggle } from '@/features/rightPanel';
import { sessionActions, useSessionStore } from '@/stores/sessionStore';
import { RevertCodeFilesDialog } from '@/features/conversation/RevertCodeFilesDialog';
import { isConnectionError } from '@/features/conversation/connectionError';
import { swarmActions, swarmStore } from '@/stores/swarmStore';
import { OPEN_SWARM_AGENT_EVENT } from '@/features/conversation';

const STEER_PLACEHOLDER = 'Steer this session…';
const MODEL_SETTINGS_TAB = 'model-providers';
const SETTINGS_TAB_STORAGE_KEY = 'copilot:settings:active-tab';
const EMPTY_MESSAGES: ConversationMessage[] = [];
const sentInitialPrompts = new Set<string>();
const COMPOSER_BOTTOM_GAP = 64;
const COMPOSER_BUTTON_GAP = 16;

function mapAttachments(attachments: ComposerAttachment[] | undefined): unknown[] | undefined {
  if (!attachments || attachments.length === 0) return undefined;
  return attachments.map((attachment) => ({
    type: attachment.kind,
    name: attachment.name,
    path: attachment.path,
    mime_type: attachment.mimeType,
    data_url: attachment.dataUrl,
    size: attachment.size,
  }));
}

// S13's session context menu dispatches this window event; the constant is repeated here until that branch exports it.
const SWARM_OPEN_EVENT = 'copilot:swarm-open';

interface OpenAgentDetail {
  agentId?: string;
  sessionId?: string;
}

function readOpenAgentDetail(event: Event): OpenAgentDetail | null {
  const detail = (event as CustomEvent<unknown>).detail;
  if (!detail || typeof detail !== 'object') return null;
  const record = detail as Record<string, unknown>;
  const pick = (key: string) => (typeof record[key] === 'string' && (record[key] as string).length > 0 ? (record[key] as string) : undefined);
  return { agentId: pick('agentId'), sessionId: pick('sessionId') };
}

function resolveAgentSessionId(agentId: string | undefined, sessionId: string | undefined): string | null {
  if (sessionId) return sessionId;
  if (!agentId) return null;
  const agent = swarmStore.getState().agents[agentId];
  return agent && agent.sessionId ? agent.sessionId : null;
}

function isProviderSetupError(message: string | null): boolean {
  if (!message) return false;
  return /model provider|api key|no model/i.test(message);
}

function openModelProviderSettings(navigate: (path: string) => void): void {
  try {
    localStorage.setItem(SETTINGS_TAB_STORAGE_KEY, MODEL_SETTINGS_TAB);
  } catch {
    // Storage can be unavailable in private browsing contexts.
  }
  navigate('/settings');
  window.setTimeout(() => {
    window.dispatchEvent(new CustomEvent('copilot:open-settings-tab', { detail: MODEL_SETTINGS_TAB }));
  }, 120);
}

function ModelProviderNotice({ onOpenSettings }: { onOpenSettings: () => void }) {
  return (
    <div
      role="status"
      data-testid="chat-no-provider-notice"
      className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-large border border-muted bg-default px-3 py-2 text-body-ui leading-body-ui text-default"
    >
      <span className="min-w-0">
        No model provider configured. Add an API key in Settings → Model providers.
      </span>
      <button
        type="button"
        data-testid="chat-open-model-settings"
        onClick={onOpenSettings}
        className="shrink-0 rounded-medium border border-muted bg-default px-2.5 py-1 text-body-small text-default hover:bg-control-transparent-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
      >
        Open Settings → Model providers
      </button>
    </div>
  );
}

export default function ChatDetailPage() {
  const { chatId } = useParams<{ chatId: string }>();
  const sessionId = chatId ?? '';
  const location = useLocation();
  const navigate = useNavigate();

  const session = useSessionStore((state) => state.sessions.get(sessionId));
  const messages = useSessionStore((state) => state.messagesBySession.get(sessionId) ?? EMPTY_MESSAGES);
  const running = useSessionStore((state) => state.runningSessions[sessionId] === true);
  const messagesLoaded = useSessionStore((state) => state.messagesLoaded[sessionId] === true);
  const messagesLoading = useSessionStore((state) => state.messagesLoading[sessionId] === true);
  const messagesError = useSessionStore((state) => state.messagesError[sessionId] ?? null);
  const sendError = useSessionStore((state) => state.sendErrors[sessionId] ?? null);
  const models = useSessionStore((state) => state.models);
  const activeModelId = useSessionStore((state) => state.activeModelId);
  const modelsLoaded = useSessionStore((state) => state.modelsLoaded);
  const activeWorkspaceId = useSessionStore((state) => state.activeWorkspaceId);

  const [mode, setMode] = useState<ComposerMode>((session?.currentMode as ComposerMode | undefined) ?? 'interactive');
  const [sessionMissing, setSessionMissing] = useState(false);
  const [composerHeight, setComposerHeight] = useState(0);
  const [headerActionsWidth, setHeaderActionsWidth] = useState(0);
  const [revertibleFiles, setRevertibleFiles] = useState<string[]>([]);
  const [revertBusy, setRevertBusy] = useState(false);
  const [revertWarnings, setRevertWarnings] = useState<string[]>([]);

  const transcriptRef = useRef<HTMLDivElement>(null);
  const composerAreaRef = useRef<HTMLDivElement>(null);
  const headerActionsRef = useRef<HTMLDivElement>(null);
  const initialPromptRef = useRef<string | null>(null);

  const { scrollRef, atBottomRef, showScrollToBottom, scrollToBottom, handleScroll, handleWheel, autoFollow } =
    useConversationScroll({ sessionId, contentRef: transcriptRef });

  const derivedModelId = useMemo(() => {
    if (session?.modelId && models.some((model) => model.id === session.modelId)) return session.modelId;
    if (activeModelId && models.some((model) => model.id === activeModelId)) return activeModelId;
    return models[0]?.id;
  }, [session?.modelId, models, activeModelId]);

  const [selectedModelId, setSelectedModelId] = useState<string | undefined>(derivedModelId);
  const reasoningEffort = session?.reasoningEffort;
  const contextWindow = session?.contextWindow ?? null;

  useEffect(() => {
    setSelectedModelId((current) => {
      if (current && models.some((model) => model.id === current)) return current;
      return derivedModelId;
    });
  }, [derivedModelId, models]);

  useEffect(() => {
    const storedMode = session?.currentMode;
    if (storedMode) setMode(storedMode as ComposerMode);
  }, [session?.currentMode]);

  const composerModels = useMemo<ComposerModelOption[] | undefined>(() => {
    if (models.length === 0) return undefined;
    return models.map((model) => ({
      id: model.id,
      label: model.name,
      description: model.provider ? `${model.provider} — ${model.description}` : model.description,
      isDefault: model.id === selectedModelId,
    }));
  }, [models, selectedModelId]);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    setSessionMissing(false);
    sessionActions.setActiveSession(sessionId);
    void sessionActions.loadSession(sessionId).then((result) => {
      if (!cancelled) setSessionMissing(result === null);
    });
    void sessionActions.loadSessionMessages(sessionId);
    void sessionActions.loadModels();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const locationState = location.state as { initialPrompt?: string; attachments?: ComposerAttachment[] } | null;
  const initialPrompt =
    locationState && typeof locationState.initialPrompt === 'string' ? locationState.initialPrompt.trim() : '';

  useEffect(() => {
    if (!sessionId || !messagesLoaded || !initialPrompt) return;
    const key = `${sessionId}:${initialPrompt}`;
    if (initialPromptRef.current === key || sentInitialPrompts.has(key)) return;
    initialPromptRef.current = key;
    sentInitialPrompts.add(key);
    const alreadySent = running || messages.some((message) => message.role === 'user' && message.content.trim() === initialPrompt);
    navigate(location.pathname, { replace: true, state: null });
    if (alreadySent) return;
    void sessionActions.sendMessage(sessionId, initialPrompt, {
      modelId: selectedModelId,
      mode,
      attachments: mapAttachments(locationState?.attachments),
      reasoningEffort,
      contextWindow,
    });
  }, [
    sessionId,
    messagesLoaded,
    initialPrompt,
    running,
    messages,
    location.pathname,
    locationState,
    navigate,
    selectedModelId,
    mode,
    reasoningEffort,
    contextWindow,
  ]);

  useEffect(() => {
    autoFollow();
  }, [messages, composerHeight, autoFollow]);

  const handleSend = useCallback(
    async (text: string, attachments?: ComposerAttachment[]) => {
      if (!sessionId) return;
      await sessionActions.sendMessage(sessionId, text, {
        modelId: selectedModelId,
        mode,
        attachments: mapAttachments(attachments),
        reasoningEffort,
        contextWindow,
      });
      requestAnimationFrame(() => scrollToBottom('auto'));
    },
    [sessionId, selectedModelId, mode, reasoningEffort, contextWindow, scrollToBottom],
  );

  const handleSelectModel = useCallback(
    (modelId: string) => {
      setSelectedModelId(modelId);
      if (!sessionId) return;
      void sessionActions.setSessionPreferences(sessionId, { modelId }).catch(() => {});
    },
    [sessionId],
  );

  const handleSelectMode = useCallback(
    (nextMode: ComposerMode) => {
      const previousMode = mode;
      setMode(nextMode);
      if (!sessionId || nextMode === previousMode) return;
      void sessionActions.setSessionPreferences(sessionId, { mode: nextMode }).catch(() => {
        setMode(previousMode);
      });
    },
    [sessionId, mode],
  );

  const handleSelectEffort = useCallback(
    (effort: string | null) => {
      if (!sessionId) return;
      void sessionActions.setSessionPreferences(sessionId, { reasoningEffort: effort }).catch(() => {});
    },
    [sessionId],
  );

  const handleSelectContextWindow = useCallback(
    (windowSize: number | null) => {
      if (!sessionId) return;
      void sessionActions.setSessionPreferences(sessionId, { contextWindow: windowSize }).catch(() => {});
    },
    [sessionId],
  );

  const handleStop = useCallback(() => {
    if (!sessionId) return;
    void sessionActions.abortRun(sessionId).catch(() => {});
  }, [sessionId]);

  const handleRetry = useCallback(() => {
    if (!sessionId) return;
    void sessionActions.retryLastMessage(sessionId);
  }, [sessionId]);

  const handleEditMessage = useCallback(
    async (messageId: string, nextText: string) => {
      if (!sessionId) return;
      setRevertWarnings([]);
      const result = await sessionActions.editMessage(sessionId, messageId, nextText, {
        modelId: selectedModelId,
      });
      setRevertWarnings(result.warnings ?? []);
      if (!result.ok) return;
      const files = result.revertibleFiles ?? [];
      if (files.length > 0) setRevertibleFiles(files);
      requestAnimationFrame(() => scrollToBottom('auto'));
    },
    [sessionId, selectedModelId, scrollToBottom],
  );

  const handleConfirmRevert = useCallback(
    async (selectedFiles: string[]) => {
      if (!sessionId || selectedFiles.length === 0) return;
      setRevertBusy(true);
      try {
        const result = await sessionActions.revertFiles(sessionId, selectedFiles);
        if (result.warnings.length > 0) setRevertWarnings(result.warnings);
        if (!result.ok && result.error) setRevertWarnings([result.error]);
        setRevertibleFiles([]);
      } finally {
        setRevertBusy(false);
      }
    },
    [sessionId],
  );

  const handleRetryLoad = useCallback(() => {
    if (!sessionId) return;
    void sessionActions.loadSession(sessionId).then((result) => setSessionMissing(result === null));
    void sessionActions.loadSessionMessages(sessionId, true);
  }, [sessionId]);

  const handleContinue = useCallback(() => {
    scrollToBottom('smooth');
  }, [scrollToBottom]);

  const handleOpenModelSettings = useCallback(() => {
    openModelProviderSettings((path) => navigate(path));
  }, [navigate]);

  useEffect(() => {
    const jumpToAgent = (detail: OpenAgentDetail | null) => {
      const target = detail ? resolveAgentSessionId(detail.agentId, detail.sessionId) : null;
      if (!target || target === sessionId) return;
      navigate(`/chats/${target}`);
    };
    const openAgent = (event: Event) => {
      const detail = readOpenAgentDetail(event);
      if (!detail || (!detail.agentId && !detail.sessionId)) return;
      if (resolveAgentSessionId(detail.agentId, detail.sessionId)) {
        jumpToAgent(detail);
        return;
      }
      if (!detail.agentId) return;
      const agentId = detail.agentId;
      void Promise.resolve()
        .then(() => swarmActions.loadSwarms())
        .catch(() => {})
        .then(() => jumpToAgent({ agentId }));
    };
    const swarmOpen = (event: Event) => {
      jumpToAgent(readOpenAgentDetail(event));
    };
    window.addEventListener(OPEN_SWARM_AGENT_EVENT, openAgent);
    window.addEventListener(SWARM_OPEN_EVENT, swarmOpen);
    return () => {
      window.removeEventListener(OPEN_SWARM_AGENT_EVENT, openAgent);
      window.removeEventListener(SWARM_OPEN_EVENT, swarmOpen);
    };
  }, [sessionId, navigate]);

  const title = formatSessionTitle(session?.title);
  const showNoModelNotice = modelsLoaded && models.length === 0;
  const statusBarStatus = session?.status ?? (running ? 'running' : 'idle');
  const sessionNotFound = !session && sessionMissing && messages.length === 0 && !messagesLoading;
  const showEmptyState = messages.length === 0 && !messagesLoading && !messagesError;

  useLayoutEffect(() => {
    const element = composerAreaRef.current;
    if (!element) return;
    const update = () => {
      const next = element.offsetHeight;
      setComposerHeight((previous) => (Math.abs(previous - next) < 0.5 ? previous : next));
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [sessionId, sessionNotFound]);

  useLayoutEffect(() => {
    const element = headerActionsRef.current;
    if (!element) return;
    const update = () => {
      const next = element.offsetWidth;
      setHeaderActionsWidth((previous) => (Math.abs(previous - next) < 0.5 ? previous : next));
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [sessionId, sessionNotFound]);

  if (!sessionId) {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center text-body-ui text-muted" data-testid="chat-detail-empty">
        Select a session to start chatting.
      </div>
    );
  }

  const conversationPane = (
    <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col" data-window-header="split">
        <header
          className="flex h-11 shrink-0 items-center"
          aria-label="Utility"
          data-testid="conversation-header"
          data-layout="full-height-right-panel"
          style={headerActionsWidth > 0 ? { paddingRight: headerActionsWidth } : undefined}
        >
          <div className="min-w-0 flex-1" data-testid="chat-header-title">
            <div className="flex min-w-0 items-center gap-2 select-none">
              <span className="min-w-0 truncate text-body-medium text-default">
                <span className="font-medium">{title}</span>
              </span>
            </div>
          </div>
          <div
            ref={headerActionsRef}
            className="absolute top-0 right-0 z-40 flex h-11 items-center gap-1 pr-2"
            data-testid="conversation-header-actions"
            data-window-caption-anchor=""
          >
            <button
              type="button"
              tabIndex={0}
              data-variant="default"
              data-size="small"
              aria-label="Run"
              aria-haspopup="dialog"
              aria-expanded={false}
              className={DEFAULT_SMALL_BUTTON_CLASS}
              onClick={handleContinue}
            >
              <span data-component="content" className="grid grid-flow-col items-center justify-center gap-1.5 w-full auto-cols-max">
                <span className="flex items-center justify-center text-current" aria-hidden="true" data-component="leadingVisual">
                  <PlayIcon size={16} />
                </span>
              </span>
            </button>
            <RightPanelToggle tab="changes" testId="conversation-panel-toggle" className={GHOST_ICON_BUTTON_CLASS} />
          </div>
        </header>
        {sessionNotFound ? (
          <div className="flex min-h-0 flex-1 items-center justify-center px-6" data-testid="chat-session-not-found">
            <div role="alert" className="flex max-w-[480px] flex-col items-center gap-2 text-center">
              <h2 className="text-body-medium font-semibold text-default">Failed to restore session</h2>
              <p className="text-body-ui leading-body-ui text-muted">
                The previous conversation could not be loaded. Retry to load it again.
              </p>
              <button
                type="button"
                data-testid="chat-session-retry"
                onClick={handleRetryLoad}
                className="rounded-medium border border-muted bg-default px-3 py-1.5 text-body-ui leading-body-ui text-default hover:bg-control-transparent-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
              >
                Retry
              </button>
            </div>
          </div>
        ) : (
          <>
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              onWheel={handleWheel}
              tabIndex={-1}
              className="peer relative min-h-0 flex-1 overflow-y-auto bg-[var(--conversation-surface,var(--background-color-default))] focus-visible:outline-none"
              data-testid="conversation-body"
              data-viewport-at-bottom={showScrollToBottom ? 'false' : 'true'}
              style={{ overflowAnchor: 'none', scrollPaddingBottom: composerHeight + COMPOSER_BOTTOM_GAP }}
            >
              <div ref={transcriptRef}>
                {showEmptyState ? (
                  <div className="w-full pt-[10px] pb-6" data-conversation-empty-state="">
                    <div className="pr-6 pl-5" data-conversation-row-layout="">
                      <div className="flex min-w-0 flex-col pt-3 pb-2">
                        <ConversationEmptyState sessionId={sessionId} />
                      </div>
                    </div>
                  </div>
                ) : (
                  <ConversationTimeline
                    messages={messages}
                    streaming={running}
                    sessionId={sessionId}
                    loading={messagesLoading && messages.length === 0}
                    error={messagesError}
                    onRetry={handleRetryLoad}
                    onEditMessage={handleEditMessage}
                  />
                )}
              </div>
              <div
                aria-hidden="true"
                data-testid="conversation-bottom-spacer"
                style={{ height: composerHeight + COMPOSER_BOTTOM_GAP }}
              />
            </div>
            {showScrollToBottom ? (
              <button
                type="button"
                aria-label="Scroll to bottom"
                title="Scroll to bottom"
                onClick={() => scrollToBottom('smooth')}
                style={{ bottom: composerHeight + COMPOSER_BUTTON_GAP }}
                className="absolute left-1/2 z-30 flex size-8 -translate-x-1/2 items-center justify-center rounded-full border border-muted bg-default text-muted shadow-small transition-[opacity,transform] duration-200 ease-out hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
              >
                <ArrowDownIcon size={16} />
              </button>
            ) : null}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20">
              <div data-testid="conversation-composer-area" className="pointer-events-none">
                <div
                  ref={composerAreaRef}
                  data-testid="conversation-composer-status-area"
                  className="conversation-status-area @container pointer-events-auto mx-auto w-full max-w-[800px] pr-[max(0px,calc(1.5rem-var(--conversation-composer-scrollbar-inset,var(--conversation-scrollbar-overlay-inset,0px))))] pb-2 pl-5"
                >
                  {showNoModelNotice ? <ModelProviderNotice onOpenSettings={handleOpenModelSettings} /> : null}
                  {revertWarnings.length > 0 ? (
                    <div
                      role="status"
                      data-testid="edit-message-revert-warnings"
                      className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-large border border-muted bg-default px-3 py-2 text-body-small text-muted"
                    >
                      <span className="min-w-0 break-words">
                        Some files could not be reverted: {revertWarnings.join('; ')}
                      </span>
                      <button
                        type="button"
                        data-testid="edit-message-revert-warnings-dismiss"
                        onClick={() => setRevertWarnings([])}
                        className="shrink-0 rounded-medium border border-muted bg-default px-2.5 py-1 text-body-small text-default hover:bg-control-transparent-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
                      >
                        Dismiss
                      </button>
                    </div>
                  ) : null}
                  {sendError ? (
                    <div
                      role="alert"
                      data-testid="chat-send-error"
                      className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-large border border-danger bg-default px-3 py-2 text-body-ui leading-body-ui text-danger"
                    >
                      <span className="min-w-0 break-words">{sendError}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {isProviderSetupError(sendError) ? (
                          <button
                            type="button"
                            data-testid="chat-error-open-settings"
                            onClick={handleOpenModelSettings}
                            className="rounded-medium border border-muted bg-default px-2.5 py-1 text-body-small text-default hover:bg-control-transparent-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
                          >
                            Open Settings → Model providers
                          </button>
                        ) : null}
                        {isConnectionError(sendError) ? (
                          <button
                            type="button"
                            data-testid="chat-retry-send"
                            onClick={handleRetry}
                            className="rounded-medium border border-muted bg-default px-2.5 py-1 text-body-small text-default hover:bg-control-transparent-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
                          >
                            Retry
                          </button>
                        ) : null}
                      </span>
                    </div>
                  ) : null}
                  <MessageComposer
                    surface="chat"
                    placeholder={STEER_PLACEHOLDER}
                    showFooter={false}
                    mode={mode}
                    onModeChange={handleSelectMode}
                    models={composerModels}
                    onModelChange={handleSelectModel}
                    workspaceId={session?.workspaceId ?? activeWorkspaceId ?? undefined}
                    busy={running}
                    onStop={handleStop}
                    onSend={(text, attachments) => void handleSend(text, attachments)}
                    className="pointer-events-auto"
                  />
                  <ConversationStatusBar
                    status={statusBarStatus}
                    sessionId={sessionId}
                    sessionTitle={session?.title}
                    mode={mode}
                    onModeChange={handleSelectMode}
                    selectedModelId={selectedModelId}
                    reasoningEffort={reasoningEffort}
                    contextWindow={contextWindow}
                    running={running}
                    onSelectModel={handleSelectModel}
                    onSelectEffort={handleSelectEffort}
                    onSelectContextWindow={handleSelectContextWindow}
                    onOpenModelSettings={handleOpenModelSettings}
                    onStop={handleStop}
                    onRetry={handleRetry}
                    className="mt-1"
                  />
                </div>
              </div>
            </div>
          </>
        )}
    </div>
  );

  return (
    <div
      className="flex h-full min-h-0 min-w-0"
      data-conversation-session-id={sessionId}
      data-session-status={session?.status ?? undefined}
    >
      {conversationPane}
      <RightPanel sessionId={sessionId} />
      <RevertCodeFilesDialog
        open={revertibleFiles.length > 0}
        files={revertibleFiles}
        busy={revertBusy}
        onOpenChange={(open) => {
          if (!open && !revertBusy) setRevertibleFiles([]);
        }}
        onConfirm={(selectedFiles) => void handleConfirmRevert(selectedFiles)}
      />
    </div>
  );
}
