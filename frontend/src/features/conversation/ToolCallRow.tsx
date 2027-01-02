import { useEffect, useState } from 'react';
import { renderRegisteredTool } from './toolRegistry';
import { ToolCardShell, type ToolStatusKind } from './ToolCardShell';
import { FileIcon, SearchIcon, TerminalIcon, ToolIcon } from './icons';
import { parseListingEntries } from './ViewTool';
import { DirectoryTree } from './DirectoryTree';
import { capitalizeFirst } from './format';
import { describeToolCall, parseToolArguments, readArgumentString } from './toolTitles';

const BASH_TOOLS = new Set(['bash', 'shell', 'terminal', 'command', 'run_command', 'execute', 'powershell', 'cmd']);
const EDIT_TOOLS = new Set(['edit', 'write', 'write_file', 'create_file', 'apply_patch', 'str_replace_editor', 'create']);
const CREATE_TOOLS = new Set(['create', 'write', 'write_file', 'create_file']);
const SEARCH_TOOLS = new Set(['grep', 'search', 'search_files', 'find', 'glob']);
const VIEW_TOOLS = new Set(['view', 'read', 'read_file', 'open_file', 'cat', 'inspect']);

const OUTPUT_MAX_CHARS = 1200;
const OUTPUT_MAX_LINES = 18;
const BYTE_UNITS = ['KB', 'MB', 'GB', 'TB'];

type ToolVariant = 'bash' | 'edit' | 'search' | 'view' | 'generic';

const VARIANT_TEST_IDS: Record<ToolVariant, string> = {
  bash: 'bash-tool-call',
  edit: 'edit-tool-call',
  search: 'search-tool-call',
  view: 'view-tool-call',
  generic: 'generic-tool-call',
};

export interface KeyedToolCall {
  toolCallId?: string;
  id?: string;
}

const RAN_PREFIX_SPLIT = /(?=\bRan\b)/;
const RAN_WRAPPER_PATTERN = /^Ran\s+`([\s\S]*)`$/;

export function collapseRepeatedRanText(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const segments = trimmed.split(RAN_PREFIX_SPLIT);
  if (segments.length <= 1) return trimmed;
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const segment of segments) {
    const part = segment.trim();
    if (!part || seen.has(part)) continue;
    seen.add(part);
    unique.push(part);
  }
  return unique.join(' ');
}

export function stripRanWrapper(command: string): string {
  const collapsed = collapseRepeatedRanText(command);
  const wrapped = collapsed.match(RAN_WRAPPER_PATTERN);
  if (wrapped) return collapseRepeatedRanText(wrapped[1]);
  return collapsed.replace(/^Ran\s+/i, '');
}

export function dedupeToolCallsByKey<T extends KeyedToolCall>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const item of items) {
    const key = item.toolCallId || item.id;
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    unique.push(item);
  }
  return unique;
}

export interface ToolCallRowProps {
  id?: string;
  toolName?: string;
  content?: string;
  arguments?: unknown;
  result?: unknown;
  success?: boolean;
  status?: string;
  createdAt?: string;
  label?: string;
  defaultOpen?: boolean;
  durationMs?: number;
  startedAt?: string;
  completedAt?: string;
}

function parseArguments(content: string | undefined, args: unknown): Record<string, unknown> | null {
  return parseToolArguments(args, content);
}

function readString(record: Record<string, unknown> | null, keys: string[]): string {
  return readArgumentString(record, keys);
}

function clampText(value: string): { text: string; isClamped: boolean } {
  if (!value) return { text: '', isClamped: false };
  let text = value;
  let isClamped = false;
  const lines = text.split('\n');
  if (lines.length > OUTPUT_MAX_LINES) {
    text = lines.slice(0, OUTPUT_MAX_LINES).join('\n');
    isClamped = true;
  }
  if (text.length > OUTPUT_MAX_CHARS) {
    text = text.slice(0, OUTPUT_MAX_CHARS);
    isClamped = true;
  }
  return { text, isClamped };
}

function formatToolDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  return restMinutes ? `${hours}h ${restMinutes}m` : `${hours}h`;
}

function parseMillis(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function resolveDurationMs(
  durationMs: number | undefined,
  startedAt: string | undefined,
  completedAt: string | undefined,
): number | null {
  if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0) return durationMs;
  const start = parseMillis(startedAt);
  const end = parseMillis(completedAt);
  if (start !== null && end !== null && end >= start) return end - start;
  return null;
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  let size = bytes / 1024;
  let unit = 0;
  while (unit < BYTE_UNITS.length - 1 && Number(size.toFixed(1)) >= 1024) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(1)} ${BYTE_UNITS[unit]}`;
}

function byteLength(value: string): number {
  return typeof TextEncoder === 'undefined' ? value.length : new TextEncoder().encode(value).length;
}

interface ResultParts {
  output: string;
  error: string;
}

function extractResult(result: unknown, depth = 0): ResultParts {
  if (result === null || result === undefined) return { output: '', error: '' };
  if (typeof result === 'string') return { output: result, error: '' };
  if (typeof result === 'number' || typeof result === 'boolean') return { output: String(result), error: '' };
  if (typeof result === 'object' && !Array.isArray(result) && depth < 2) {
    const record = result as Record<string, unknown>;
    const error = typeof record.error === 'string' ? record.error : '';
    for (const key of ['output', 'content', 'text']) {
      if (typeof record[key] === 'string' && (record[key] as string).length > 0) {
        return { output: record[key] as string, error };
      }
    }
    if (record.result !== undefined) {
      const nested = extractResult(record.result, depth + 1);
      return { output: nested.output, error: error || nested.error };
    }
    if (error) return { output: '', error };
  }
  return { output: '', error: '' };
}

function variantOf(toolKey: string, labelOverride: string | undefined): ToolVariant {
  if (labelOverride) return 'generic';
  if (BASH_TOOLS.has(toolKey)) return 'bash';
  if (EDIT_TOOLS.has(toolKey)) return 'edit';
  if (SEARCH_TOOLS.has(toolKey)) return 'search';
  if (VIEW_TOOLS.has(toolKey)) return 'view';
  return 'generic';
}

function statusLabelOf(status: string | undefined, success: boolean | undefined, running: boolean): string {
  if (running) return 'Running';
  if (status === 'failed' || status === 'error' || success === false) return 'Failed';
  if (status === 'cancelled' || status === 'interrupted') return 'Cancelled';
  return 'Completed';
}

function statusKindOf(status: string | undefined, success: boolean | undefined, running: boolean): ToolStatusKind {
  if (running) return 'running';
  if (status === 'failed' || status === 'error' || success === false) return 'error';
  if (status === 'cancelled' || status === 'interrupted') return 'cancelled';
  return 'success';
}

export function ToolCallRow({
  id,
  toolName,
  content,
  arguments: rawArguments,
  result,
  success,
  status,
  createdAt,
  label: labelOverride,
  defaultOpen = false,
  durationMs,
  startedAt,
  completedAt,
}: ToolCallRowProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [showRaw, setShowRaw] = useState(false);
  const running = status === 'running' || status === 'streaming';
  const failed = status === 'failed' || status === 'error' || success === false;
  const statusKind = statusKindOf(status, success, running);

  useEffect(() => {
    if (failed) setOpen(true);
  }, [failed]);

  const specialized = renderRegisteredTool({
    id: id ?? toolName ?? 'tool-call',
    role: 'tool',
    kind: 'tool_call',
    content: content ?? '',
    toolName,
    toolCallId: id,
    arguments: rawArguments,
    result,
    success,
    status,
    createdAt,
    durationMs,
    startedAt,
    completedAt,
  });
  if (specialized) return <>{specialized}</>;

  const args = parseArguments(content, rawArguments);
  const toolKey = (toolName ?? '').trim().toLowerCase();
  const rawCommand = readString(args, ['command', 'cmd', 'script']);
  const command = rawCommand
    ? stripRanWrapper(rawCommand)
    : /^Ran\b/.test((content ?? '').trim())
      ? stripRanWrapper(content ?? '')
      : '';
  const description = readString(args, ['description', 'title']);
  const path = readString(args, ['path', 'file_path', 'filePath', 'file', 'filename']);
  const pattern = readString(args, ['pattern', 'query', 'regex', 'text']);
  const variant = variantOf(toolKey, labelOverride);
  const isCreate = CREATE_TOOLS.has(toolKey);
  const toolInfo = describeToolCall(toolName, args);

  const announce = (() => {
    if (variant === 'bash') return 'cli-command';
    if (variant === 'edit') return isCreate ? 'file-create' : 'file-edit';
    if (variant === 'search') return failed ? 'tool-call' : 'code-search';
    if (variant === 'view') return 'file-read';
    return 'tool-call';
  })();

  const icon =
    variant === 'bash' ? (
      <TerminalIcon size={12} className="shrink-0" />
    ) : variant === 'view' || variant === 'edit' ? (
      <FileIcon size={12} className="shrink-0" />
    ) : variant === 'search' ? (
      <SearchIcon size={12} className="shrink-0" />
    ) : (
      <ToolIcon size={12} className="shrink-0" />
    );

  const label = (() => {
    if (labelOverride) {
      return <span className="min-w-0 truncate">{collapseRepeatedRanText(labelOverride)}</span>;
    }
    if (variant === 'bash') {
      const normalizedDescription = collapseRepeatedRanText(description);
      const title = normalizedDescription ? capitalizeFirst(normalizedDescription) : toolKey === 'powershell' ? 'PowerShell' : 'Bash';
      const preview = !open ? collapseRepeatedRanText(toolInfo.summary) : '';
      return (
        <span className="flex h-[1lh] min-w-0 items-baseline gap-2">
          <span className="min-w-0 truncate">{title}</span>
          {preview ? (
            <span className="min-w-0 max-w-[250px] truncate font-mono text-code-inline text-disabled">{preview}</span>
          ) : null}
        </span>
      );
    }
    if (variant === 'edit') {
      if (!path) {
        return <span className="min-w-0 truncate">{isCreate ? 'Create unknown file' : 'Edit unknown file'}</span>;
      }
      return (
        <span className="min-w-0 truncate" title={path}>
          {toolInfo.label}
        </span>
      );
    }
    if (variant === 'search') {
      return (
        <span className="flex min-w-0 items-center gap-1">
          <span className="min-w-0 max-w-[250px] truncate" title={pattern || undefined}>
            {toolInfo.label}
          </span>
          {toolInfo.summary ? (
            <span className="min-w-0 max-w-[250px] truncate text-body-ui leading-body-ui text-disabled" title={toolInfo.summary}>
              {toolInfo.summary}
            </span>
          ) : null}
        </span>
      );
    }
    if (variant === 'view') {
      const target = path || 'unknown file';
      return (
        <span className="min-w-0 truncate" title={target}>
          {path ? toolInfo.label : `View ${target}`}
        </span>
      );
    }
    const name = toolInfo.label;
    const summary = toolInfo.summary;
    return (
      <span className="flex min-w-0 flex-1 items-center gap-1">
        <span className="min-w-0 shrink-0 truncate">{name}</span>
        {summary ? (
          <span className="min-w-0 max-w-[250px] truncate text-body-ui leading-body-ui text-disabled" title={summary}>
            {summary}
          </span>
        ) : null}
      </span>
    );
  })();

  const { output, error } = extractResult(result);
  const errorText = error || (failed && !output ? 'No error details' : '');
  const listingEntries = variant === 'generic' && !failed ? parseListingEntries(toolName, result, content, failed) : null;
  const hasListing = listingEntries !== null && listingEntries.length > 0;
  const statusLabel = statusLabelOf(status, success, running);
  const displayName = toolName?.trim() || 'Tool call';

  const clampedOutput = clampText(output);
  const clampedError = clampText(errorText);
  const outputClamped = clampedOutput.isClamped || clampedError.isClamped;
  const displayOutput = showRaw ? output : clampedOutput.text;
  const displayError = showRaw ? errorText : clampedError.text;
  const clampClass = outputClamped && !showRaw ? 'max-h-44 overflow-auto' : '';

  const rawDuration = running ? null : resolveDurationMs(durationMs, startedAt, completedAt);
  const durationLabel = rawDuration !== null ? formatToolDuration(rawDuration) : undefined;
  const metaItems: { label: string; value: string }[] = [];
  if (rawDuration !== null) metaItems.push({ label: 'Duration', value: formatToolDuration(rawDuration) });
  if (output.length > 0) metaItems.push({ label: 'Output', value: formatByteSize(byteLength(output)) });

  const hasCommand = variant === 'bash';
  const hasResultContent = Boolean(displayError || displayOutput || hasListing);
  const hasBodyContent = hasCommand || hasResultContent;

  return (
    <ToolCardShell
      title={label}
      titleAttr={command || path || pattern || undefined}
      icon={icon}
      statusLabel={statusLabel}
      statusKind={statusKind}
      durationLabel={durationLabel}
      createdAt={createdAt}
      defaultExpanded={defaultOpen}
      expanded={open}
      onExpandedChange={setOpen}
      errorPreview={errorText || undefined}
      cardTestId={VARIANT_TEST_IDS[variant]}
      announcement={announce}
      announcementId={id}
      listItemKey={id}
      toolName={toolName}
      toolStatus={running ? 'running' : failed ? 'failed' : status ?? 'complete'}
    >
      {hasBodyContent ? (
        <>
          {hasCommand ? (
            <div className="px-3 py-2" data-selectable="true">
              <pre className="whitespace-pre-wrap break-all font-mono text-code-block leading-code-block text-default">
                <span className="select-none text-muted">$ </span>
                {command || '(no command provided)'}
              </pre>
            </div>
          ) : null}
          {hasResultContent ? (
            <div
              className={`px-3 py-2 ${hasCommand ? 'border-t border-muted' : ''}`.trim()}
              data-testid="tool-call-result"
            >
              {outputClamped ? (
                <div className="mb-1 flex justify-end">
                  <button
                    type="button"
                    data-testid="tool-call-raw-output"
                    aria-label={`Raw ${displayName} output`}
                    aria-pressed={showRaw}
                    onClick={() => setShowRaw((value) => !value)}
                    className="shrink-0 cursor-pointer rounded-small text-caption text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus-default"
                  >
                    {showRaw ? 'Show less' : 'Raw output'}
                  </button>
                </div>
              ) : null}
              {hasListing && listingEntries ? <DirectoryTree entries={listingEntries} /> : null}
              {displayError ? (
                <pre
                  data-testid="tool-call-error"
                  className={`select-text whitespace-pre-wrap break-all font-mono text-code-block leading-code-block text-danger ${clampClass}`.trim()}
                  data-selectable="true"
                >
                  {displayError}
                </pre>
              ) : null}
              {!hasListing && displayOutput ? (
                <pre
                  className={`select-text whitespace-pre-wrap break-all font-mono text-code-block leading-code-block ${
                    failed ? 'text-danger' : 'text-muted'
                  } ${clampClass}`.trim()}
                  data-selectable="true"
                >
                  {displayOutput}
                </pre>
              ) : null}
            </div>
          ) : null}
          {metaItems.length > 0 ? (
            <dl
              data-testid="tool-call-meta"
              data-agent-transcript-ancillary=""
              className="flex flex-wrap gap-x-4 gap-y-1 border-t border-muted px-3 py-2 text-body-small text-muted"
            >
              {metaItems.map((item) => (
                <div key={item.label} className="flex min-w-0 items-baseline gap-1">
                  <dt className="shrink-0 text-muted">{item.label}</dt>
                  <dd className="min-w-0 break-words text-default">{item.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </>
      ) : null}
    </ToolCardShell>
  );
}

export default ToolCallRow;
