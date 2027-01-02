import { type CSSProperties, type ReactNode, memo, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useSetting } from '@/stores/settingsStore';
import { ConversationTreeLine } from './ConversationTreeLine';
import { CONVERSATION_ICON_SIZE, ChevronRightIcon, ThoughtBalloonIcon } from './icons';
import { MarkdownLite } from './MarkdownLite';
import { formatThoughtDuration, formatDurationMs } from './format';
import {
  hasExpandedReasoning,
  markReasoningExpanded,
  REASONING_COLLAPSED_SETTING_KEY,
  subscribeReasoningExpansion,
} from './reasoningVisibility';

const CODE_FENCE_PATTERN = /```[\s\S]*?```/g;
const HEADING_LINE_PATTERN = /^#{1,6}\s+\S.*$/;
const BOLD_LINE_PATTERN = /^(\*\*|__)(?!\s).*\S\1$/;
const SENTENCE_END_PATTERN = /[.!?](?=\s|$)/g;
const ABBREVIATION_END_PATTERN = /\b(?:e\.g|i\.e|cf|vs|figs?|dr|mr|mrs|prof)\.$/i;
const ETC_END_PATTERN = /\betc\.$/i;
const NEXT_CAPITAL_PATTERN = /^[A-Z0-9"“'‘]/;
const SUMMARY_MIN_SENTENCE_OFFSET = 10;
const SUMMARY_MAX_LENGTH = 80;
const SUMMARY_MIN_WORD_BREAK = 20;
const SHORTCUT_HINT_DELAY_MS = 5000;
const COLLAPSIBLE_DURATION_MS = 200;

const DISCLOSURE_BUTTON_CLASS =
  'group flex w-full cursor-pointer items-center gap-2 rounded-small text-left text-body-ui leading-body-ui text-muted hover:text-default focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-default';

const DISCLOSURE_ICON_CLASS = 'relative flex shrink-0 items-center justify-center size-3.5';

const DISCLOSURE_ICON_DEFAULT_CLASS =
  'absolute inset-0 flex items-center justify-center group-hover:opacity-0 group-focus-visible:opacity-0 group-data-panel-open:opacity-0';

const DISCLOSURE_ICON_CHEVRON_CLASS =
  'absolute inset-0 flex items-center justify-center text-muted opacity-0 transition-[rotate] duration-150 ease-out motion-reduce:transition-none group-hover:opacity-100 group-focus-visible:opacity-100 group-data-panel-open:rotate-90 group-data-panel-open:opacity-100';

const REASONING_MARKDOWN_CLASS =
  'pt-1.5 text-body-ui italic leading-body-ui [&_code]:not-italic [&_pre]:not-italic [&_em]:not-italic [&_pre]:p-2 [&_pre]:max-h-48 [&_pre]:overflow-auto [&_pre]:text-[0.85em] [&_pre_code]:text-inherit';

const CODE_SEGMENT_PREFIX = '\uE000REASONING_CODE_SEGMENT_';
const CODE_SEGMENT_SUFFIX = '\uE001';
const CODE_SEGMENT_PATTERN = /\u{E000}REASONING_CODE_SEGMENT_(\d+)\u{E001}/gu;

function isStandaloneMarkdownLine(line: string): boolean {
  if (!line || line.includes('\n')) return false;
  return HEADING_LINE_PATTERN.test(line) || BOLD_LINE_PATTERN.test(line);
}

function runOutsideCodeSegments(text: string, transform: (plain: string) => string): string {
  const segments: string[] = [];
  const masked = text.replace(CODE_FENCE_PATTERN, (match) => {
    const token = `${CODE_SEGMENT_PREFIX}${segments.length}${CODE_SEGMENT_SUFFIX}`;
    segments.push(match);
    return token;
  });
  const transformed = transform(masked);
  return transformed.replace(CODE_SEGMENT_PATTERN, (match, index: string) => segments[Number(index)] ?? match);
}

function separateStandaloneMarkdownLines(text: string): string {
  const lines = text.split('\n');
  const output: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const split = line.match(/^(.*[.!?:])((?:\*\*|__)[^\n]+?(?:\*\*|__))$/);
    if (split && isStandaloneMarkdownLine(split[2].trim())) {
      output.push(split[1].trimEnd());
      output.push('');
      output.push(split[2].trim());
      continue;
    }
    const trimmed = line.trim();
    if (!isStandaloneMarkdownLine(trimmed)) {
      output.push(line);
      continue;
    }
    if (output.length > 0 && output[output.length - 1] !== '') output.push('');
    output.push(trimmed);
    if (index < lines.length - 1 && lines[index + 1] !== '' && output[output.length - 1] !== '') output.push('');
  }
  return output.join('\n').replace(/\n{3,}/g, '\n\n');
}

function stripLeadingHeadingLine(text: string): string {
  const newline = text.indexOf('\n');
  if (newline === -1) return text;
  const first = text.slice(0, newline).trim();
  const rest = text.slice(newline + 1).trim();
  if (!rest || !isStandaloneMarkdownLine(first)) return text;
  return rest;
}

export function normalizeReasoningMarkdown(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replaceAll('\r\n', '\n').replace(/\n{3,}/g, '\n\n');
  const separated = runOutsideCodeSegments(normalized, separateStandaloneMarkdownLines);
  return stripLeadingHeadingLine(separated) || null;
}

function stripBlockPrefixes(line: string): string {
  let current = line.trim();
  for (;;) {
    const next = current
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s?/, '')
      .replace(/^(?:[-+*]|\d+\.)\s+/, '')
      .trim();
    if (next === current) return current;
    current = next;
  }
}

function stripInlineMarkdown(line: string): string {
  return stripBlockPrefixes(line)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(\*|_)(.+?)\1/g, '$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/\\([!-/:-@[-`{-~])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function findSentenceEnd(text: string, offset: number): number {
  SENTENCE_END_PATTERN.lastIndex = offset;
  for (let match = SENTENCE_END_PATTERN.exec(text); match; match = SENTENCE_END_PATTERN.exec(text)) {
    const head = text.slice(0, match.index + 1);
    const rest = text.slice(match.index + 1).trimStart();
    if (ABBREVIATION_END_PATTERN.test(head)) continue;
    if (ETC_END_PATTERN.test(head) && rest !== '' && !NEXT_CAPITAL_PATTERN.test(rest)) continue;
    return match.index;
  }
  return -1;
}

function isListLine(line: string): boolean {
  return (
    line.startsWith('- ') ||
    (line.startsWith('* ') && !line.startsWith('**')) ||
    line.startsWith('| ') ||
    /^\d+\.\s/.test(line)
  );
}

function summarizeParagraph(block: string): string | null {
  const firstLine = block.split('\n')[0];
  if (!firstLine || isListLine(firstLine)) return null;
  const plain = stripInlineMarkdown(firstLine);
  if (!plain) return null;
  const end = findSentenceEnd(plain, SUMMARY_MIN_SENTENCE_OFFSET);
  if (end < 0) return null;
  const sentence = plain.slice(0, end + 1);
  if (sentence.length <= SUMMARY_MAX_LENGTH) return sentence;
  const head = sentence.slice(0, SUMMARY_MAX_LENGTH);
  const space = head.lastIndexOf(' ');
  return `${space > SUMMARY_MIN_WORD_BREAK ? head.slice(0, space) : head}…`;
}

export function reasoningSummary(content: string | undefined): string | null {
  if (!content?.trim()) return null;
  const paragraphs = content
    .replaceAll('\r\n', '\n')
    .replace(CODE_FENCE_PATTERN, '')
    .split(/\n\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  for (let index = paragraphs.length - 1; index >= 0; index -= 1) {
    const paragraph = paragraphs[index];
    if (isStandaloneMarkdownLine(paragraph.trim())) continue;
    const sentence = summarizeParagraph(paragraph);
    if (sentence) return sentence;
  }
  return null;
}

function defaultReasoningToggleShortcut(): string {
  if (typeof navigator === 'undefined') return 'Ctrl+Alt+R';
  const platform = navigator.platform || navigator.userAgent || '';
  return /Mac|iPhone|iPad/i.test(platform) ? 'Ctrl+T' : 'Ctrl+Alt+R';
}

const MemoMarkdownLite = memo(MarkdownLite);

function ShimmerLabel({ text }: { text: string }) {
  const spread = Math.max(24, Math.round(text.length * 2));
  const style = {
    '--text-shimmer-duration': '2s',
    '--text-shimmer-spread': `${spread}px`,
  } as CSSProperties;
  return (
    <span data-text-shimmer="" className="shrink-0" style={style}>
      {text}
      <span className="text-shimmer-overlay" aria-hidden="true">
        <span className="text-shimmer-overlay-text" data-text={text} />
      </span>
    </span>
  );
}

function CollapsiblePanel({ open, children }: { open: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [expanded, setExpanded] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const frame = window.requestAnimationFrame(() => setExpanded(true));
      return () => window.cancelAnimationFrame(frame);
    }
    setExpanded(false);
    const timer = window.setTimeout(() => setMounted(false), COLLAPSIBLE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  if (!open && !mounted) return null;

  const style: CSSProperties = {
    gridTemplateRows: expanded ? '1fr' : '0fr',
    transitionDuration: `${COLLAPSIBLE_DURATION_MS}ms`,
  };

  return (
    <div
      className="grid transition-[grid-template-rows] ease-[cubic-bezier(0.32,0.72,0,1)]"
      style={style}
    >
      <div
        aria-hidden={!open || undefined}
        data-collapsible-panel-clip-state={open ? 'open' : 'closed'}
        className="min-h-0 overflow-hidden"
      >
        {mounted ? children : null}
      </div>
    </div>
  );
}

export interface ReasoningActivityRowProps {
  content: string;
  isActive?: boolean;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  thoughtMs?: number;
  announcementId?: string;
  shortcutLabel?: string;
  treeLine?: boolean;
  treeLineClassName?: string;
}

function ReasoningActivityRowComponent({
  content,
  isActive = false,
  collapsed,
  onCollapsedChange,
  startedAt,
  completedAt,
  durationMs,
  thoughtMs,
  announcementId,
  shortcutLabel,
  treeLine = false,
  treeLineClassName,
}: ReasoningActivityRowProps) {
  const expandedEver = useSyncExternalStore(
    subscribeReasoningExpansion,
    () => hasExpandedReasoning(),
    () => false,
  );
  const [shortcutHintVisible, setShortcutHintVisible] = useState(false);

  const normalized = useMemo(() => normalizeReasoningMarkdown(content), [content]);
  const hasContent = normalized !== null;
  const summary = useMemo(
    () => (isActive && collapsed ? reasoningSummary(content) : null),
    [content, isActive, collapsed],
  );
  const defaultShortcut = useMemo(() => defaultReasoningToggleShortcut(), []);
  const shortcut = shortcutLabel ?? defaultShortcut;

  useEffect(() => {
    if (!isActive || !collapsed || !hasContent || expandedEver || !shortcut) {
      setShortcutHintVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setShortcutHintVisible(true), SHORTCUT_HINT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [isActive, collapsed, hasContent, expandedEver, shortcut]);

  const label = isActive
    ? 'Thinking'
    : (formatDurationMs(durationMs) ?? formatDurationMs(thoughtMs) ?? formatThoughtDuration(startedAt, completedAt));
  const expanded = !collapsed;

  const handleToggle = useCallback(() => {
    if (collapsed) markReasoningExpanded();
    onCollapsedChange(!collapsed);
  }, [collapsed, onCollapsedChange]);

  if (!hasContent) return null;

  return (
    <div
      className="relative"
      data-testid="assistant-reasoning-progress"
      data-a11y-chat-announcement="reasoning"
      data-a11y-announcement-id={announcementId}
      data-a11y-chat-announcement-copy={true}
      data-streaming={isActive ? 'true' : undefined}
    >
      {treeLine ? <ConversationTreeLine active={isActive} className={treeLineClassName} /> : null}
      <button
        type="button"
        data-disclosure-row-button=""
        data-testid="assistant-reasoning-toggle"
        {...(expanded ? { 'data-panel-open': '' } : {})}
        aria-expanded={expanded}
        onClick={handleToggle}
        className={DISCLOSURE_BUTTON_CLASS}
      >
        <span className={DISCLOSURE_ICON_CLASS} aria-hidden="true">
          <span data-disclosure-visual="default" className={DISCLOSURE_ICON_DEFAULT_CLASS}>
            <ThoughtBalloonIcon size={CONVERSATION_ICON_SIZE.thought} className="text-muted" />
          </span>
          <span data-disclosure-visual="chevron" className={DISCLOSURE_ICON_CHEVRON_CLASS}>
            <ChevronRightIcon size={CONVERSATION_ICON_SIZE.thought} />
          </span>
        </span>
        {isActive ? <ShimmerLabel text={label} /> : <span className="min-w-0 truncate">{label}</span>}
        {summary ? (
          <>
            <span className="shrink-0 text-disabled">·</span>
            <span className="min-w-0 truncate text-disabled">{summary}</span>
          </>
        ) : null}
        {shortcutHintVisible ? (
          <>
            <span className="shrink-0 text-disabled">·</span>
            <span className="shrink-0 text-disabled">{shortcut} to expand</span>
          </>
        ) : null}
      </button>
      <CollapsiblePanel open={expanded}>
        <div className="pb-1.5" data-testid="assistant-reasoning-body" data-selectable="true">
          <div className="ml-[6.5px] border-l border-muted pl-4">
            <MemoMarkdownLite text={normalized ?? ''} streaming={isActive} className={REASONING_MARKDOWN_CLASS} />
          </div>
        </div>
      </CollapsiblePanel>
    </div>
  );
}

export function areReasoningActivityRowPropsEqual(
  prev: ReasoningActivityRowProps,
  next: ReasoningActivityRowProps,
): boolean {
  return (
    prev.content === next.content &&
    (prev.isActive ?? false) === (next.isActive ?? false) &&
    prev.collapsed === next.collapsed &&
    prev.onCollapsedChange === next.onCollapsedChange &&
    prev.startedAt === next.startedAt &&
    prev.completedAt === next.completedAt &&
    prev.durationMs === next.durationMs &&
    prev.thoughtMs === next.thoughtMs &&
    prev.announcementId === next.announcementId &&
    prev.shortcutLabel === next.shortcutLabel &&
    (prev.treeLine ?? false) === (next.treeLine ?? false) &&
    prev.treeLineClassName === next.treeLineClassName
  );
}

export const ReasoningActivityRow = memo(ReasoningActivityRowComponent, areReasoningActivityRowPropsEqual);

export interface ThoughtRowProps {
  content: string;
  isActive?: boolean;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  thoughtMs?: number;
  defaultCollapsed?: boolean;
  announcementId?: string;
  createdAt?: string;
  shortcutLabel?: string;
  treeLine?: boolean;
  treeLineClassName?: string;
}

export function areThoughtRowPropsEqual(prev: ThoughtRowProps, next: ThoughtRowProps): boolean {
  return (
    prev.content === next.content &&
    (prev.isActive ?? false) === (next.isActive ?? false) &&
    prev.startedAt === next.startedAt &&
    prev.completedAt === next.completedAt &&
    prev.durationMs === next.durationMs &&
    prev.thoughtMs === next.thoughtMs &&
    prev.defaultCollapsed === next.defaultCollapsed &&
    prev.announcementId === next.announcementId &&
    prev.createdAt === next.createdAt &&
    prev.shortcutLabel === next.shortcutLabel &&
    (prev.treeLine ?? false) === (next.treeLine ?? false) &&
    prev.treeLineClassName === next.treeLineClassName
  );
}

function ThoughtRowComponent({
  content,
  isActive = false,
  startedAt,
  completedAt,
  durationMs,
  thoughtMs,
  defaultCollapsed,
  announcementId,
  createdAt,
  shortcutLabel,
  treeLine = false,
  treeLineClassName,
}: ThoughtRowProps) {
  const settingCollapsed = useSetting<boolean>(REASONING_COLLAPSED_SETTING_KEY);
  const [localCollapsed, setLocalCollapsed] = useState<boolean | null>(null);
  const collapsed = localCollapsed ?? defaultCollapsed ?? settingCollapsed;
  const start = startedAt ?? createdAt;

  return (
    <div
      className="group/message flex w-full justify-start"
      data-testid="conversation-message-row"
      data-role="assistant"
      data-entities="reasoning"
    >
      <div className="group/reasoning-activity relative min-w-0 flex-1 flex flex-col gap-2">
        <div
          className="group-has-[[data-grouped-leading-reasoning]]/reasoning-activity:hidden"
          data-standalone-reasoning=""
          data-entities="reasoning"
        >
          <ReasoningActivityRow
            content={content}
            isActive={isActive}
            collapsed={collapsed}
            onCollapsedChange={setLocalCollapsed}
            startedAt={start}
            completedAt={completedAt}
            durationMs={durationMs}
            thoughtMs={thoughtMs}
            announcementId={announcementId}
            shortcutLabel={shortcutLabel}
            treeLine={treeLine}
            treeLineClassName={treeLineClassName}
          />
        </div>
      </div>
    </div>
  );
}

export const ThoughtRow = memo(ThoughtRowComponent, areThoughtRowPropsEqual);

export default ThoughtRow;
