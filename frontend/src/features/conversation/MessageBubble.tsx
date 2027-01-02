import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { CheckIcon, CONVERSATION_ICON_SIZE, CopyIcon, EditIcon } from './icons';
import { MarkdownLite } from './MarkdownLite';
import { formatFullTimestamp, formatTimestamp } from './format';
import type { ConversationAttachment, ConversationRole } from './types';
import { useSmoothStream } from './useSmoothStream';

const MARKDOWN_ROOT_CLASS =
  'min-w-0 wrap-anywhere !text-body-medium !leading-[1.5] [&>*]:my-0 [&_li]:my-0 [&_ol]:my-0 [&_p]:my-0 [&_pre]:my-0 [&_ul]:my-0';

const USER_ACTIONS_CLASS =
  'mt-1 flex items-center transition-opacity duration-150 pointer-events-none opacity-0 group-hover/message:pointer-events-auto group-hover/message:opacity-100 group-focus-within/message:pointer-events-auto group-focus-within/message:opacity-100 justify-end';

const USER_ACTION_INNER_CLASS = 'inline-flex items-center gap-1.5 whitespace-nowrap';

const USER_BUBBLE_BASE_CLASS = 'w-fit max-w-full text-body-medium font-normal rounded-large px-3 py-2.5';

const USER_BUBBLE_DEFAULT_CLASS =
  'ml-auto bg-muted text-default [--inline-code-background:var(--background-color-neutral-muted)]';

const USER_BUBBLE_PENDING_CLASS = 'ml-auto border-overlay border-overlay-dashed bg-default text-default opacity-75';

const ASSISTANT_ACTION_ROW_CLASS = '-mt-1 flex items-center gap-2';

const ASSISTANT_ACTIONS_CLASS =
  'flex items-center gap-1 transition-opacity duration-150 pointer-events-none opacity-0 group-hover/message:pointer-events-auto group-hover/message:opacity-100 group-focus-within/message:pointer-events-auto group-focus-within/message:opacity-100 has-[[aria-expanded=true]]:pointer-events-auto has-[[aria-expanded=true]]:opacity-100 has-[[aria-pressed=true]]:pointer-events-auto has-[[aria-pressed=true]]:opacity-100';

const ASSISTANT_TIMESTAMP_WRAPPER_CLASS = 'ml-1 flex min-w-0 items-center pl-1';

const ACTION_BUTTON_CLASS =
  'flex items-center gap-1 rounded-small px-1 py-0.5 text-muted transition-colors hover:bg-control-transparent-hover hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default';

export interface MessageBubbleProps {
  role: ConversationRole;
  content: string;
  messageId?: string;
  createdAt?: string;
  streaming?: boolean;
  status?: string;
  className?: string;
  attachments?: ConversationAttachment[];
  onEditMessage?: (messageId: string, nextText: string) => void;
}

const ATTACHMENT_CONTAINER_CLASS = 'mt-2 flex flex-wrap items-center gap-2';

const ATTACHMENT_IMAGE_CLASS = 'block size-16 shrink-0 rounded-small object-cover';

const ATTACHMENT_CHIP_CLASS =
  'inline-flex max-w-full items-center gap-1 rounded-medium border border-muted bg-default px-2 py-1 text-body-small text-default';

const ATTACHMENT_NAME_CLASS = 'max-w-[200px] truncate';

const IMAGE_EXTENSION_PATTERN = /\.(png|jpe?g|gif|webp|bmp|avif|svg)(?:$|[?#])/i;

const MemoMarkdownLite = memo(MarkdownLite);

function attachmentsEqual(prev?: ConversationAttachment[], next?: ConversationAttachment[]): boolean {
  if (prev === next) return true;
  if (!prev || !next || prev.length !== next.length) return false;
  for (let index = 0; index < prev.length; index += 1) {
    const a = prev[index];
    const b = next[index];
    if (a === b) continue;
    if (
      a.id !== b.id ||
      a.name !== b.name ||
      a.filename !== b.filename ||
      a.path !== b.path ||
      a.mimeType !== b.mimeType ||
      a.mime !== b.mime ||
      a.dataUrl !== b.dataUrl ||
      a.url !== b.url ||
      a.thumbnail !== b.thumbnail ||
      a.kind !== b.kind ||
      a.size !== b.size
    ) {
      return false;
    }
  }
  return true;
}

export function areMessageBubblePropsEqual(prev: MessageBubbleProps, next: MessageBubbleProps): boolean {
  return (
    prev.role === next.role &&
    prev.content === next.content &&
    prev.messageId === next.messageId &&
    prev.createdAt === next.createdAt &&
    prev.streaming === next.streaming &&
    prev.status === next.status &&
    prev.className === next.className &&
    prev.onEditMessage === next.onEditMessage &&
    attachmentsEqual(prev.attachments, next.attachments)
  );
}

function attachmentImageSrc(attachment: ConversationAttachment): string | undefined {
  const candidates = [attachment.thumbnail, attachment.dataUrl, attachment.url];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.length > 0) return candidate;
  }
  if (attachment.path && /^(data:|https?:|blob:)/i.test(attachment.path)) return attachment.path;
  return undefined;
}

function isImageAttachment(attachment: ConversationAttachment): boolean {
  const kind = attachment.kind?.toLowerCase();
  const mime = (attachment.mimeType ?? attachment.mime ?? '').toLowerCase();
  if (kind === 'image' || mime.startsWith('image/')) return true;
  if (attachment.dataUrl && /^data:image\//i.test(attachment.dataUrl)) return true;
  if (mime.length > 0 && !mime.startsWith('image/')) return false;
  const src = attachmentImageSrc(attachment);
  if (src && /^data:image\//i.test(src)) return true;
  const name = attachment.name ?? attachment.filename ?? attachment.path ?? '';
  return IMAGE_EXTENSION_PATTERN.test(name) || IMAGE_EXTENSION_PATTERN.test(src ?? '');
}

function attachmentName(attachment: ConversationAttachment): string {
  const explicit = attachment.name ?? attachment.filename;
  if (explicit && explicit.trim().length > 0) return explicit;
  const path = attachment.path ?? attachment.url;
  if (path && path.trim().length > 0) {
    const trimmed = path.replace(/[\\/]+$/, '');
    const parts = trimmed.split(/[\\/]/);
    return parts[parts.length - 1] || 'attachment';
  }
  return isImageAttachment(attachment) ? 'image' : 'attachment';
}

function UserMessageAttachments({ attachments }: { attachments: ConversationAttachment[] }) {
  if (attachments.length === 0) return null;
  return (
    <div data-testid="user-message-attachments" className={ATTACHMENT_CONTAINER_CLASS}>
      {attachments.map((attachment, index) => {
        const src = attachmentImageSrc(attachment);
        const name = attachmentName(attachment);
        const key = attachment.id ?? `${name}:${index}`;
        if (isImageAttachment(attachment) && src) {
          return (
            <img
              key={key}
              data-testid="user-message-attachment-image"
              src={src}
              alt={name}
              title={name}
              draggable={false}
              decoding="async"
              className={ATTACHMENT_IMAGE_CLASS}
            />
          );
        }
        return (
          <span key={key} data-testid="user-message-attachment-chip" title={name} className={ATTACHMENT_CHIP_CLASS}>
            <span className={ATTACHMENT_NAME_CLASS}>{name}</span>
          </span>
        );
      })}
    </div>
  );
}

const EDIT_TEXTAREA_CLASS =
  'block w-full min-w-[280px] resize-y rounded-small border border-muted bg-default px-2 py-1.5 text-body-medium text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default';

const EDIT_ACTION_BUTTON_CLASS =
  'rounded-small px-2 py-0.5 text-body-small transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default';

const EDIT_SAVE_BUTTON_CLASS = `${EDIT_ACTION_BUTTON_CLASS} border border-muted bg-default text-default hover:bg-control-transparent-hover`;

const EDIT_CANCEL_BUTTON_CLASS = `${EDIT_ACTION_BUTTON_CLASS} text-muted hover:text-default`;

function useCopyText(text: string): [boolean, () => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const copy = useCallback(() => {
    if (!navigator.clipboard) return;
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true);
        if (timer.current !== null) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => {});
  }, [text]);
  return [copied, copy];
}

function MessageTimestamp({ createdAt, className }: { createdAt?: string; className?: string }) {
  const label = formatTimestamp(createdAt);
  if (!createdAt || label.length === 0) return null;
  return (
    <time
      dateTime={createdAt}
      title={formatFullTimestamp(createdAt)}
      className={className ?? 'rounded-tiny text-caption text-muted tabular-nums'}
    >
      {label}
    </time>
  );
}

function CopyButton({
  label,
  description,
  copied,
  onCopy,
}: {
  label: string;
  description: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={copied ? 'Copied' : description}
      onClick={onCopy}
      className={ACTION_BUTTON_CLASS}
    >
      {copied ? (
        <CheckIcon size={CONVERSATION_ICON_SIZE.action} className="shrink-0" />
      ) : (
        <CopyIcon size={CONVERSATION_ICON_SIZE.action} className="shrink-0" />
      )}
    </button>
  );
}

function MessageBubbleComponent({
  role,
  content,
  messageId,
  createdAt,
  streaming = false,
  status,
  className,
  attachments,
  onEditMessage,
}: MessageBubbleProps) {
  const [copied, copy] = useCopyText(content);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(content);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const effectiveStatus = status ?? (streaming ? 'streaming' : 'complete');
  const isStreaming = streaming || effectiveStatus === 'streaming';
  const displayedContent = useSmoothStream(content, role === 'assistant' && isStreaming);

  useEffect(() => {
    if (!editing) setDraft(content);
  }, [content, editing]);

  useEffect(() => {
    if (editing) textareaRef.current?.focus();
  }, [editing]);

  const startEditing = useCallback(() => {
    setDraft(content);
    setEditing(true);
  }, [content]);

  const cancelEditing = useCallback(() => {
    setEditing(false);
    setDraft(content);
  }, [content]);

  const commitEditing = useCallback(() => {
    const next = draft.trim();
    if (next.length === 0 || !messageId || !onEditMessage) return;
    setEditing(false);
    if (next === content) return;
    onEditMessage(messageId, next);
  }, [draft, messageId, onEditMessage, content]);

  if (role === 'system') {
    return (
      <div
        className={className ?? 'group/message flex w-full justify-start'}
        data-testid="conversation-message-row"
        data-role="system"
        data-entities="row"
      >
        <div className="group/reasoning-activity relative min-w-0 flex-1 flex flex-col gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2 py-1 text-body-small text-muted">
            <span className="min-w-0 text-body-ui leading-body-ui text-muted">{content}</span>
            <MessageTimestamp createdAt={createdAt} />
          </div>
        </div>
      </div>
    );
  }

  if (role === 'user') {
    const pending = status === 'pending' || status === 'optimistic';
    const editable = !pending && Boolean(messageId) && typeof onEditMessage === 'function';
    return (
      <div
        className={className ?? 'group/message my-2 flex w-full justify-end'}
        data-testid="conversation-message-row"
        data-role="user"
        data-status={status ?? 'complete'}
        data-editing={editing ? 'true' : undefined}
        data-entities="row"
      >
        <div className="w-fit min-w-0 max-w-full @[540px]:max-w-[80%]">
          {editing ? (
            <div
              data-testid="user-message-edit"
              data-editing="true"
              className={`${USER_BUBBLE_BASE_CLASS} ${USER_BUBBLE_DEFAULT_CLASS} flex flex-col gap-2`}
            >
              <textarea
                ref={textareaRef}
                data-testid="user-message-edit-input"
                aria-label="Edit message"
                value={draft}
                rows={Math.min(12, Math.max(2, draft.split('\n').length))}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    commitEditing();
                  } else if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    commitEditing();
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    cancelEditing();
                  }
                }}
                className={EDIT_TEXTAREA_CLASS}
              />
              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  data-testid="user-message-edit-cancel"
                  aria-label="Cancel edit"
                  title="Cancel edit"
                  onClick={cancelEditing}
                  className={EDIT_CANCEL_BUTTON_CLASS}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="user-message-edit-save"
                  aria-label="Update message"
                  title="Update message"
                  onClick={commitEditing}
                  className={EDIT_SAVE_BUTTON_CLASS}
                >
                  Save
                </button>
              </div>
            </div>
          ) : (
            <div
              data-testid="user-message-bubble"
              data-user-message-bubble=""
              data-a11y-chat-announcement="conversation"
              data-markdown-compact=""
              data-selectable="true"
              onDoubleClick={editable && !editing ? startEditing : undefined}
              className={`${USER_BUBBLE_BASE_CLASS} ${pending ? USER_BUBBLE_PENDING_CLASS : USER_BUBBLE_DEFAULT_CLASS}`}
            >
              <MemoMarkdownLite text={content} className={MARKDOWN_ROOT_CLASS} />
              {attachments && attachments.length > 0 ? <UserMessageAttachments attachments={attachments} /> : null}
            </div>
          )}
          <div data-testid="user-message-actions" className={USER_ACTIONS_CLASS}>
            <span className={USER_ACTION_INNER_CLASS}>
              {pending ? (
                <span className="text-body-small text-muted">Pending</span>
              ) : createdAt ? (
                <MessageTimestamp
                  createdAt={createdAt}
                  className="rounded-tiny! text-body-small text-muted focus-visible:!outline-offset-2"
                />
              ) : null}
              {editable && !editing ? (
                <button
                  type="button"
                  data-testid="user-message-edit-button"
                  data-edit-message-button=""
                  aria-label="Edit message"
                  title="Edit"
                  onClick={startEditing}
                  className={ACTION_BUTTON_CLASS}
                >
                  <EditIcon size={CONVERSATION_ICON_SIZE.action} className="shrink-0" />
                </button>
              ) : null}
              <CopyButton label="Copy user message" description="Copy" copied={copied} onCopy={copy} />
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (role === 'assistant') {
    const failed = effectiveStatus === 'error' || effectiveStatus === 'failed';
    const interrupted = effectiveStatus === 'interrupted' || effectiveStatus === 'cancelled';
    const hasContent = content.trim().length > 0;
    return (
      <div
        className={className ?? 'group/message flex w-full justify-start'}
        data-testid="conversation-message-row"
        data-role="assistant"
        data-status={effectiveStatus}
        data-entities="row"
      >
        <div className="group/reasoning-activity relative min-w-0 flex-1 flex flex-col gap-2">
          <div
            data-assistant-message-id={messageId}
            data-entities="text"
            data-markdown-compact=""
            data-markdown-breakout=""
            data-selectable="true"
            data-a11y-chat-announcement="conversation"
            data-a11y-announcement-id={messageId && !isStreaming ? messageId : undefined}
            className={failed ? 'text-danger' : undefined}
          >
            {isStreaming && content.length === 0 ? (
              <p className="text-body-ui leading-body-ui text-muted" data-testid="assistant-message-pending">
                Working
              </p>
            ) : (
              <MemoMarkdownLite text={displayedContent} className={MARKDOWN_ROOT_CLASS} streaming={isStreaming} />
            )}
            {!isStreaming && interrupted && content.length > 0 ? (
              <p
                className="text-body-small text-muted"
                data-a11y-chat-announcement="conversation"
                data-a11y-announcement-id={messageId ? `${messageId}::incomplete` : undefined}
              >
                Incomplete response
              </p>
            ) : null}
          </div>
          {!isStreaming && hasContent ? (
            <div className={ASSISTANT_ACTION_ROW_CLASS}>
              <div className="flex min-w-0 items-center gap-1">
                <div data-testid="assistant-message-actions" className={ASSISTANT_ACTIONS_CLASS}>
                  <CopyButton
                    label="Copy assistant message"
                    description="Copy response"
                    copied={copied}
                    onCopy={copy}
                  />
                  {createdAt ? (
                    <span className={ASSISTANT_TIMESTAMP_WRAPPER_CLASS}>
                      <MessageTimestamp
                        createdAt={createdAt}
                        className="max-w-72 shrink truncate rounded-tiny! text-body-small text-muted"
                      />
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return null;
}

export const MessageBubble = memo(MessageBubbleComponent, areMessageBubblePropsEqual);

export default MessageBubble;
