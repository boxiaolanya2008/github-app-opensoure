import { useEffect, useMemo, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { CONVERSATION_ICON_SIZE, ChevronRightIcon, CopilotMarkIcon } from './icons';
import { ConversationLoadingRow } from './ConversationLoadingRow';
import { MessageBubble } from './MessageBubble';
import { ModelChangeRow } from './ModelChangeRow';
import { ThoughtRow } from './ThoughtRow';
import { ToolCallGroup } from './ToolCallGroup';
import { ToolCallRow } from './ToolCallRow';
import type { ConversationMessage } from './types';
import { isConnectionError } from './connectionError';

const DEFAULT_MAX_VISIBLE_TOOL_CALLS = 50;

const HINT_CODE_CLASS = 'rounded-small bg-muted px-1 py-0.5';

const HINT_TEXT_CLASS =
  'prose text-body-ui text-muted text-center opacity-0 animate-onboarding-word-reveal [&_code]:rounded-small [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5';

export const DEFAULT_EMPTY_HINTS: readonly ReactNode[] = [
  'This session is your scratch pad. Try things here.',
  'Sessions are a good place to think out loud.',
  <>
    Type <code className={HINT_CODE_CLASS}>/</code> to explore session commands.
  </>,
  <>
    Pick a repository in the composer to reference its files with <code className={HINT_CODE_CLASS}>@</code>.
  </>,
  'Drop a document into a session to get a summary or analysis.',
  'Need to write something? Describe it and iterate from there.',
  'Paste your bullet points and turn them into something polished.',
  'Paste some code to get help debugging, refactoring, or adding tests.',
  'Paste JSON and get types, a schema, or sample data back.',
  'Feeling stuck? Describe the problem and work through it together.',
];

export interface ConversationTimelineProps {
  messages: ConversationMessage[];
  streaming?: boolean;
  sessionId?: string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onEditMessage?: (messageId: string, nextText: string) => void;
  emptyMessage?: string;
  hints?: readonly ReactNode[];
  maxVisibleToolCalls?: number;
  className?: string;
}

function isToolMessage(message: ConversationMessage): boolean {
  return message.role === 'tool' || message.kind === 'tool_call';
}

function toolCallKeyOf(message: ConversationMessage): string | undefined {
  if (message.toolCallId) return message.toolCallId;
  if (message.id.startsWith('tool:')) return message.id.slice('tool:'.length);
  return undefined;
}

function mergeToolResultIntoCall(call: ConversationMessage, result: ConversationMessage): ConversationMessage {
  const merged: ConversationMessage = { ...call };
  if (merged.toolName === undefined && result.toolName) merged.toolName = result.toolName;
  if (merged.result === undefined) {
    if (result.result !== undefined) merged.result = result.result;
    else if (result.output !== undefined) merged.result = result.output;
  }
  if (merged.success === undefined && result.success !== undefined) merged.success = result.success;
  if (merged.status === undefined && result.status !== undefined) merged.status = result.status;
  if (merged.error === undefined && result.error !== undefined) merged.error = result.error;
  if (merged.output === undefined && result.output !== undefined) merged.output = result.output;
  if (merged.exitCode === undefined && result.exitCode !== undefined) merged.exitCode = result.exitCode;
  if (merged.durationMs === undefined && result.durationMs !== undefined) merged.durationMs = result.durationMs;
  if (merged.startedAt === undefined && result.startedAt !== undefined) merged.startedAt = result.startedAt;
  if (merged.completedAt === undefined && result.completedAt !== undefined) merged.completedAt = result.completedAt;
  return merged;
}

function mergeToolResultRows(messages: ConversationMessage[]): ConversationMessage[] {
  const callKeys = new Set<string>();
  for (const message of messages) {
    if (message.kind === 'tool_result') continue;
    if (!isToolMessage(message)) continue;
    const key = toolCallKeyOf(message);
    if (key) callKeys.add(key);
  }
  const resultsByKey = new Map<string, ConversationMessage>();
  for (const message of messages) {
    if (message.kind !== 'tool_result') continue;
    const key = message.toolCallId ?? toolCallKeyOf(message) ?? message.id;
    if (callKeys.has(key)) resultsByKey.set(key, message);
  }
  const merged: ConversationMessage[] = [];
  for (const message of messages) {
    if (message.kind === 'tool_result') continue;
    if (!isToolMessage(message)) {
      merged.push(message);
      continue;
    }
    const key = toolCallKeyOf(message);
    const result = key ? resultsByKey.get(key) : undefined;
    merged.push(result ? mergeToolResultIntoCall(message, result) : message);
  }
  return merged;
}

function isThoughtMessage(message: ConversationMessage): boolean {
  return message.role === 'assistant' && (message.kind === 'thought' || message.kind === 'reasoning' || message.kind === 'thinking');
}

function dedupeKeyOf(message: ConversationMessage): string {
  if (isToolMessage(message)) {
    const key = toolCallKeyOf(message) ?? message.toolCallId ?? message.id;
    return `tool:${key}`;
  }
  if (isThoughtMessage(message)) return `thought:${message.id}`;
  return `${message.role}:${message.id}:${message.content}`;
}

function pickDuplicateText(existing: ConversationMessage, incoming: ConversationMessage): ConversationMessage {
  const existingSettled = existing.status !== undefined && existing.status !== 'streaming';
  const incomingSettled = incoming.status !== undefined && incoming.status !== 'streaming';
  if (incomingSettled && !existingSettled) return { ...existing, ...incoming };
  if (incoming.content.length > existing.content.length) return { ...existing, ...incoming };
  if (incoming.durationMs !== undefined && existing.durationMs === undefined) {
    return { ...existing, ...incoming };
  }
  return existing;
}

function mergeDuplicateTool(existing: ConversationMessage, incoming: ConversationMessage): ConversationMessage {
  const merged = mergeToolResultIntoCall(existing, incoming);
  if (!merged.content && incoming.content) merged.content = incoming.content;
  const existingSettled = existing.status !== undefined && existing.status !== 'running' && existing.status !== 'streaming';
  const incomingSettled = incoming.status !== undefined && incoming.status !== 'running' && incoming.status !== 'streaming';
  if (!existingSettled && incomingSettled) {
    merged.status = incoming.status;
    merged.streaming = false;
  }
  if (existing.result === undefined && incoming.result !== undefined) merged.result = incoming.result;
  if (existing.output === undefined && incoming.output !== undefined) merged.output = incoming.output;
  if (existing.completedAt === undefined && incoming.completedAt !== undefined) merged.completedAt = incoming.completedAt;
  if (existing.success === undefined && incoming.success !== undefined) merged.success = incoming.success;
  return merged;
}

function mergeDuplicateMessages(existing: ConversationMessage, incoming: ConversationMessage): ConversationMessage {
  if (isToolMessage(existing)) return mergeDuplicateTool(existing, incoming);
  if (isThoughtMessage(existing)) {
    const existingComplete = existing.status !== undefined && existing.status !== 'streaming';
    const incomingComplete = incoming.status !== undefined && incoming.status !== 'streaming';
    if (incomingComplete && !existingComplete) return { ...existing, ...incoming };
    if (incoming.content.length > existing.content.length) return { ...existing, ...incoming };
    if (incoming.durationMs !== undefined && existing.durationMs === undefined) {
      return { ...existing, ...incoming };
    }
    return existing;
  }
  return pickDuplicateText(existing, incoming);
}

function dedupeTimelineMessages(messages: ConversationMessage[]): ConversationMessage[] {
  const order: string[] = [];
  const byKey = new Map<string, ConversationMessage>();
  for (const message of messages) {
    const key = dedupeKeyOf(message);
    const existing = byKey.get(key);
    if (!existing) {
      order.push(key);
      byKey.set(key, message);
      continue;
    }
    byKey.set(key, mergeDuplicateMessages(existing, message));
  }
  return order.map((key) => byKey.get(key)!);
}

function isErrorMessage(message: ConversationMessage): boolean {
  return message.kind === 'error' || message.status === 'error' || message.status === 'failed';
}

function hintIndexForSession(sessionId?: string): number {
  if (!sessionId) return 0;
  let total = 0;
  for (let index = 0; index < sessionId.length; index += 1) total += sessionId.charCodeAt(index);
  return total;
}

function finalizeReveal(event: SyntheticEvent<HTMLElement>): void {
  const target = event.currentTarget;
  target.classList.remove('animate-onboarding-word-reveal');
  target.style.opacity = '1';
  target.style.animation = 'none';
  target.style.animationDelay = '';
}

interface TimelineGroup {
  kind: 'tool-list' | 'row';
  key: string;
  items: ConversationMessage[];
}

function groupTimelineMessages(messages: ConversationMessage[]): TimelineGroup[] {
  const groups: TimelineGroup[] = [];
  const keyCounts = new Map<string, number>();
  const claimKey = (base: string): string => {
    const seen = keyCounts.get(base) ?? 0;
    keyCounts.set(base, seen + 1);
    return seen === 0 ? base : `${base}#${seen}`;
  };
  let pendingTools: ConversationMessage[] = [];
  const flushTools = () => {
    if (pendingTools.length === 0) return;
    groups.push({
      kind: 'tool-list',
      key: claimKey(`tool-list:${pendingTools[0].id}`),
      items: pendingTools,
    });
    pendingTools = [];
  };
  for (const message of messages) {
    if (isToolMessage(message)) {
      pendingTools.push(message);
      continue;
    }
    flushTools();
    groups.push({ kind: 'row', key: claimKey(message.id), items: [message] });
  }
  flushTools();
  return groups;
}

function RetryButton({ onRetry, label = 'Retry' }: { onRetry: () => void; label?: string }) {
  return (
    <button
      type="button"
      data-testid="conversation-retry-button"
      onClick={onRetry}
      className="rounded-medium border border-muted bg-default px-3 py-1.5 text-body-ui leading-body-ui text-default hover:bg-control-transparent-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
    >
      {label}
    </button>
  );
}

function EmptyState({
  message,
  hints,
  hintIndex,
}: {
  message?: string;
  hints: readonly ReactNode[];
  hintIndex: number;
}) {
  const hintCount = hints.length;
  const activeHint = message ?? (hintCount > 0 ? hints[hintIndex % hintCount] : null);

  return (
    <div
      className="flex min-h-full flex-1 items-center justify-center py-6 pr-6 pl-5"
      data-conversation-empty-state=""
      data-testid="conversation-empty-state"
    >
      <div className="flex flex-col items-center">
        <div className="opacity-0 animate-onboarding-word-reveal" onAnimationEnd={finalizeReveal}>
          <CopilotMarkIcon size={48} className="text-muted opacity-15" />
        </div>
        <div className="absolute mt-16 max-w-xl px-4">
          <p
            data-testid="session-hint-text"
            className={HINT_TEXT_CLASS}
            style={{ animationDelay: '80ms' }}
            onAnimationEnd={finalizeReveal}
          >
            {activeHint}
          </p>
        </div>
      </div>
    </div>
  );
}

function ToolCallMessage({ message }: { message: ConversationMessage }) {
  return (
    <ToolCallRow
      id={message.toolCallId ?? message.id}
      toolName={message.toolName}
      content={message.content}
      arguments={message.arguments}
      result={message.result ?? message.output}
      success={message.success}
      status={message.status}
      createdAt={message.createdAt}
      durationMs={message.durationMs}
      startedAt={message.startedAt ?? message.createdAt}
      completedAt={message.completedAt}
    />
  );
}

export function ConversationTimeline({
  messages,
  streaming = false,
  sessionId,
  loading = false,
  error = null,
  onRetry,
  onEditMessage,
  emptyMessage,
  hints = DEFAULT_EMPTY_HINTS,
  maxVisibleToolCalls = DEFAULT_MAX_VISIBLE_TOOL_CALLS,
  className,
}: ConversationTimelineProps) {
  const [expandedToolLists, setExpandedToolLists] = useState<Record<string, boolean>>({});
  const [pendingFocus, setPendingFocus] = useState<{ key: string; hiddenCount: number } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const toolListRefs = useRef(new Map<string, HTMLDivElement>());

  const visibleLimit = Math.max(0, maxVisibleToolCalls);
  const timelineMessages = useMemo(() => dedupeTimelineMessages(mergeToolResultRows(messages)), [messages]);
  const groupedMessages = useMemo(() => groupTimelineMessages(timelineMessages), [timelineMessages]);

  useEffect(() => {
    if (!pendingFocus) return;
    const container = toolListRefs.current.get(pendingFocus.key);
    const target = container?.querySelector<HTMLElement>(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    if (target) {
      target.focus();
    } else {
      setAnnouncement(`Showing ${pendingFocus.hiddenCount} earlier tool calls`);
    }
    setPendingFocus(null);
  }, [pendingFocus, expandedToolLists]);

  const canRetry = typeof onRetry === 'function' && isConnectionError(error);

  if (loading && timelineMessages.length === 0) {
    return (
      <div
        className={`flex min-h-full flex-1 items-center justify-center py-6 pr-6 pl-5 ${className ?? ''}`.trim()}
        data-conversation-loading-surface=""
        data-loading-active=""
      >
        <ConversationLoadingRow progressLabel="Resuming session" showTimer={false} showSpinner />
      </div>
    );
  }

  if (error && timelineMessages.length === 0) {
    return (
      <div
        className={`flex min-h-full flex-1 flex-col items-center justify-center gap-2 py-6 pr-6 pl-5 ${className ?? ''}`.trim()}
        data-conversation-empty-state=""
        role="alert"
      >
        <p className="max-w-[480px] text-center text-body-ui leading-body-ui text-danger">{error}</p>
        {canRetry ? <RetryButton onRetry={onRetry!} /> : null}
      </div>
    );
  }

  if (!loading && timelineMessages.length === 0) {
    return (
      <div className={`w-full pt-[10px] pb-6 ${className ?? ''}`.trim()}>
        <EmptyState
          message={emptyMessage}
          hints={hints}
          hintIndex={hintIndexForSession(sessionId)}
        />
        {error ? (
          <div role="alert" className="flex flex-col items-center gap-2 pb-4">
            <p className="max-w-[480px] text-center text-body-ui leading-body-ui text-danger">{error}</p>
            {canRetry ? <RetryButton onRetry={onRetry!} /> : null}
          </div>
        ) : null}
      </div>
    );
  }

  const lastMessage = timelineMessages[timelineMessages.length - 1];
  const lastMessageIsError = isErrorMessage(lastMessage);
  const showStreamingRow = streaming && lastMessage !== undefined && lastMessage.role !== 'assistant';

  return (
    <div
      className={`w-full pt-[10px] pb-6 ${className ?? ''}`.trim()}
      data-selection-boundary="conversation-transcript"
      data-transcript-session-id={sessionId}
    >
      <div
        className="flex min-w-0 flex-col gap-2"
        data-conversation-recent-activity=""
        data-testid="conversation-recent-activity"
        data-streaming-recent={streaming ? '' : undefined}
      >
        <div className="sr-only" aria-live="polite">
          {announcement}
        </div>
        {groupedMessages.map((group, groupIndex) => {
          if (group.kind === 'tool-list') {
            const items = group.items;
            const expanded = expandedToolLists[group.key] === true;
            const hiddenCount = expanded ? 0 : Math.max(0, items.length - visibleLimit);
            const visibleItems = hiddenCount > 0 ? items.slice(hiddenCount) : items;
            const showEarlier = () => {
              setExpandedToolLists((previous) => ({ ...previous, [group.key]: true }));
              setPendingFocus({ key: group.key, hiddenCount });
            };
            const listBody = (
              <>
                {hiddenCount > 0 ? (
                  <button
                    type="button"
                    data-testid="tool-call-list-show-earlier"
                    onClick={showEarlier}
                    className="group flex w-full cursor-pointer items-center gap-2 rounded-small text-left text-body-ui leading-body-ui text-muted transition-colors hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
                  >
                    <ChevronRightIcon size={CONVERSATION_ICON_SIZE.action} className="shrink-0" />
                    <span>Show {hiddenCount} earlier tool calls</span>
                  </button>
                ) : null}
                {visibleItems.map((message) => (
                  <ToolCallMessage key={message.id} message={message} />
                ))}
              </>
            );
            const attachListRef = (node: HTMLDivElement | null) => {
              if (node) toolListRefs.current.set(group.key, node);
              else toolListRefs.current.delete(group.key);
            };
            if (items.length === 1) {
              return (
                <div key={group.key} className="pr-6 pl-5" data-conversation-row-layout="">
                  <div ref={attachListRef} className="flex flex-col" data-testid="tool-call-list">
                    {listBody}
                  </div>
                </div>
              );
            }
            const groupIsLast = groupIndex === groupedMessages.length - 1;
            const groupRunning =
              items.some(
                (message) =>
                  message.status === 'running' ||
                  message.status === 'streaming' ||
                  message.toolPhase === 'running',
              ) ||
              (streaming && groupIsLast);
            return (
              <div key={group.key} className="pr-6 pl-5" data-conversation-row-layout="">
                <div ref={attachListRef} className="flex flex-col" data-testid="tool-call-list">
                  <ToolCallGroup
                    groupId={group.key}
                    messages={items}
                    running={groupRunning}
                    sessionId={sessionId}
                  >
                    {listBody}
                  </ToolCallGroup>
                </div>
              </div>
            );
          }

          const message = group.items[0];
          const isLast = groupIndex === groupedMessages.length - 1;

          if (isThoughtMessage(message)) {
            return (
              <div key={group.key} className="pr-6 pl-5" data-conversation-row-layout="">
                <ThoughtRow
                  content={message.content}
                  isActive={message.status === 'streaming' || (streaming && isLast)}
                  startedAt={message.startedAt ?? message.createdAt}
                  completedAt={message.completedAt}
                  durationMs={message.durationMs}
                  thoughtMs={message.thoughtMs}
                  createdAt={message.createdAt}
                  announcementId={sessionId ? `${sessionId}::${message.id}` : message.id}
                />
              </div>
            );
          }
          if (message.role === 'system' || message.kind === 'model_change' || message.kind === 'error') {
            return (
              <div key={group.key} className="pr-6 pl-5" data-conversation-row-layout="">
                <ModelChangeRow
                  text={message.content}
                  kind={
                    message.kind === 'model_change'
                      ? 'model_change'
                      : message.kind === 'error'
                        ? 'error'
                        : 'system'
                  }
                  createdAt={message.createdAt}
                />
              </div>
            );
          }
          const streamThisRow = streaming && isLast && message.role === 'assistant';
          const rowStatus =
            message.role === 'assistant' && !streamThisRow && message.status === 'streaming'
              ? 'complete'
              : message.status;
          return (
            <div key={group.key} className="pr-6 pl-5" data-conversation-row-layout="">
              <MessageBubble
                role={message.role}
                content={message.content}
                messageId={message.id}
                createdAt={message.createdAt}
                streaming={streamThisRow}
                status={rowStatus}
                attachments={message.attachments}
                onEditMessage={onEditMessage}
              />
            </div>
          );
        })}
        {showStreamingRow ? (
          <div className="pr-6 pl-5" data-conversation-row-layout="">
            <div className="relative" data-conversation-loading-surface="" data-loading-active="">
              <div className="min-h-0 overflow-hidden">
                <ConversationLoadingRow startedAt={lastMessage.createdAt} showTimer showSpinner />
              </div>
            </div>
          </div>
        ) : null}
        {error && timelineMessages.length > 0 ? (
          <div className="pr-6 pl-5" data-conversation-row-layout="">
            <div
              role="alert"
              data-testid="conversation-error-banner"
              className="flex flex-wrap items-center gap-2 rounded-medium border border-muted bg-default px-3 py-2 text-body-ui leading-body-ui text-danger"
            >
              <span className="min-w-0 flex-1">{error}</span>
              {canRetry ? <RetryButton onRetry={onRetry!} /> : null}
            </div>
          </div>
        ) : lastMessageIsError && typeof onRetry === 'function' && isConnectionError(lastMessage?.content) ? (
          <div className="pr-6 pl-5" data-conversation-row-layout="">
            <div className="flex justify-start">
              <RetryButton onRetry={onRetry} />
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default ConversationTimeline;
