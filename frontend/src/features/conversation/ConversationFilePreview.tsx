import { useEffect, useMemo, useRef, useState } from 'react';
import {
  detectFileLanguage,
  getFileLanguageDefinition,
  normalizeFilePath,
  splitFilePath,
  type FileLanguageId,
} from '@shared/domain/files';
import { useStore } from '@/lib/store';
import { workspaceStore } from '@/stores/workspaceStore';
import { tokenizeLines } from '@/features/viewers/highlight';
import { useWorkspaceFile } from '@/features/viewers/useWorkspaceFile';
import '../viewers/viewers.css';
import { ChevronRightIcon, CopyIcon, FileIcon } from './icons';

export interface ConversationFilePreviewProps {
  path: string;
  content?: string;
  language?: FileLanguageId | (string & {});
  startLine?: number;
  endLine?: number;
  maxHeight?: number | string;
  className?: string;
  onOpen?: (path: string, options?: { line?: number }) => void;
}

const DEFAULT_MAX_HEIGHT = '360px';
const PREVIEW_MAX_LINES = 18;
const PREVIEW_MAX_CHARS = 1200;
const EMPTY_PREVIEW_TEXT = 'No content';
const FAILED_PREVIEW_TEXT = 'No error details';
const LOADING_PREVIEW_TEXT = 'Loading…';
const BINARY_PREVIEW_TEXT = 'This file is binary and cannot be shown in the text editor.';
const LARGE_FILE_NOTICE = 'Large file — read-only';
const TRUNCATED_SUFFIX_PATTERN = /\n\n\[(Output truncated\.[^\n]*)\]\s*$/;
const NUMBERED_LINE_PATTERN = /^\s*\d+[→|:.] ?/;
const NUMBERED_LINE_ANY_PATTERN = /^\s*\d+[→|:.]/m;
const HIDDEN_DIRECTORIES = new Set([
  '.github', '.vscode', '.idea', '.git', '.next', '.cache', '.husky', '.storybook', '.turbo', '.vercel',
  '.yarn', '.pnpm', '.npm', '.docusaurus', '.devcontainer', '.changeset', '.cargo', '.claude', '.codex',
  '.config', '.ssh',
]);
const KNOWN_NO_EXTENSION_FILES = new Set([
  'README', 'LICENSE', 'COPYING', 'AUTHORS', 'Dockerfile', 'Containerfile', 'Makefile', 'Procfile', 'Justfile',
  'Rakefile', 'Gemfile', 'Brewfile', 'Vagrantfile', 'CHANGELOG', 'CONTRIBUTING', 'NOTICE', 'VERSION', 'INSTALL',
  'TODO', 'PATENTS', 'CODEOWNERS', 'WORKSPACE', 'BUILD',
]);

const HEADER_ACTION_CLASS =
  'flex shrink-0 items-center gap-1 rounded-small px-1 py-0.5 text-caption text-muted transition-colors hover:bg-control-transparent-hover hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default cursor-pointer disabled:cursor-default';
const SHOW_FULL_FILE_CLASS =
  'w-full cursor-pointer border-muted border-t bg-[color-mix(in_srgb,var(--background-color-muted)_55%,var(--background-color-default))] px-3 py-2 text-center text-caption leading-caption text-muted hover:bg-muted hover:text-default focus-visible:bg-muted focus-visible:text-default focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-default';
const FILE_TRIGGER_CLASS =
  'flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 text-left text-body-ui leading-body-ui text-muted text-inherit underline-offset-3 hover:text-default hover:underline hover:[text-decoration-color:var(--text-color-muted)] hover:[text-decoration-style:dashed] focus-visible:text-default focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default';

interface ParsedPreview {
  content: string;
  notice: string | null;
}

function splitTruncationNotice(text: string): ParsedPreview {
  const match = TRUNCATED_SUFFIX_PATTERN.exec(text);
  if (!match) return { content: text, notice: null };
  return { content: text.slice(0, match.index), notice: match[1] ?? null };
}

function countTextLines(text: string): number {
  if (text.length === 0) return 0;
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines.length;
}

function fileNameOf(path: string): string {
  const normalized = normalizeFilePath(path).replace(/\/+$/, '');
  const slash = normalized.lastIndexOf('/');
  return slash === -1 ? normalized : normalized.slice(slash + 1) || normalized;
}

function isHiddenDirPath(path: string): boolean {
  const normalized = normalizeFilePath(path);
  if (normalized.endsWith('/')) return true;
  return HIDDEN_DIRECTORIES.has(fileNameOf(normalized));
}

function isHiddenOrKnownFile(path: string): boolean {
  const name = fileNameOf(path);
  if (name.length > 1 && name.startsWith('.') && !HIDDEN_DIRECTORIES.has(name)) return true;
  return KNOWN_NO_EXTENSION_FILES.has(name);
}

function isFilePath(path: string): boolean {
  if (!path || isHiddenDirPath(path)) return false;
  const name = fileNameOf(path);
  return isHiddenOrKnownFile(path) || name.lastIndexOf('.') > 0;
}

function looksLikeFileListing(text: string, path: string): boolean {
  if (path && isHiddenDirPath(path)) return true;
  if (NUMBERED_LINE_ANY_PATTERN.test(text) || (path && isHiddenOrKnownFile(path))) return false;
  const trimmedLines = text
    .replace(/\r\n/g, '\n')
    .replace(/\n+$/, '')
    .split('\n')
    .map((line) => line.trim());
  if (trimmedLines.some((line) => /[{};=<>`]/.test(line) || /^(?:#!|\/\/|\/\*|\*\/|[#>*+-]\s|\d+[.)]\s)/.test(line))) {
    return false;
  }
  if (trimmedLines.length < 2 || trimmedLines.some((line) => !line || /\s/.test(line))) return false;
  if (trimmedLines.some((line) => /[./\\_-]/.test(line))) return true;
  return !(path && isFilePath(path));
}

function stripLineNumberPrefixes(text: string): string {
  const lines = text.split('\n');
  const nonEmpty = lines.filter((line) => line.trim());
  if (nonEmpty.length === 0) return text;
  const numbered = nonEmpty.filter((line) => NUMBERED_LINE_PATTERN.test(line));
  if (numbered.length / nonEmpty.length < 0.8) return text;
  return lines.map((line) => line.replace(NUMBERED_LINE_PATTERN, '')).join('\n');
}

function clampText(text: string): { text: string; isClamped: boolean } {
  let next = text;
  let clamped = false;
  const lines = next.split('\n');
  if (lines.length > PREVIEW_MAX_LINES) {
    next = lines.slice(0, PREVIEW_MAX_LINES).join('\n');
    clamped = true;
  }
  if (next.length > PREVIEW_MAX_CHARS) {
    next = next.slice(0, PREVIEW_MAX_CHARS);
    clamped = true;
  }
  return { text: next, isClamped: clamped };
}

function positiveInteger(value: number | undefined): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

function rangeLabelOf(
  startLine: number | undefined,
  endLine: number | undefined,
  count: number,
  isListing: boolean,
): string | null {
  const start = positiveInteger(startLine);
  if (start === null) return null;
  const end = positiveInteger(endLine);
  if (end !== null && end >= start) return `${start}-${end}`;
  if (!isListing && count > 0) return `${start}-${start + count - 1}`;
  return `${start}`;
}

function resolveLanguage(language: ConversationFilePreviewProps['language'], path: string): FileLanguageId {
  if (typeof language === 'string' && getFileLanguageDefinition(language as FileLanguageId)) {
    return language as FileLanguageId;
  }
  return detectFileLanguage(path);
}

function normalizeMaxHeight(maxHeight: number | string | undefined): string {
  if (typeof maxHeight === 'number') return `${maxHeight}px`;
  if (typeof maxHeight === 'string' && maxHeight.trim().length > 0) return maxHeight;
  return DEFAULT_MAX_HEIGHT;
}

export function ConversationFilePreview({
  path,
  content,
  language,
  startLine,
  endLine,
  maxHeight,
  className,
  onOpen,
}: ConversationFilePreviewProps) {
  const workspaceId = useStore(workspaceStore, (state) => state.activeWorkspaceId);
  const remote = content === undefined;
  const { file, loading, loadError } = useWorkspaceFile({
    workspaceId,
    path,
    enabled: remote && Boolean(workspaceId) && Boolean(path),
  });

  const [collapsed, setCollapsed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current !== null) clearTimeout(copyTimer.current);
    },
    [],
  );

  useEffect(() => {
    setShowAll(false);
    setCopyState('idle');
  }, [path, content]);

  const isLoading = remote && loading;
  const isFailed = remote && Boolean(loadError);
  const isBinary = remote && file?.binary === true;
  const sourceTruncated = remote && file?.truncated === true;
  const rawSource = remote ? (file && !file.binary ? file.content : '') : content;
  const errorText = isFailed ? loadError ?? FAILED_PREVIEW_TEXT : '';

  const { content: stableContent, notice } = useMemo(
    () => (isFailed ? { content: errorText, notice: null } : splitTruncationNotice(rawSource)),
    [isFailed, errorText, rawSource],
  );

  const isListing = useMemo(() => looksLikeFileListing(stableContent, path), [stableContent, path]);
  const showCode = !isLoading && !isFailed && !isBinary && stableContent.trim().length > 0 && !isListing;
  const displaySource = showCode ? stripLineNumberPrefixes(stableContent) : stableContent;
  const lineCount = countTextLines(stableContent);
  const listingCount = isListing ? stableContent.split('\n').filter((line) => line.trim()).length : lineCount;
  const rangeLabel = rangeLabelOf(startLine, endLine, isListing ? listingCount : lineCount, isListing);

  const clampEnabled = isListing || (showCode && rangeLabel === null);
  const clamped = useMemo(
    () => (clampEnabled ? clampText(displaySource) : { text: displaySource, isClamped: false }),
    [clampEnabled, displaySource],
  );
  const visibleText = showAll || !clamped.isClamped ? displaySource : clamped.text;
  const lineStart = positiveInteger(startLine) ?? 1;
  const resolvedLanguage = useMemo<FileLanguageId>(
    () => {
      if (language) return resolveLanguage(language, path);
      if (remote && file?.language) return file.language;
      return detectFileLanguage(path);
    },
    [language, remote, file?.language, path],
  );
  const tokens = useMemo(
    () => (showCode ? tokenizeLines(visibleText, resolvedLanguage) : []),
    [showCode, visibleText, resolvedLanguage],
  );

  const bodyMaxHeight = normalizeMaxHeight(maxHeight);
  const normalizedPath = normalizeFilePath(path);
  const { dir, name } = splitFilePath(normalizedPath);
  const triggerDisabled = !onOpen;

  const handleOpen = () => {
    if (!onOpen) return;
    const line = positiveInteger(startLine) ?? undefined;
    onOpen(path, line !== undefined ? { line } : undefined);
  };

  const handleCopy = () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      setCopyState('failed');
      return;
    }
    void navigator.clipboard
      .writeText(rawSource)
      .then(() => {
        setCopyState('copied');
        if (copyTimer.current !== null) clearTimeout(copyTimer.current);
        copyTimer.current = setTimeout(() => setCopyState('idle'), 1500);
      })
      .catch(() => setCopyState('failed'));
  };

  const copyLabel = copyState === 'copied' ? 'Copied' : 'Copy';
  const copyTitle = copyState === 'copied' ? 'Copied to clipboard' : copyState === 'failed' ? 'Copy failed' : 'Copy';
  const rawButtonTitle = isFailed ? 'Raw error output' : 'Raw file output';

  const fileNameBlock = (
    <span className="block min-w-0 truncate" title={path}>
      {dir ? <span className="font-normal text-muted">{dir}/</span> : null}
      <span className="text-inherit">{name}</span>
      {rangeLabel ? <span className="text-default">:{rangeLabel}</span> : null}
    </span>
  );

  let body;
  if (isLoading) {
    body = (
      <div className="px-3 py-2 text-body-ui leading-body-ui text-muted" data-testid="conversation-file-preview-loading">
        {LOADING_PREVIEW_TEXT}
      </div>
    );
  } else if (isBinary) {
    body = (
      <div className="px-3 py-2 text-body-ui leading-body-ui text-muted" data-testid="conversation-file-preview-binary">
        {BINARY_PREVIEW_TEXT}
      </div>
    );
  } else if (stableContent.trim().length === 0) {
    body = (
      <div className="px-3 py-2 text-body-ui leading-body-ui text-muted" data-testid="conversation-file-preview-empty">
        {isFailed ? FAILED_PREVIEW_TEXT : EMPTY_PREVIEW_TEXT}
      </div>
    );
  } else if (showCode) {
    body = (
      <div className="overflow-auto" style={{ maxHeight: bodyMaxHeight }} data-testid="conversation-file-preview-code">
        <div className="flex min-w-max font-mono text-code-block leading-code-block">
          <div
            className="sticky left-0 shrink-0 select-none whitespace-nowrap bg-[var(--background-color-diffBlob-normalNum)] text-right text-muted"
            aria-hidden="true"
            data-testid="conversation-file-preview-line-numbers"
          >
            {tokens.map((_, index) => (
              <div key={index} className="min-h-[1lh] whitespace-nowrap px-2 tabular-nums">
                {lineStart + index}
              </div>
            ))}
          </div>
          <div
            className="min-w-0 flex-1 select-text"
            role="textbox"
            tabIndex={0}
            aria-readonly="true"
            aria-multiline="true"
            aria-label={`Preview ${path}`}
            data-selectable="true"
            data-file-keyboard-surface=""
            spellCheck={false}
          >
            {tokens.map((lineTokens, lineIndex) => (
              <div key={lineIndex} className="min-h-[1lh] px-2 whitespace-pre">
                {lineTokens.length === 0
                  ? '\u200b'
                  : lineTokens.map((token, tokenIndex) => (
                      <span key={tokenIndex} className={`tok-${token.type}`}>
                        {token.value}
                      </span>
                    ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="overflow-auto" style={{ maxHeight: bodyMaxHeight }} data-testid="conversation-file-preview-raw">
        <div className="select-text px-3 py-2">
          <pre
            className={`min-w-0 whitespace-pre-wrap break-all font-mono text-code-block leading-code-block ${
              isFailed ? 'text-danger' : 'text-default'
            }`}
            data-selectable="true"
          >
            {visibleText}
          </pre>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`min-w-0 overflow-hidden rounded-medium border border-muted bg-default ${className ?? ''}`}
      data-testid="conversation-file-preview"
      data-file-preview-path={path}
    >
      <div
        className="flex items-center justify-between gap-3 border-b border-muted px-3 py-1.5"
        data-testid="conversation-file-preview-header"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <button
            type="button"
            aria-expanded={!collapsed}
            aria-label={collapsed ? `Expand ${name}` : `Collapse ${name}`}
            data-testid="conversation-file-preview-toggle"
            onClick={() => setCollapsed((value) => !value)}
            className={HEADER_ACTION_CLASS}
          >
            <ChevronRightIcon size={12} className={`shrink-0 transition-transform ${collapsed ? '' : 'rotate-90'}`} />
          </button>
          {triggerDisabled ? (
            <span className="flex min-w-0 max-w-full items-center gap-1.5 text-body-ui leading-body-ui text-muted">
              <span aria-hidden="true" className="inline-flex shrink-0">
                <FileIcon size={12} className="text-muted" />
              </span>
              {fileNameBlock}
            </span>
          ) : (
            <button
              type="button"
              onClick={handleOpen}
              aria-label={`Open file in a new tab ${path}`}
              data-testid="conversation-file-preview-file"
              className={FILE_TRIGGER_CLASS}
            >
              <span aria-hidden="true" className="inline-flex shrink-0">
                <FileIcon size={12} className="text-muted" />
              </span>
              {fileNameBlock}
            </button>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {isLoading ? (
            <span className="text-body-ui leading-body-ui text-muted" data-testid="conversation-file-preview-loading-label">
              {LOADING_PREVIEW_TEXT}
            </span>
          ) : null}
          {isFailed ? (
            <span className="text-body-ui leading-body-ui text-danger" data-testid="conversation-file-preview-failed-label">
              Failed
            </span>
          ) : null}
          {clamped.isClamped && isListing ? (
            <button
              type="button"
              aria-label={rawButtonTitle}
              aria-pressed={showAll}
              title={rawButtonTitle}
              data-testid="conversation-file-preview-raw-toggle"
              onClick={() => setShowAll((value) => !value)}
              className={HEADER_ACTION_CLASS}
            >
              {rawButtonTitle}
            </button>
          ) : null}
          <button
            type="button"
            aria-label={copyLabel}
            title={copyTitle}
            data-testid="conversation-file-preview-copy"
            onClick={handleCopy}
            disabled={isLoading}
            className={HEADER_ACTION_CLASS}
          >
            <CopyIcon size={12} className="shrink-0" />
            <span>{copyLabel}</span>
          </button>
          {onOpen ? (
            <button
              type="button"
              aria-label={`Open file in a new tab ${path}`}
              data-testid="conversation-file-preview-open"
              onClick={handleOpen}
              className={HEADER_ACTION_CLASS}
            >
              Open file
            </button>
          ) : null}
        </div>
      </div>
      {collapsed ? null : (
        <div className="relative w-full" data-testid="conversation-file-preview-content">
          {body}
          {showCode && clamped.isClamped && !showAll ? (
            <button
              type="button"
              data-testid="conversation-file-preview-show-full"
              onClick={() => setShowAll(true)}
              className={SHOW_FULL_FILE_CLASS}
            >
              Show full file
            </button>
          ) : null}
        </div>
      )}
      {notice ? (
        <p
          data-testid="view-truncation-notice"
          data-selectable="true"
          data-agent-transcript-ancillary=""
          className="border-t border-muted px-3 py-2 text-body-small text-muted"
        >
          {notice}
        </p>
      ) : null}
      {sourceTruncated ? (
        <p
          data-testid="view-truncation-notice"
          data-selectable="true"
          data-agent-transcript-ancillary=""
          className="border-t border-muted px-3 py-2 text-body-small text-muted"
        >
          {LARGE_FILE_NOTICE}
        </p>
      ) : null}
    </div>
  );
}

export default ConversationFilePreview;
