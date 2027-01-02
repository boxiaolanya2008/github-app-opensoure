import { useEffect, useMemo, useState } from 'react';
import { detectFileLanguage } from '@shared/domain/files';
import { CheckIcon, ChevronRightIcon, ErrorIcon, ToolIcon } from './icons';
import { DirectoryTree, FolderIcon } from './DirectoryTree';
import { formatStartedTimestamp } from './format';
import { useClipboard } from './useClipboard';
import { tokenizeLines } from '../viewers/highlight';
import '../viewers/viewers.css';
import type { ToolCardProps } from './types';

export { buildDirectoryTree, DirectoryTree, FolderIcon, MAX_DIRECTORY_TREE_ROWS } from './DirectoryTree';
export type { DirectoryTreeNode } from './DirectoryTree';

export const VIEW_TOOLS = new Set([
  'view',
  'read',
  'read_file',
  'readfile',
  'view_file',
  'open_file',
  'cat',
  'inspect',
  'get_file',
  'read_file_content',
  'get_file_contents',
]);

export const LISTING_TOOLS = new Set([
  'list_dir',
  'list_files',
  'list_directory',
  'listdir',
  'ls',
  'list',
  'dir',
  'tree',
]);

const TRIGGER_CLASS =
  'flex w-full cursor-pointer items-center gap-2 text-left text-body-ui leading-body-ui text-muted hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default';

// Matches the original bundle's clamp limits (Ive = {maxChars:1200,maxLines:18}).
const MAX_CHARS = 1200;
const MAX_LINES = 18;

const LINE_PREFIX_RE = /^\s*\d+[→|:.] ?/;
const LINE_PREFIX_HINT_RE = /^\s*\d+[→|:.]/m;
const PATHISH_RE = /[./\\_-]/;
const CODE_SYMBOL_RE = /[{};=<>`]/;
const CODE_LINE_RE = /^(?:#!|\/\/|\/\*|\*\/|[#>*+-]\s|\d+[.)]\s)/;
const TRUNCATION_RE = /\n\n\[(Output truncated\.[^\n]*)\]\s*$/;

const ROOT_DOC_NAMES = new Set([
  'README', 'LICENSE', 'COPYING', 'AUTHORS', 'Dockerfile', 'Containerfile', 'Makefile', 'Procfile', 'Justfile',
  'Rakefile', 'Gemfile', 'Brewfile', 'Vagrantfile', 'CHANGELOG', 'CONTRIBUTING', 'NOTICE', 'VERSION', 'INSTALL',
  'TODO', 'PATENTS', 'CODEOWNERS', 'WORKSPACE', 'BUILD',
]);

const KNOWN_DIR_NAMES = new Set([
  '.github', '.vscode', '.idea', '.git', '.next', '.cache', '.husky', '.storybook', '.turbo', '.vercel', '.yarn',
  '.pnpm', '.npm', '.docusaurus', '.devcontainer', '.changeset', '.cargo', '.claude', '.codex', '.config', '.ssh',
]);

export interface DirectoryEntry {
  name: string;
  isDir: boolean;
  children?: DirectoryEntry[];
}

interface ParsedArguments {
  path: string;
  range: string;
  explicitDirectory: boolean | null;
  startLine: number;
}

interface ParsedResult {
  text: string;
  error: string;
  entries: DirectoryEntry[] | null;
  explicitDirectory: boolean | null;
  hasContentField: boolean;
}

function parseRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function parseArguments(message: ToolCardProps['message']): ParsedArguments {
  const args = parseRecord(message.arguments) ?? (message.arguments === undefined ? parseRecord(message.content) : null);
  let path = '';
  if (args) {
    for (const key of ['file_path', 'filePath', 'path', 'file', 'filename', 'directory', 'dir', 'target']) {
      const value = args[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        path = value.trim();
        break;
      }
    }
  }
  let explicitDirectory: boolean | null = null;
  if (args) {
    const flag = args.isDirectory ?? args.isDir ?? args.directory;
    if (typeof flag === 'boolean') explicitDirectory = flag;
  }
  const range = rangeLabel(args, 0);
  const startLine = positiveInt(Array.isArray(args?.view_range) ? args?.view_range[0] : null) ?? 1;
  return { path, range, explicitDirectory, startLine };
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

function rangeLabel(args: Record<string, unknown> | null, lines: number): string {
  const range = args?.view_range;
  if (!Array.isArray(range) || range.length === 0) return '';
  const start = positiveInt(range[0]);
  if (start === null) return '';
  const end = positiveInt(range[1]);
  if (end !== null && end >= start) return `${start}-${end}`;
  return lines > 0 ? `${start}-${start + lines - 1}` : `${start}`;
}

function normalizeSlashes(value: string): string {
  return value.replace(/\\/g, '/');
}

function baseName(path: string): string {
  const normalized = normalizeSlashes(path);
  const index = normalized.lastIndexOf('/');
  return index === -1 ? normalized : normalized.slice(index + 1) || normalized;
}

function endsWithSlashOrKnownDir(path: string): boolean {
  const normalized = normalizeSlashes(path);
  return normalized.endsWith('/') || KNOWN_DIR_NAMES.has(baseName(normalized));
}

function isRootDocName(path: string): boolean {
  const name = baseName(path);
  return (name.length > 1 && name.startsWith('.') && !KNOWN_DIR_NAMES.has(name)) || ROOT_DOC_NAMES.has(name);
}

function looksLikeExtensionFile(path: string): boolean {
  if (!path || endsWithSlashOrKnownDir(path)) return false;
  return isRootDocName(path) || baseName(path).lastIndexOf('.') > 0;
}

function looksLikeCode(content: string): boolean {
  return content.split('\n').some((line) => {
    const trimmed = line.trim();
    return CODE_SYMBOL_RE.test(trimmed) || CODE_LINE_RE.test(trimmed);
  });
}

function looksLikeNameList(content: string, path: string): boolean {
  const lines = content.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n').map((line) => line.trim());
  if (lines.length < 2 || lines.some((line) => !line || /\s/.test(line))) return false;
  if (lines.some((line) => PATHISH_RE.test(line))) return true;
  return path ? !looksLikeExtensionFile(path) : false;
}

// Port of the original bundle's directory heuristic (uhe).
function heuristicIsDir(content: string, path: string): boolean {
  if (path && endsWithSlashOrKnownDir(path)) return true;
  if (LINE_PREFIX_HINT_RE.test(content) || (path && isRootDocName(path)) || looksLikeCode(content)) return false;
  if (looksLikeNameList(content, path)) return true;
  return !(path && looksLikeExtensionFile(path));
}

function normalizeContent(content: string): string {
  const lines = content.split('\n');
  const nonEmpty = lines.filter((line) => line.trim());
  if (nonEmpty.length === 0 || nonEmpty.filter((line) => LINE_PREFIX_RE.test(line)).length / nonEmpty.length < 0.8) {
    return content;
  }
  return lines.map((line) => line.replace(LINE_PREFIX_RE, '')).join('\n');
}

function splitTruncation(content: string): { content: string; notice: string } {
  const match = TRUNCATION_RE.exec(content);
  if (!match) return { content, notice: '' };
  return { content: content.slice(0, match.index), notice: match[1] ?? '' };
}

function clampText(text: string): { text: string; isClamped: boolean } {
  let out = text;
  let isClamped = false;
  const lines = out.split('\n');
  if (lines.length > MAX_LINES) {
    out = lines.slice(0, MAX_LINES).join('\n');
    isClamped = true;
  }
  if (out.length > MAX_CHARS) {
    out = out.slice(0, MAX_CHARS);
    isClamped = true;
  }
  return { text: out, isClamped };
}

function entryFromString(raw: string): DirectoryEntry | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const isDir = /[\\/]$/.test(trimmed);
  const name = trimmed.replace(/[\\/]+$/, '') || trimmed;
  return { name, isDir };
}

function entryFromValue(value: unknown): DirectoryEntry | null {
  if (typeof value === 'string') return entryFromString(value);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  let name = '';
  for (const key of ['name', 'path', 'filename', 'title', 'entry', 'file', 'relative_path', 'relativePath']) {
    const candidate = record[key];
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      name = candidate.trim();
      break;
    }
  }
  if (!name) return null;
  const flag = record.isDirectory ?? record.isDir ?? record.directory;
  const type = record.type ?? record.kind;
  const childrenValue = record.children ?? record.entries ?? record.items;
  const children = Array.isArray(childrenValue) ? entriesFromArray(childrenValue) : undefined;
  const isDir =
    typeof flag === 'boolean'
      ? flag
      : typeof type === 'string'
        ? type.toLowerCase() === 'directory' || type.toLowerCase() === 'dir' || type.toLowerCase() === 'folder'
        : /[\\/]$/.test(name) || Boolean(children && children.length > 0);
  return { name: name.replace(/[\\/]+$/, '') || name, isDir, ...(children ? { children } : {}) };
}

function entriesFromArray(value: unknown[]): DirectoryEntry[] {
  const result: DirectoryEntry[] = [];
  for (const item of value) {
    const entry = entryFromValue(item);
    if (entry) result.push(entry);
  }
  return result;
}

const ENTRY_KEYS = ['entries', 'files', 'items', 'children', 'listing', 'dirs', 'directories', 'results'];

function parseEntriesField(record: Record<string, unknown>): DirectoryEntry[] | null {
  for (const key of ENTRY_KEYS) {
    const value = record[key];
    if (Array.isArray(value)) return entriesFromArray(value);
  }
  return null;
}

function entriesFromText(text: string): DirectoryEntry[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
  const entries: DirectoryEntry[] = [];
  for (const line of lines) {
    const entry = entryFromString(line);
    if (entry) entries.push(entry);
  }
  return entries;
}

function extractResult(message: ToolCardProps['message'], failed: boolean): ParsedResult {
  const raw = message.result;
  const fallbackError =
    failed && typeof message.content === 'string' && message.content.trim().length > 0 && (raw === undefined || raw === null)
      ? message.content
      : '';
  if (raw === undefined || raw === null) {
    return { text: '', error: failed ? fallbackError || 'No error details' : '', entries: null, explicitDirectory: null, hasContentField: false };
  }
  if (typeof raw === 'string') {
    const record = parseRecord(raw);
    if (record) return extractFromRecord(record, failed, message);
    return failed ? { text: '', error: raw || 'No error details', entries: null, explicitDirectory: null, hasContentField: false }
      : { text: raw, error: '', entries: null, explicitDirectory: null, hasContentField: false };
  }
  if (typeof raw === 'number' || typeof raw === 'boolean') {
    return { text: String(raw), error: failed ? String(raw) : '', entries: null, explicitDirectory: null, hasContentField: false };
  }
  if (Array.isArray(raw)) {
    return { text: '', error: '', entries: entriesFromArray(raw), explicitDirectory: true, hasContentField: false };
  }
  if (typeof raw === 'object') {
    return extractFromRecord(raw as Record<string, unknown>, failed, message);
  }
  return { text: '', error: '', entries: null, explicitDirectory: null, hasContentField: false };
}

function extractFromRecord(record: Record<string, unknown>, failed: boolean, message: ToolCardProps['message']): ParsedResult {
  const error = typeof record.error === 'string' ? record.error : '';
  const explicitDirFlag = record.isDirectory ?? record.isDir ?? record.directory;
  const explicitDirectory = typeof explicitDirFlag === 'boolean' ? explicitDirFlag : null;
  const entries = parseEntriesField(record);
  for (const key of ['content', 'output', 'text', 'contents']) {
    const value = record[key];
    if (typeof value === 'string' && value.length > 0) {
      if (entries && entries.length >= 0) {
        return { text: value, error, entries, explicitDirectory, hasContentField: true };
      }
      return { text: value, error, entries: null, explicitDirectory, hasContentField: true };
    }
  }
  if (entries) {
    return { text: '', error: error || (failed ? message.content : ''), entries, explicitDirectory, hasContentField: false };
  }
  if (typeof record.result !== 'undefined' && record.result !== record) {
    const nested = extractResult({ ...message, result: record.result }, failed);
    return { ...nested, error: error || nested.error, explicitDirectory: explicitDirectory ?? nested.explicitDirectory };
  }
  return { text: '', error, entries: null, explicitDirectory, hasContentField: false };
}

export function parseListingEntries(
  toolName: string | undefined,
  result: unknown,
  content: string | undefined,
  failed = false,
): DirectoryEntry[] | null {
  if (!LISTING_TOOLS.has(normalizeToolName(toolName))) return null;
  const parsed = extractResult(
    {
      id: '',
      role: 'tool',
      kind: 'tool_call',
      content: content ?? '',
      toolName,
      result,
      success: !failed,
      status: failed ? 'failed' : 'completed',
    },
    failed,
  );
  if (parsed.entries) return parsed.entries;
  const text = parsed.text || (failed ? parsed.error : '');
  return entriesFromText(text);
}

function normalizeToolName(name: string | undefined): string {
  return (name ?? '').trim().toLowerCase().replace(/\s+/g, '_').replace(/-/g, '_');
}

function formatBytes(count: number): string {
  if (count < 1024) return `${count} B`;
  if (count < 1024 * 1024) return `${(count / 1024).toFixed(1)} KB`;
  return `${(count / (1024 * 1024)).toFixed(1)} MB`;
}

function openFile(path: string, messageId: string) {
  if (typeof window === 'undefined' || !path) return;
  window.dispatchEvent(new CustomEvent('conversation:file-open', { detail: { path, messageId } }));
}

export function ViewTool({ message, className }: ToolCardProps) {
  const args = useMemo(() => parseArguments(message), [message]);
  const status = message.status;
  const running = status === 'running' || status === 'streaming';
  const failed = status === 'failed' || status === 'error' || message.success === false;
  const parsed = useMemo(() => extractResult(message, failed), [message, failed]);

  const toolName = normalizeToolName(message.toolName);
  const isListingTool = LISTING_TOOLS.has(toolName);
  const path = args.path;
  const startLine = args.startLine;
  const displayPath = path || 'unknown';
  const name = path ? baseName(path) : 'unknown';
  const lines = parsed.text ? parsed.text.replace(/\r\n/g, '\n').split('\n').length : 0;
  const range = args.range || rangeLabel(parseRecord(message.arguments), lines);
  const listingTitle = `List dir: ${path || 'workspace root'}`;
  const displayName = isListingTool ? listingTitle : `View ${name}`;

  const isDirectory = useMemo(() => {
    if (parsed.explicitDirectory !== null) return parsed.explicitDirectory;
    if (args.explicitDirectory !== null) return args.explicitDirectory;
    if (isListingTool) return true;
    if (parsed.entries && !parsed.hasContentField) return true;
    if (parsed.hasContentField) return false;
    if (failed) return false;
    if (!parsed.text) return isListingTool;
    return heuristicIsDir(parsed.text, path);
  }, [parsed, args.explicitDirectory, isListingTool, failed, path]);

  const entries = useMemo(() => {
    if (!isDirectory) return [] as DirectoryEntry[];
    if (parsed.entries && parsed.entries.length > 0) return parsed.entries;
    return entriesFromText(parsed.text);
  }, [isDirectory, parsed]);

  const { content: rawContent, notice } = useMemo(() => splitTruncation(parsed.text), [parsed.text]);
  const normalized = useMemo(() => normalizeContent(rawContent), [rawContent]);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (failed) setOpen(true);
  }, [failed]);

  const error = parsed.error;
  const hasBody = isDirectory ? entries.length > 0 : normalized.trim().length > 0;
  const emptyText = running
    ? 'Loading…'
    : failed
      ? 'No error details'
      : isDirectory
        ? '(empty directory)'
        : 'No content';

  const outputText = isDirectory ? entries.map((entry) => `${entry.name}${entry.isDir ? '/' : ''}`).join('\n') : normalized;
  const clamped = isDirectory ? { text: '', isClamped: false } : clampText(normalized);
  const displayedText = clamped.isClamped && !expanded ? clamped.text : normalized;
  const fileLines = useMemo(() => displayedText.split('\n'), [displayedText]);

  const meta: string[] = [];
  const started = formatStartedTimestamp(message.startedAt ?? message.createdAt);
  if (started) meta.push(`Started ${started}`);
  if (message.durationMs !== undefined && Number.isFinite(message.durationMs) && message.durationMs > 0) {
    meta.push(`Duration ${Math.max(1, Math.round(message.durationMs / 1000))}s`);
  }
  if (hasBody && outputText) meta.push(`Output ${formatBytes(new TextEncoder().encode(outputText).length)}`);

  const { copy, copied } = useClipboard();
  const copyText = isDirectory ? entries.map((entry) => `${entry.name}${entry.isDir ? '/' : ''}`).join('\n') : normalized;
  const language = useMemo(() => (path && !isDirectory ? detectFileLanguage(path) : 'plaintext'), [path, isDirectory]);
  const highlighted = useMemo(() => {
    if (isDirectory || !displayedText.trim() || !path) return null;
    return tokenizeLines(displayedText, language);
  }, [isDirectory, displayedText, language, path]);
  const gutterWidth = `${Math.max(2, String(startLine + Math.max(0, fileLines.length - 1)).length)}ch`;

  return (
    <div
      className={className}
      data-testid="view-tool-call"
      data-a11y-chat-announcement="file-read"
      data-status={running ? 'running' : failed ? 'failed' : 'completed'}
    >
      <button
        type="button"
        data-disclosure-row-button=""
        aria-expanded={open}
        aria-label={isListingTool ? listingTitle : path ? `View ${displayPath}` : 'View file'}
        onClick={() => setOpen((value) => !value)}
        className={TRIGGER_CLASS}
      >
        <span className={`shrink-0 ${failed ? 'text-danger' : isDirectory || !path ? 'text-muted' : 'text-attention'}`}>
          {failed ? <ErrorIcon size={12} /> : isDirectory ? <FolderIcon size={12} /> : path ? <CodeFileIcon size={12} /> : <ToolIcon size={12} />}
        </span>
        <span className="min-w-0 truncate" title={isListingTool ? (path || 'workspace root') : displayPath}>
          {displayName}
        </span>
        {running ? <span className="shrink-0 text-disabled">…</span> : null}
        <ChevronRightIcon size={12} className={`ml-auto shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      {open ? (
        <div className="mb-2 mt-1 w-full overflow-hidden rounded-medium border border-muted bg-default">
          <div className="flex items-center gap-1.5 border-b border-muted px-3 py-1.5 text-body-small text-muted">
            {path ? (
              <button
                type="button"
                onClick={() => openFile(path, message.id)}
                title={displayPath}
                className="flex min-w-0 max-w-full items-center gap-1.5 text-left font-mono text-muted hover:text-default focus-visible:outline-2 focus-visible:outline-focus-default"
              >
                <HeaderIcon isDir={isDirectory} />
                <HeaderLabel filename={displayPath} range={range} />
              </button>
            ) : (
              <span className="flex min-w-0 max-w-full items-center gap-1.5 font-mono text-muted">
                <HeaderIcon isDir={isDirectory} />
                <HeaderLabel filename={isListingTool ? 'workspace root' : name} range={range} />
              </span>
            )}
            {hasBody ? (
              <button
                type="button"
                data-testid="view-copy-button"
                aria-label={copied ? 'Copied' : 'Copy file contents'}
                title={copied ? 'Copied' : 'Copy file contents'}
                onClick={() => void copy(copyText)}
                className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-small px-1 py-0.5 text-caption text-muted hover:text-default focus-visible:outline-2 focus-visible:outline-focus-default"
              >
                {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
              </button>
            ) : null}
          </div>
          {notice ? (
            <p
              data-testid="view-truncation-notice"
              data-selectable="true"
              className="border-t border-muted px-3 py-2 text-body-small text-muted"
            >
              {notice}
            </p>
          ) : null}
          <div className="relative w-full" data-testid="tool-call-output">
            {error ? (
              <pre
                data-testid="tool-call-error"
                data-selectable="true"
                className="h-auto max-h-44 overflow-auto whitespace-pre-wrap break-all px-3 py-2 font-mono text-code-block leading-code-block text-danger"
              >
                {error}
              </pre>
            ) : null}
            {isDirectory && entries.length > 0 ? <DirectoryTree entries={entries} /> : null}
            {!isDirectory && normalized.trim().length > 0 ? (
              <div
                data-selectable="true"
                className="h-auto max-h-80 overflow-auto px-3 py-2"
              >
                <pre className="min-w-0 whitespace-pre-wrap break-all font-mono text-code-block leading-code-block text-default">
                  {fileLines.map((line, index) => (
                    <div key={`line-${index}`} className="flex items-start">
                      <span
                        aria-hidden="true"
                        data-line-number=""
                        style={{ width: `calc(${gutterWidth} + 12px)` }}
                        className="shrink-0 select-none whitespace-nowrap break-normal pr-3 text-right text-muted tabular-nums"
                      >
                        {startLine + index}
                      </span>
                      <span className="min-w-0 flex-1 whitespace-pre-wrap break-all">
                        {line.length === 0 ? '\u00a0' : <CodeLine tokens={highlighted?.[index]} fallback={line} />}
                      </span>
                    </div>
                  ))}
                </pre>
              </div>
            ) : null}
            {!error && !hasBody ? (
              <div className="px-3 py-2 text-body-ui leading-body-ui text-muted">{emptyText}</div>
            ) : null}
            {clamped.isClamped ? (
              <div className={isDirectory ? 'border-t border-muted px-3 py-1.5' : 'px-3 pb-2'}>
                <button
                  type="button"
                  onClick={() => setExpanded((value) => !value)}
                  className="text-body-small text-muted hover:text-default focus-visible:outline-2 focus-visible:outline-focus-default"
                >
                  {expanded ? 'Show less' : 'Show more'}
                </button>
              </div>
            ) : null}
          </div>
          {meta.length > 0 ? (
            <dl
              className="flex flex-wrap gap-x-4 gap-y-1 border-t border-muted px-3 py-2 text-body-small text-muted"
              data-testid="tool-call-meta"
            >
              {meta.map((item) => {
                const split = item.indexOf(' ');
                return (
                  <div key={item} className="flex min-w-0 items-baseline gap-1">
                    <dt className="shrink-0 text-muted">{item.slice(0, split)}</dt>
                    <dd className="min-w-0 break-words text-default tabular-nums">{item.slice(split + 1)}</dd>
                  </div>
                );
              })}
            </dl>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function HeaderIcon({ isDir }: { isDir: boolean }) {
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center">
      {isDir ? <FolderIcon size={12} className="text-muted" /> : <CodeFileIcon size={12} className="text-attention" />}
    </span>
  );
}

function HeaderLabel({ filename, range }: { filename: string; range: string }) {
  return (
    <span className="block min-w-0 truncate">
      <span className="text-inherit">{filename}</span>
      {range ? <span className="text-default">:{range}</span> : null}
    </span>
  );
}

function CodeLine({ tokens, fallback }: { tokens?: Array<{ type: string; value: string }>; fallback: string }) {
  if (!tokens || tokens.length === 0) return <>{fallback}</>;
  return (
    <>
      {tokens.map((token, index) => (
        <span key={index} className={`tok-${token.type}`}>
          {token.value}
        </span>
      ))}
    </>
  );
}

export function CodeFileIcon({ size = 12, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M8 7l-5 5 5 5" />
      <path d="M16 7l5 5-5 5" />
    </svg>
  );
}

function CopyIcon({ size = 12, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

export default ViewTool;
