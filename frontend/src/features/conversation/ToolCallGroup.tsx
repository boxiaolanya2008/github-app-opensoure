import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DiffStat } from '../diff/DiffStat';
import { ChevronRightIcon } from './icons';
import { capitalizeFirst, truncateCommand } from './format';
import {
  DISCLOSURE_CHEVRON_CLASS,
  DISCLOSURE_PANEL_CLASS,
  DISCLOSURE_PANEL_INNER_CLASS,
  disclosurePanelStyle,
  useDisclosurePanel,
} from './toolDisclosureStore';
import type { ConversationMessage } from './types';

const BASH_TOOL_KEYS = new Set(['bash', 'shell', 'terminal', 'command', 'run_command', 'execute', 'powershell', 'cmd']);
const VIEW_TOOL_KEYS = new Set(['view', 'read', 'read_file', 'open_file', 'cat', 'inspect']);
const EDIT_TOOL_KEYS = new Set(['edit', 'write', 'write_file', 'create_file', 'apply_patch', 'str_replace_editor', 'create']);
const CREATE_TOOL_KEYS = new Set(['create', 'write', 'write_file', 'create_file']);
const SEARCH_TOOL_KEYS = new Set(['grep', 'search', 'search_files', 'find', 'glob']);
const LIST_DIR_TOOL_KEYS = new Set(['ls', 'list_dir', 'list_directory', 'list_files', 'listdir']);

const GROUP_TRIGGER_CLASS =
  'group flex w-full cursor-pointer items-center gap-2 text-left text-body-ui leading-body-ui text-muted hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default';
const GROUP_PANEL_CLASS = 'ml-[6.5px] border-l border-muted pt-2 pl-4';
const GROUP_CHEVRON_CLASS = `flex items-center ${DISCLOSURE_CHEVRON_CLASS} text-muted`;

const disclosureState = new Map<string, boolean>();

export interface ToolCallGroupProps {
  groupId: string;
  messages: ConversationMessage[];
  running?: boolean;
  sessionId?: string;
  className?: string;
  children: ReactNode;
}

function isRunningTool(message: ConversationMessage): boolean {
  return message.status === 'running' || message.status === 'streaming' || message.toolPhase === 'running';
}

function toolKeyOf(message: ConversationMessage): string {
  return (message.toolName ?? '').trim().toLowerCase();
}

function parseArgumentsOf(message: ConversationMessage): Record<string, unknown> | null {
  const raw = message.arguments;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  const text = typeof raw === 'string' ? raw : message.content;
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function readString(record: Record<string, unknown> | null, keys: string[]): string {
  if (!record) return '';
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  }
  return '';
}

function readNumber(record: Record<string, unknown> | null, keys: string[]): number | null {
  if (!record) return null;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  }
  return null;
}

function baseName(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const index = normalized.lastIndexOf('/');
  return index === -1 ? normalized : normalized.slice(index + 1) || normalized;
}

function humanizeToolName(toolName: string): string {
  const spaced = toolName.replace(/[_-]+/g, ' ').trim();
  return spaced.length > 0 ? capitalizeFirst(spaced) : '';
}

function toolTitleOf(message: ConversationMessage): string {
  const key = toolKeyOf(message);
  const args = parseArgumentsOf(message);
  const command = readString(args, ['command', 'cmd', 'script']);
  const description = readString(args, ['description', 'title']);
  const path = readString(args, ['file_path', 'filePath', 'path', 'file', 'filename', 'directory', 'dir', 'target']);

  if (BASH_TOOL_KEYS.has(key)) {
    if (description) return capitalizeFirst(description);
    return command ? `Ran \`${truncateCommand(command)}\`` : 'Ran shell command';
  }
  if (LIST_DIR_TOOL_KEYS.has(key)) {
    const dir = path && path !== '.' ? baseName(path) : 'workspace root';
    return `List dir: ${dir}`;
  }
  if (CREATE_TOOL_KEYS.has(key)) {
    return `Create ${path ? baseName(path) : 'file'}`;
  }
  if (EDIT_TOOL_KEYS.has(key)) {
    return `Edit ${path ? baseName(path) : 'file'}`;
  }
  if (SEARCH_TOOL_KEYS.has(key)) {
    const pattern = readString(args, ['pattern', 'query', 'regex', 'text']);
    return pattern ? `Searched ${truncateCommand(pattern)}` : 'Searched';
  }
  if (VIEW_TOOL_KEYS.has(key)) {
    return `View ${path ? baseName(path) : 'file'}`;
  }
  const name = humanizeToolName(key);
  return name || 'Tool call';
}

export function dedupeGroupMessages(messages: readonly ConversationMessage[]): ConversationMessage[] {
  const seen = new Set<string>();
  const unique: ConversationMessage[] = [];
  for (const message of messages) {
    const key = message.toolCallId || message.id;
    if (key) {
      if (seen.has(key)) continue;
      seen.add(key);
    }
    unique.push(message);
  }
  return unique;
}

export function summarizeToolGroup(messages: ConversationMessage[]): string {
  const unique = dedupeGroupMessages(messages);
  const titles = unique.map(toolTitleOf).filter((title) => title.length > 0);
  if (titles.length === 0) {
    const count = Math.max(unique.length, 0);
    return `Used ${count} ${count === 1 ? 'tool' : 'tools'}`;
  }
  const extra = unique.length - 1;
  if (extra <= 0) return titles[0];
  return `${titles[0]} and ${extra} other tool call${extra === 1 ? '' : 's'}`;
}

interface DiffCounts {
  insertions: number;
  deletions: number;
}

function countUnifiedDiffLines(text: string): DiffCounts {
  let insertions = 0;
  let deletions = 0;
  for (const line of text.split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('+')) insertions += 1;
    else if (line.startsWith('-')) deletions += 1;
  }
  return { insertions, deletions };
}

function looksLikeUnifiedDiff(text: string): boolean {
  return text.includes('@@') || /(^|\n)diff --git /.test(text);
}

export function toolCallDiffStats(message: ConversationMessage): DiffCounts {
  if (message.status === 'failed' || message.status === 'error' || message.success === false) {
    return { insertions: 0, deletions: 0 };
  }
  const result = message.result ?? message.output;
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    const record = result as Record<string, unknown>;
    const insertions = readNumber(record, ['insertions', 'additions', 'linesAdded', 'added']);
    const deletions = readNumber(record, ['deletions', 'linesRemoved', 'removed']);
    if (insertions !== null || deletions !== null) {
      return { insertions: insertions ?? 0, deletions: deletions ?? 0 };
    }
    const diffText = readString(record, ['diff', 'patch']);
    if (diffText && looksLikeUnifiedDiff(diffText)) return countUnifiedDiffLines(diffText);
  }
  if (typeof result === 'string' && looksLikeUnifiedDiff(result)) {
    return countUnifiedDiffLines(result);
  }
  const args = parseArgumentsOf(message);
  if (args) {
    const oldText = readString(args, ['old_string', 'old_str', 'oldText']);
    const newText = readString(args, ['new_string', 'new_str', 'newText']);
    if (oldText || newText) {
      return {
        insertions: newText ? newText.split('\n').length : 0,
        deletions: oldText ? oldText.split('\n').length : 0,
      };
    }
    const key = toolKeyOf(message);
    if (CREATE_TOOL_KEYS.has(key)) {
      const content = readString(args, ['content', 'text']);
      if (content) return { insertions: content.split('\n').length, deletions: 0 };
    }
  }
  return { insertions: 0, deletions: 0 };
}

export function summarizeToolGroupDiff(messages: ConversationMessage[]): DiffCounts {
  let insertions = 0;
  let deletions = 0;
  for (const message of dedupeGroupMessages(messages)) {
    const stats = toolCallDiffStats(message);
    insertions += stats.insertions;
    deletions += stats.deletions;
  }
  return { insertions, deletions };
}

export function isGroupRunning(messages: readonly ConversationMessage[], running: boolean): boolean {
  return running || messages.some(isRunningTool);
}

export function dedupeGroupChildren(children: ReactNode): ReactNode[] {
  const seen = new Set<string>();
  const unique: ReactNode[] = [];
  const visit = (node: ReactNode): void => {
    if (node === null || node === undefined || typeof node === 'boolean') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item as ReactNode);
      return;
    }
    if (typeof node === 'object' && 'key' in node) {
      const key = (node as { key: string | null }).key;
      if (key !== null) {
        if (seen.has(key)) return;
        seen.add(key);
      }
    }
    if (typeof node === 'object' && 'type' in node && (node as { type: unknown }).type === Fragment) {
      const fragmentChildren = (node as { props?: { children?: ReactNode } }).props?.children;
      visit(fragmentChildren ?? null);
      return;
    }
    unique.push(node);
  };
  visit(children);
  return unique;
}

export function ToolCallGroup({
  groupId,
  messages,
  running = false,
  sessionId,
  className,
  children,
}: ToolCallGroupProps) {
  const stateKey = `${sessionId ?? 'session'}:${groupId}`;
  const uniqueMessages = useMemo(() => dedupeGroupMessages(messages), [messages]);
  const groupRunning = isGroupRunning(uniqueMessages, running);
  const [open, setOpen] = useState<boolean>(() => disclosureState.get(stateKey) ?? groupRunning);
  const panel = useDisclosurePanel(open);
  const prevRunning = useRef(groupRunning);

  useEffect(() => {
    const wasRunning = prevRunning.current;
    prevRunning.current = groupRunning;
    if (groupRunning && !wasRunning && disclosureState.get(stateKey) === undefined) {
      setOpen(true);
    }
  }, [groupRunning, stateKey]);

  const toggle = () => {
    const next = !open;
    disclosureState.set(stateKey, next);
    setOpen(next);
  };

  const summary = useMemo(() => summarizeToolGroup(uniqueMessages), [uniqueMessages]);
  const { insertions, deletions } = useMemo(() => summarizeToolGroupDiff(uniqueMessages), [uniqueMessages]);
  const uniqueChildren = useMemo(() => dedupeGroupChildren(children), [children]);

  return (
    <div
      className={className}
      data-testid="tool-call-group"
      data-tool-call-group-id={groupId}
      data-group-open={open ? 'true' : 'false'}
    >
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        data-testid="tool-call-group-header"
        className={GROUP_TRIGGER_CLASS}
      >
        <span
          aria-hidden="true"
          data-testid="tool-call-group-status-icon"
          className={`${GROUP_CHEVRON_CLASS} ${open ? 'rotate-90' : ''}`.trim()}
        >
          <ChevronRightIcon size={14} />
        </span>
        <span className="min-w-0 truncate">{summary}</span>
        <DiffStat insertions={insertions} deletions={deletions} size="ui" />
      </button>
      {panel.mounted ? (
        <div
          aria-hidden={open ? undefined : true}
          data-collapsible-panel-clip-state={open ? 'open' : 'closed'}
          className={DISCLOSURE_PANEL_CLASS}
          style={disclosurePanelStyle(panel.expanded)}
        >
          <div className={DISCLOSURE_PANEL_INNER_CLASS}>
            <div
              className={GROUP_PANEL_CLASS}
              data-testid="tool-call-group-panel"
              data-tool-call-list-panel=""
            >
              <div className="flex flex-col gap-2">{uniqueChildren}</div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default ToolCallGroup;
