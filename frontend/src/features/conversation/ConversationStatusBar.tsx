import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { StreamingIndicator, type StreamingIndicatorStatus } from './StreamingIndicator';
import { capitalizeFirst, formatModelName } from './format';
import UsageSummary, {
  USAGE_ACTION_ROW_CLASS,
  formatContextLimit,
  formatTokenCount,
  type ConversationUsage,
} from './UsageSummary';
import { useContextUsage, type ContextUsageLike, type ContextTokenUsage, type ContextUsageWindow } from '@/features/composer/ComposerContextMenu';
import { MODE_LABELS, MODE_MENU_RADIUS, MODE_MENU_TITLE, MODE_ORDER } from '@/features/composer/composerStrings';
import { ModeMenuPanel, persistSessionMode } from '@/features/composer/ComposerModeMenu';
import type { ComposerMode, ComposerModelOption } from '@/features/composer/types';
import {
  describeModelLabel,
  getModelContextWindowOptions,
  resolveModelOption,
  useComposerModels,
  type ComposerModelLabelState,
} from '@/features/composer/useComposerModels';

export type ConversationStatus =
  | 'idle'
  | 'starting'
  | 'creating'
  | 'working'
  | 'running'
  | 'streaming'
  | 'thinking'
  | 'generating'
  | 'retrying'
  | 'stopping'
  | 'error'
  | 'failed'
  | 'stopped'
  | 'cancelled'
  | 'canceled'
  | 'interrupted'
  | 'completed'
  | 'done'
  | (string & {});

export type ConversationEffort = 'low' | 'high' | 'max';

export interface ConversationStatusBarProps {
  status: ConversationStatus;
  model?: string | null;
  selectedModelId?: string;
  sessionId?: string;
  sessionTitle?: string;
  mode?: ComposerMode | (string & {});
  modeLabel?: string;
  running?: boolean;
  elapsedMs?: number;
  models?: ComposerModelOption[];
  reasoningEffort?: ConversationEffort | (string & {}) | null;
  effortOptions?: ConversationEffort[];
  contextWindow?: number | null;
  contextWindowOptions?: number[];
  onSelectModel?: (modelId: string) => void;
  onSelectEffort?: (effort: ConversationEffort | null) => void;
  onSelectContextWindow?: (contextWindow: number | null) => void;
  onModeChange?: (mode: ComposerMode) => void;
  modes?: ComposerMode[];
  persistMode?: boolean;
  onOpenToolPermissions?: () => void;
  onOpenModelSettings?: () => void;
  onStop?: () => void;
  // Accepted for existing callers; the status bar no longer renders a Retry button.
  onRetry?: () => void;
  className?: string;
}

export const DEFAULT_EFFORT_OPTIONS: readonly ConversationEffort[] = ['low', 'high', 'max'];
export const DEFAULT_CONTEXT_WINDOW_OPTIONS: readonly number[] = [128_000, 200_000, 1_000_000];
const EFFORT_VALUES: readonly ConversationEffort[] = DEFAULT_EFFORT_OPTIONS;

export function normalizeConversationEffort(value: string | null | undefined): ConversationEffort | null {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return EFFORT_VALUES.find((effort) => effort === normalized) ?? null;
}

export function resolveEffectiveContextWindow(
  sessionContextWindow: number | null | undefined,
  modelContextWindow: number | null | undefined,
  modelOptionValues: readonly number[],
): number | undefined {
  const valid = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0;
  if (valid(sessionContextWindow)) return sessionContextWindow;
  if (valid(modelContextWindow)) return modelContextWindow;
  return modelOptionValues.find(valid);
}

export function formatEffortLabel(effort: string): string {
  const trimmed = effort.trim();
  if (!trimmed) return '';
  return capitalizeFirst(trimmed);
}

export function filterModelOptions(models: ComposerModelOption[], query: string): ComposerModelOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return models;
  return models.filter((option) => {
    const haystack = [option.label, option.id, option.providerName, option.description]
      .filter((part): part is string => typeof part === 'string' && part.length > 0)
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
}

function resolveEffortChoices(provided?: ConversationEffort[]): ConversationEffort[] {
  const base = provided && provided.length > 0 ? provided : DEFAULT_EFFORT_OPTIONS;
  const choices: ConversationEffort[] = [];
  for (const option of base) {
    const normalized = normalizeConversationEffort(option);
    if (normalized && !choices.includes(normalized)) choices.push(normalized);
  }
  return choices;
}

function resolveContextWindowChoices(current: number | undefined, provided?: number[]): number[] {
  const base = (provided && provided.length > 0 ? provided : DEFAULT_CONTEXT_WINDOW_OPTIONS).filter(
    (value) => typeof value === 'number' && Number.isFinite(value) && value > 0,
  );
  const choices = new Set<number>(base);
  if (typeof current === 'number' && Number.isFinite(current) && current > 0) choices.add(current);
  return [...choices].sort((left, right) => left - right);
}

export function formatContextWindowLabel(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '';
  return formatContextLimit(value) ?? formatTokenCount(value);
}

const BUSY_STATUSES = new Set([
  'starting',
  'creating',
  'working',
  'running',
  'streaming',
  'thinking',
  'generating',
  'retrying',
  'stopping',
]);

const STATUS_LABELS: Record<string, string> = {
  idle: 'Idle',
  starting: 'Starting…',
  creating: 'Creating…',
  working: 'Working…',
  running: 'Working…',
  streaming: 'Working…',
  thinking: 'Thinking…',
  generating: 'Generating…',
  retrying: 'Retrying…',
  stopping: 'Stopping…',
  error: 'Failed',
  failed: 'Failed',
  stopped: 'Stopped',
  cancelled: 'Stopped',
  canceled: 'Stopped',
  interrupted: 'Interrupted',
  completed: 'Done',
  done: 'Done',
};

// Original conversation header shows `Working` plus the live activity; thinking/generating pick the matching indicator.
const INDICATOR_STATUSES: Record<string, StreamingIndicatorStatus> = {
  starting: 'tool',
  creating: 'tool',
  working: 'tool',
  running: 'tool',
  streaming: 'generating',
  generating: 'generating',
  thinking: 'thinking',
  retrying: 'tool',
  stopping: 'tool',
};

const ROOT_CLASS = 'relative flex w-full min-w-0 items-center gap-2 text-body-small leading-body-small text-muted';
export const STATUS_BAR_SURFACE_STYLE: CSSProperties = {
  backgroundColor: 'color-mix(in srgb, var(--background-color-default, #ffffff) 78%, transparent)',
  backdropFilter: 'blur(var(--blur-xl, 24px)) saturate(150%)',
  WebkitBackdropFilter: 'blur(var(--blur-xl, 24px)) saturate(150%)',
  borderRadius: 12,
  padding: '4px 10px',
};
// Model and mode triggers stay borderless and transparent so they blend into the status bar.
const GHOST_BUTTON_CLASS =
  'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-medium px-1.5 py-0.5 text-body-small text-muted transition-colors hover:bg-control-transparent-hover hover:text-default disabled:cursor-default disabled:text-muted disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default';
const TRIGGER_CLASS =
  'inline-flex size-7 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-control-transparent-hover focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-focus-default data-popup-open:bg-control-transparent-hover';
const MENU_CONTAINER_CLASS = 'absolute bottom-full right-0 z-overlay mb-2';
const MENU_ANCHOR_CLASS = 'relative';
const SUBMENU_POSITION_CLASS = 'absolute top-0 right-full z-overlay mr-1';
const MODE_MENU_CONTAINER_CLASS = 'absolute bottom-full right-0 z-overlay mb-2';
const MENU_PANEL_CLASS =
  'flex max-h-[calc(100vh-2rem)] flex-col overflow-y-auto rounded-large surface-floating !p-0 shadow-[var(--shadow-floating-border-medium)]';
const MENU_ROW_CLASS =
  'flex w-full shrink-0 cursor-pointer items-center rounded-medium text-left text-body-ui leading-body-ui text-default transition-colors hover:bg-control-transparent-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-default';
const CONTEXT_POPOVER_CLASS =
  'absolute bottom-full right-0 z-overlay mb-2 max-h-[calc(100vh-2rem)] overflow-y-auto rounded-large surface-floating !gap-0 !p-0 shadow-[var(--shadow-floating-border-medium)]';
const POPOVER_WIDE_CLASS = '!w-[336px] !max-w-[calc(100vw-2rem)]';
const POPOVER_NARROW_CLASS = 'w-48 max-w-none';
const MENU_PANEL_STYLE: CSSProperties = { width: 280, maxWidth: 'calc(100vw - 16px)', borderRadius: 12 };
// Width and radius are owned by ModeMenuPanel; only the viewport cap stays here.
const MODE_PANEL_STYLE: CSSProperties = { maxWidth: 'calc(100vw - 16px)', borderRadius: MODE_MENU_RADIUS };
// 6px outer inset stacks on top of ModeMenuPanel's own horizontal panel padding.
const MODE_PANEL_INSET_STYLE: CSSProperties = { padding: '8px 6px' };
const SUBMENU_PANEL_STYLE: CSSProperties = { width: 280, maxWidth: 'calc(100vw - 16px)', borderRadius: 12 };
// Effort/context submenus only hold short labels, so they hug their content instead of a fixed 280px panel.
const SUBMENU_COMPACT_PANEL_STYLE: CSSProperties = {
  width: 'max-content',
  minWidth: 112,
  maxWidth: 'calc(100vw - 16px)',
  borderRadius: 12,
};
const POPOVER_STYLE: CSSProperties = { borderRadius: 16 };
const PRIMARY_LIST_STYLE: CSSProperties = { padding: '4px', gap: 2 };
const SUBMENU_LIST_STYLE: CSSProperties = { padding: '2px' };
const MENU_ROW_STYLE: CSSProperties = {
  minHeight: 26,
  padding: '4px 8px',
  gap: 6,
  borderRadius: 6,
  fontSize: 12,
  lineHeight: '16px',
};
const MENU_ICON_SIZE = 14;
const SUBMENU_HOVER_CLOSE_DELAY_MS = 150;
const DOT_CLASS = 'size-2 shrink-0 rounded-full';
const SEARCH_INPUT_CLASS =
  'h-7 w-full rounded-medium border border-control-rest bg-default px-2.5 text-body-small text-default placeholder:text-control-placeholder focus:outline-borderColor-accent-emphasis focus:outline-2 focus:-outline-offset-1';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_DOT_TONES: Record<string, string> = {
  error: 'bg-danger-emphasis',
  failed: 'bg-danger-emphasis',
  stopped: 'bg-attention-emphasis',
  cancelled: 'bg-attention-emphasis',
  canceled: 'bg-attention-emphasis',
  interrupted: 'bg-attention-emphasis',
  completed: 'bg-success-emphasis',
  done: 'bg-success-emphasis',
  idle: 'bg-neutral-emphasis',
};

type StatusSubmenu = 'model' | 'effort' | 'context' | null;

function formatStatusLabel(status: ConversationStatus): string {
  const known = STATUS_LABELS[status];
  if (known) return known;
  return status ? capitalizeFirst(status) : 'Idle';
}

export function formatElapsedMs(elapsedMs: number | undefined): string | null {
  if (elapsedMs === undefined || !Number.isFinite(elapsedMs)) return null;
  if (elapsedMs < 0) return '0s';
  const totalSeconds = Math.floor(elapsedMs / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  return `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function normalizeContextUsage(raw: ContextUsageLike | null | undefined): ConversationUsage | null {
  if (!raw) return null;
  const tokens = (raw.tokenUsage ?? undefined) as ContextTokenUsage | undefined;
  const contextWindow =
    typeof raw.contextWindow === 'object' && raw.contextWindow !== null
      ? (raw.contextWindow as ContextUsageWindow & { percentage?: number })
      : undefined;
  const windowLimit = typeof raw.contextWindow === 'number' ? raw.contextWindow : undefined;
  const breakdown = raw.breakdown;
  const pick = (...values: Array<number | undefined>) => values.find(isFiniteNumber);
  return {
    inputTokens: pick(tokens?.totalInputTokens, raw.inputTokens, raw.totalInputTokens),
    outputTokens: pick(tokens?.totalOutputTokens, raw.outputTokens, raw.totalOutputTokens),
    cachedTokens: pick(tokens?.totalCachedTokens, raw.cachedTokens, raw.totalCachedTokens),
    reasoningTokens: pick(tokens?.totalReasoningTokens, raw.reasoningTokens, raw.totalReasoningTokens),
    contextTokens: pick(contextWindow?.currentTokens, raw.used, raw.contextTokens, raw.currentTokens),
    contextLimit: pick(raw.limit, contextWindow?.tokenLimit, windowLimit, raw.contextLimit, raw.tokenLimit),
    inputTokenLimit: pick(raw.inputTokenLimit, contextWindow?.inputTokenLimit, windowLimit),
    percentage: pick(raw.percentage, contextWindow?.percentage),
    systemTokens: pick(breakdown?.system, contextWindow?.systemTokens, raw.systemTokens),
    toolDefinitionsTokens: pick(breakdown?.tools, contextWindow?.toolDefinitionsTokens, raw.toolDefinitionsTokens),
    mcpToolsTokens: pick(contextWindow?.mcpToolsTokens, raw.mcpToolsTokens),
    conversationTokens: pick(breakdown?.messages, contextWindow?.conversationTokens, raw.conversationTokens),
    bufferTokens: pick(breakdown?.buffer, raw.bufferTokens, contextWindow?.bufferTokens),
  };
}

function hasUsageData(usage: ConversationUsage | null): boolean {
  if (!usage) return false;
  return (
    (usage.contextLimit ?? 0) > 0 ||
    (usage.contextTokens ?? 0) > 0 ||
    (usage.inputTokens ?? 0) > 0 ||
    (usage.outputTokens ?? 0) > 0 ||
    (usage.cachedTokens ?? 0) > 0 ||
    (usage.reasoningTokens ?? 0) > 0
  );
}

function computeUsagePercent(usage: ConversationUsage | null): number {
  if (!usage) return 0;
  const clamp = (value: number) => Math.max(0, Math.min(100, value));
  if (isFiniteNumber(usage.percentage)) return clamp(usage.percentage);
  const limit = usage.contextLimit ?? 0;
  if (limit <= 0) return 0;
  return clamp((((usage.contextTokens ?? 0) / limit) * 100));
}

function gaugeColor(percent: number): string {
  if (percent > 90) return 'var(--text-color-danger)';
  if (percent > 75) return 'var(--text-color-attention)';
  if (percent <= 0) return 'var(--text-color-muted)';
  return 'var(--text-color-success)';
}

function isPlaceholderModelText(value: string, sessionId?: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0) return true;
  if (/^no model$/i.test(trimmed)) return true;
  if (sessionId && trimmed === sessionId) return true;
  if (UUID_PATTERN.test(trimmed)) return true;
  return false;
}

function resolveModeLabel(mode: ConversationStatusBarProps['mode'], modeLabel?: string): string {
  const explicit = modeLabel?.trim();
  if (explicit) return explicit;
  if (typeof mode === 'string' && mode.trim().length > 0) {
    const known = MODE_LABELS[mode as ComposerMode];
    if (known) return known;
    return capitalizeFirst(mode.trim());
  }
  return MODE_LABELS.interactive;
}

function resolveActiveComposerMode(
  mode: ConversationStatusBarProps['mode'],
  allowed: readonly ComposerMode[],
): ComposerMode {
  if (typeof mode === 'string') {
    const normalized = mode.trim().toLowerCase();
    const match = allowed.find((option) => option === normalized);
    if (match) return match;
  }
  return allowed[0] ?? 'interactive';
}

function ChevronGlyph() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" width="12" height="12" className="shrink-0" fill="currentColor">
      <path d="M4.2 6.2 8 10l3.8-3.8-1.1-1.1L8 7.8 5.3 5.1 4.2 6.2Z" />
    </svg>
  );
}

function ChevronRightGlyph() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" width="12" height="12" className="ml-1 shrink-0 text-muted" fill="currentColor">
      <path d="M6.2 4.2 10 8l-3.8 3.8-1.1-1.1L7.8 8 5.1 5.3l1.1-1.1Z" />
    </svg>
  );
}

function ModelGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      width={MENU_ICON_SIZE}
      height={MENU_ICON_SIZE}
      className="shrink-0 text-muted"
      fill="currentColor"
    >
      <path d="M8 1.5 9.9 6.1 14.5 8 9.9 9.9 8 14.5 6.1 9.9 1.5 8l4.6-1.9L8 1.5Z" />
    </svg>
  );
}

function ContextRingGlyph({ percent }: { percent: number }) {
  const value = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const radius = 6;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - value / 100);
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" className="shrink-0">
      <circle cx="8" cy="8" r={radius} fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.35" />
      {value > 0 ? (
        <circle
          cx="8"
          cy="8"
          r={radius}
          fill="none"
          stroke={gaugeColor(value)}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform="rotate(-90 8 8)"
        />
      ) : null}
    </svg>
  );
}

export function ConversationStatusBar({
  status,
  model,
  selectedModelId,
  sessionId,
  sessionTitle,
  mode,
  modeLabel,
  running,
  elapsedMs,
  models,
  reasoningEffort,
  effortOptions,
  contextWindow,
  contextWindowOptions,
  onSelectModel,
  onSelectEffort,
  onSelectContextWindow,
  onModeChange,
  modes,
  persistMode,
  onOpenToolPermissions,
  onOpenModelSettings,
  className,
}: ConversationStatusBarProps) {
  const busy = running === true || BUSY_STATUSES.has(status);
  const label = formatStatusLabel(status);
  const elapsedLabel = formatElapsedMs(elapsedMs);
  const modelMenuId = useId();
  const modeMenuId = useId();
  const contextPopoverId = useId();

  const rootRef = useRef<HTMLDivElement>(null);
  const modelButtonRef = useRef<HTMLButtonElement>(null);
  const modeButtonRef = useRef<HTMLButtonElement>(null);
  const ringRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const primaryMenuRef = useRef<HTMLDivElement>(null);
  const modeMenuRef = useRef<HTMLDivElement>(null);
  const submenuCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [submenu, setSubmenu] = useState<StatusSubmenu>(null);
  const [modelQuery, setModelQuery] = useState('');
  const [optimisticModelId, setOptimisticModelId] = useState<string | null>(null);
  const [optimisticEffort, setOptimisticEffort] = useState<ConversationEffort | null | undefined>(undefined);
  const [optimisticContextWindow, setOptimisticContextWindow] = useState<number | null | undefined>(undefined);
  const [optimisticMode, setOptimisticMode] = useState<ComposerMode | null>(null);

  const modeOptions = modes && modes.length > 0 ? modes : MODE_ORDER;
  const activeMode = resolveActiveComposerMode(optimisticMode ?? mode, modeOptions);
  const resolvedModeLabel = optimisticMode ? MODE_LABELS[optimisticMode] : resolveModeLabel(mode, modeLabel);

  useEffect(() => {
    setOptimisticEffort(undefined);
  }, [reasoningEffort]);
  useEffect(() => {
    setOptimisticContextWindow(undefined);
  }, [contextWindow]);
  useEffect(() => {
    setOptimisticMode(null);
  }, [mode]);
  useEffect(() => () => {
    if (submenuCloseTimerRef.current !== null) clearTimeout(submenuCloseTimerRef.current);
  }, []);

  const catalog = useComposerModels({ models, sessionId: sessionId || undefined });
  const catalogState: ComposerModelLabelState = {
    models: catalog.models,
    loading: catalog.loading,
    error: catalog.error,
    defaultModelId: catalog.defaultModelId,
  };
  const legacyModel = formatModelName(model);
  const usableLegacyModel = legacyModel && !isPlaceholderModelText(legacyModel, sessionId) ? legacyModel : null;
  const resolvedSelection =
    resolveModelOption(catalog.models, selectedModelId) ?? resolveModelOption(catalog.models, optimisticModelId);
  const modelLabel = resolvedSelection?.label?.trim() || usableLegacyModel || describeModelLabel(catalogState, selectedModelId);
  const activeModelId =
    resolvedSelection?.id ?? resolveModelOption(catalog.models, catalog.defaultModelId)?.id ?? '';
  const hasModels = catalog.models.length > 0;

  const context = useContextUsage(sessionId ?? null, Boolean(sessionId));
  const normalizedUsage = normalizeContextUsage(context.usage);
  const contextHasData = hasUsageData(normalizedUsage);
  const contextPercent = computeUsagePercent(normalizedUsage);
  const contextPercentLabel = `${Math.round(contextPercent)}%`;
  const contextAriaLabel = `${contextPercentLabel} context used. Show context usage`;

  const activeEffort =
    optimisticEffort !== undefined ? optimisticEffort : normalizeConversationEffort(reasoningEffort);
  const selectedModelOption = resolvedSelection ?? resolveModelOption(catalog.models, activeModelId);
  const modelContextWindowValue = (selectedModelOption as (ComposerModelOption & { contextWindow?: unknown }) | null)
    ?.contextWindow;
  const modelContextWindow = isFiniteNumber(modelContextWindowValue) && modelContextWindowValue > 0
    ? modelContextWindowValue
    : undefined;
  const modelContextChoices = getModelContextWindowOptions(selectedModelOption).map((option) => option.value);
  const usageContextWindow =
    isFiniteNumber(normalizedUsage?.contextLimit) && normalizedUsage.contextLimit > 0
      ? normalizedUsage.contextLimit
      : undefined;
  const explicitContextWindow = isFiniteNumber(contextWindow) && contextWindow > 0 ? contextWindow : undefined;
  const sessionContextWindow =
    contextWindow === undefined ? usageContextWindow : explicitContextWindow;
  const selectedContextWindow =
    optimisticContextWindow !== undefined
      ? optimisticContextWindow
      : contextWindow === undefined
        ? (usageContextWindow ?? null)
        : contextWindow === null
          ? null
          : explicitContextWindow ?? null;
  const effectiveContextWindow = resolveEffectiveContextWindow(
    selectedContextWindow,
    modelContextWindow,
    modelContextChoices,
  );
  const showEffortRow =
    reasoningEffort !== undefined || (effortOptions?.length ?? 0) > 0 || typeof onSelectEffort === 'function';
  const showContextRow =
    contextWindow !== undefined ||
    (contextWindowOptions?.length ?? 0) > 0 ||
    typeof onSelectContextWindow === 'function' ||
    hasModels;
  const effortChoices = resolveEffortChoices(effortOptions);
  const contextWindowChoices = resolveContextWindowChoices(
    selectedContextWindow ?? effectiveContextWindow,
    contextWindowOptions && contextWindowOptions.length > 0 ? contextWindowOptions : modelContextChoices,
  );
  const filteredModels = filterModelOptions(catalog.models, modelQuery);

  const cancelSubmenuClose = () => {
    if (submenuCloseTimerRef.current !== null) {
      clearTimeout(submenuCloseTimerRef.current);
      submenuCloseTimerRef.current = null;
    }
  };

  const scheduleSubmenuClose = () => {
    cancelSubmenuClose();
    submenuCloseTimerRef.current = setTimeout(() => {
      submenuCloseTimerRef.current = null;
      setSubmenu(null);
    }, SUBMENU_HOVER_CLOSE_DELAY_MS);
  };

  const openSubmenuOnHover = (next: Exclude<StatusSubmenu, null>) => {
    cancelSubmenuClose();
    setSubmenu((current) => (current === next ? current : next));
  };

  useEffect(() => {
    if (!modelMenuOpen && !modeMenuOpen && !contextOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setModelMenuOpen(false);
        setModeMenuOpen(false);
        setContextOpen(false);
        setSubmenu(null);
        setModelQuery('');
        cancelSubmenuClose();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        const wasMenuOpen = modelMenuOpen;
        const wasModeMenuOpen = modeMenuOpen;
        const wasContextOpen = contextOpen;
        setModelMenuOpen(false);
        setModeMenuOpen(false);
        setContextOpen(false);
        setSubmenu(null);
        setModelQuery('');
        cancelSubmenuClose();
        if (wasMenuOpen) modelButtonRef.current?.focus();
        else if (wasModeMenuOpen) modeButtonRef.current?.focus();
        else if (wasContextOpen) ringRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [modelMenuOpen, modeMenuOpen, contextOpen]);

  useEffect(() => {
    if (!modelMenuOpen || !submenu) return;
    if (submenu === 'model') {
      searchInputRef.current?.focus();
      return;
    }
    const container = submenuRef.current;
    const target =
      container?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]') ??
      container?.querySelector<HTMLElement>('[role="menuitemradio"]');
    target?.focus();
  }, [modelMenuOpen, submenu]);

  useEffect(() => {
    if (!modeMenuOpen) return;
    const container = modeMenuRef.current;
    const target =
      container?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]') ??
      container?.querySelector<HTMLElement>('[role="menuitemradio"]');
    target?.focus();
  }, [modeMenuOpen]);

  const toggleModelMenu = () => {
    const next = !modelMenuOpen;
    setModelMenuOpen(next);
    setSubmenu(null);
    setModelQuery('');
    cancelSubmenuClose();
    if (next) {
      setModeMenuOpen(false);
      setContextOpen(false);
    }
  };

  const toggleContextPopover = () => {
    const next = !contextOpen;
    setContextOpen(next);
    if (next) {
      setModelMenuOpen(false);
      setModeMenuOpen(false);
      setSubmenu(null);
      setModelQuery('');
      cancelSubmenuClose();
      void context.refresh();
    }
  };

  const closeModelMenu = () => {
    setModelMenuOpen(false);
    setSubmenu(null);
    setModelQuery('');
    cancelSubmenuClose();
  };

  const closeModeMenu = () => {
    setModeMenuOpen(false);
  };

  const toggleModeMenu = () => {
    const next = !modeMenuOpen;
    setModeMenuOpen(next);
    if (next) {
      setModelMenuOpen(false);
      setContextOpen(false);
      setSubmenu(null);
      setModelQuery('');
      cancelSubmenuClose();
    }
  };

  const handleSelectMode = (nextMode: ComposerMode) => {
    closeModeMenu();
    modeButtonRef.current?.focus();
    if (nextMode === activeMode) return;
    const previousMode = activeMode;
    setOptimisticMode(nextMode);
    onModeChange?.(nextMode);
    if (!sessionId || persistMode === false) return;
    void persistSessionMode(sessionId, nextMode).catch(() => {
      setOptimisticMode(previousMode);
      onModeChange?.(previousMode);
    });
  };

  const handleOpenToolPermissions = () => {
    closeModeMenu();
    onOpenToolPermissions?.();
  };

  const handleSelectModel = (modelId: string) => {
    setOptimisticModelId(modelId);
    setModelMenuOpen(false);
    setSubmenu(null);
    setModelQuery('');
    modelButtonRef.current?.focus();
    onSelectModel?.(modelId);
  };

  const handleSelectEffort = (effort: ConversationEffort | null) => {
    setOptimisticEffort(effort);
    closeModelMenu();
    modelButtonRef.current?.focus();
    onSelectEffort?.(effort);
  };

  const handleSelectContextWindow = (value: number | null) => {
    setOptimisticContextWindow(value);
    closeModelMenu();
    modelButtonRef.current?.focus();
    onSelectContextWindow?.(value);
  };

  const handleOpenModelSettings = () => {
    closeModelMenu();
    onOpenModelSettings?.();
  };

  const moveMenuFocus = (
    container: HTMLElement | null,
    event: ReactKeyboardEvent<HTMLElement>,
    direction: 1 | -1,
  ) => {
    const items = Array.from(
      container?.querySelectorAll<HTMLElement>('[role="menuitemradio"], [role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    const nextIndex =
      currentIndex < 0
        ? direction > 0
          ? 0
          : items.length - 1
        : (currentIndex + direction + items.length) % items.length;
    event.preventDefault();
    items[nextIndex]?.focus();
  };

  const handleSubmenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') moveMenuFocus(submenuRef.current, event, 1);
    else if (event.key === 'ArrowUp') moveMenuFocus(submenuRef.current, event, -1);
  };

  const handlePrimaryMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') moveMenuFocus(primaryMenuRef.current, event, 1);
    else if (event.key === 'ArrowUp') moveMenuFocus(primaryMenuRef.current, event, -1);
  };

  const handleModeMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') moveMenuFocus(modeMenuRef.current, event, 1);
    else if (event.key === 'ArrowUp') moveMenuFocus(modeMenuRef.current, event, -1);
  };

  const handleModeButtonKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' && !modeMenuOpen) {
      event.preventDefault();
      toggleModeMenu();
    }
  };

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      const first = submenuRef.current?.querySelector<HTMLElement>('[role="menuitemradio"], [role="menuitem"]');
      if (first) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    if (event.key === 'Enter') {
      const first = filteredModels[0];
      if (first) {
        event.preventDefault();
        handleSelectModel(first.id);
      }
    }
  };

  const indicatorStatus = busy ? INDICATOR_STATUSES[status] ?? 'tool' : 'idle';
  const indicatorLabel = label.replace(/…$/, '');
  const dotTone = STATUS_DOT_TONES[status] ?? (busy ? 'bg-accent-emphasis' : 'bg-neutral-emphasis');
  const emptyMenuMessage = catalog.loading ? 'Loading models…' : 'No models configured';
  const contextWindowLabel = formatContextWindowLabel(effectiveContextWindow) || 'Default';
  const effortLabel = activeEffort ? formatEffortLabel(activeEffort) : 'Default';
  // The backdrop-filter surface creates its own stacking context, so the root itself must outrank the sibling composer (z-raised) while a menu is open.
  const menuOpen = modelMenuOpen || modeMenuOpen || contextOpen;

  return (
    <div
      ref={rootRef}
      role="status"
      aria-live="polite"
      aria-busy={busy || undefined}
      data-testid="conversation-status-bar"
      data-status={status}
      style={STATUS_BAR_SURFACE_STYLE}
      className={`${ROOT_CLASS} ${menuOpen ? 'z-overlay' : ''} ${className ?? ''}`.replace(/\s+/g, ' ').trim()}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span data-testid="conversation-status-dot" aria-hidden="true" className={`${DOT_CLASS} ${dotTone}`} />
        {indicatorStatus !== 'idle' ? (
          <StreamingIndicator status={indicatorStatus} label={indicatorLabel} className="shrink-0" />
        ) : null}
        <span
          data-testid="conversation-status-label"
          title={sessionTitle || undefined}
          className={busy ? 'sr-only' : 'min-w-0 truncate text-muted'}
        >
          {label}
        </span>
      </span>
      <span data-testid="conversation-status-controls" className="ml-auto flex shrink-0 items-center gap-2">
      <span className="relative inline-flex min-w-0">
        <button
          type="button"
          ref={modelButtonRef}
          data-testid="conversation-status-model-button"
          aria-haspopup="menu"
          aria-expanded={modelMenuOpen}
          aria-controls={modelMenuOpen ? modelMenuId : undefined}
          aria-label={`Model: ${modelLabel}`}
          title={modelLabel}
          onClick={toggleModelMenu}
          className={GHOST_BUTTON_CLASS}
        >
          <span data-testid="conversation-status-model" className="min-w-0 truncate">
            {modelLabel}
          </span>
          <ChevronGlyph />
        </button>
        {modelMenuOpen ? (
          <div
            data-testid="conversation-status-menu"
            className={MENU_CONTAINER_CLASS}
            onMouseEnter={cancelSubmenuClose}
            onMouseLeave={scheduleSubmenuClose}
          >
            <div className={MENU_ANCHOR_CLASS}>
              <div
                ref={primaryMenuRef}
                id={modelMenuId}
                role="menu"
                aria-label="Model"
                data-testid="conversation-status-model-menu"
                className={MENU_PANEL_CLASS}
                style={MENU_PANEL_STYLE}
                onKeyDown={handlePrimaryMenuKeyDown}
              >
                <div className="flex flex-col" style={PRIMARY_LIST_STYLE}>
                  <button
                    type="button"
                    role="menuitem"
                    aria-haspopup="menu"
                    aria-expanded={submenu === 'model'}
                    data-testid="conversation-status-menu-model"
                    onMouseEnter={() => openSubmenuOnHover('model')}
                    onClick={() => setSubmenu((current) => (current === 'model' ? null : 'model'))}
                    className={MENU_ROW_CLASS}
                    style={MENU_ROW_STYLE}
                  >
                    <span className="shrink-0">Model</span>
                    <span className="ml-auto min-w-0 truncate pl-2 text-muted">{modelLabel}</span>
                    <ChevronRightGlyph />
                  </button>
                  {showEffortRow ? (
                    <button
                      type="button"
                      role="menuitem"
                      aria-haspopup="menu"
                      aria-expanded={submenu === 'effort'}
                      data-testid="conversation-status-menu-effort"
                      onMouseEnter={() => openSubmenuOnHover('effort')}
                      onClick={() => setSubmenu((current) => (current === 'effort' ? null : 'effort'))}
                      className={MENU_ROW_CLASS}
                      style={MENU_ROW_STYLE}
                    >
                      <span className="shrink-0">Effort</span>
                      <span className="ml-auto min-w-0 truncate pl-2 text-muted">{effortLabel}</span>
                      <ChevronRightGlyph />
                    </button>
                  ) : null}
                  {showContextRow ? (
                    <button
                      type="button"
                      role="menuitem"
                      aria-haspopup="menu"
                      aria-expanded={submenu === 'context'}
                      data-testid="conversation-status-menu-context"
                      onMouseEnter={() => openSubmenuOnHover('context')}
                      onClick={() => setSubmenu((current) => (current === 'context' ? null : 'context'))}
                      className={MENU_ROW_CLASS}
                      style={MENU_ROW_STYLE}
                    >
                      <span className="shrink-0">Context</span>
                      <span className="ml-auto min-w-0 truncate pl-2 text-muted">{contextWindowLabel}</span>
                      <ChevronRightGlyph />
                    </button>
                  ) : null}
                  {catalog.error ? (
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="conversation-status-menu-retry"
                      onClick={() => catalog.reload()}
                      className={MENU_ROW_CLASS}
                      style={MENU_ROW_STYLE}
                    >
                      <span className="min-w-0 flex-1 truncate">Retry</span>
                    </button>
                  ) : null}
                </div>
              </div>
              {submenu === 'model' ? (
                <div
                  ref={submenuRef}
                  role="menu"
                  aria-label="Model"
                  data-testid="conversation-status-model-submenu"
                  onKeyDown={handleSubmenuKeyDown}
                  className={`${MENU_PANEL_CLASS} ${SUBMENU_POSITION_CLASS}`}
                  style={SUBMENU_PANEL_STYLE}
                >
                  <div className="border-b border-muted" style={{ padding: '6px' }}>
                    <input
                      ref={searchInputRef}
                      type="search"
                      role="searchbox"
                      value={modelQuery}
                      onChange={(event) => setModelQuery(event.target.value)}
                      onKeyDown={handleSearchKeyDown}
                      placeholder="Search models"
                      aria-label="Search models"
                      data-testid="conversation-status-model-search"
                      className={SEARCH_INPUT_CLASS}
                    />
                  </div>
                  <div className="mx-1 flex flex-col" style={SUBMENU_LIST_STYLE}>
                    {hasModels ? (
                      filteredModels.length > 0 ? (
                        filteredModels.map((option) => {
                          const checked = option.id === activeModelId;
                          return (
                            <button
                              key={option.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={checked}
                              data-testid="conversation-status-model-option"
                              data-model-id={option.id}
                              title={option.description ?? option.label}
                              onClick={() => handleSelectModel(option.id)}
                              className={MENU_ROW_CLASS}
                              style={MENU_ROW_STYLE}
                            >
                              <span aria-hidden="true" className="w-3.5 shrink-0 text-default">
                                {checked ? '✓' : ''}
                              </span>
                              <ModelGlyph />
                              <span className="min-w-0 flex-1 truncate pl-1">{option.label}</span>
                              {option.providerName ? (
                                <span className="shrink-0 text-muted">{option.providerName}</span>
                              ) : null}
                            </button>
                          );
                        })
                      ) : (
                        <p role="status" className="px-2 py-1 text-body-small text-muted">
                          No models found
                        </p>
                      )
                    ) : (
                      <p role="status" aria-busy={catalog.loading || undefined} className="px-2 py-1 text-body-small text-muted">
                        {emptyMenuMessage}
                      </p>
                    )}
                    {!hasModels && !catalog.loading && onOpenModelSettings ? (
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="conversation-status-open-model-settings"
                        onClick={handleOpenModelSettings}
                        className={MENU_ROW_CLASS}
                        style={MENU_ROW_STYLE}
                      >
                        <span className="min-w-0 flex-1 truncate">Open Settings → Model providers</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {submenu === 'effort' && showEffortRow ? (
                <div
                  ref={submenuRef}
                  role="menu"
                  aria-label="Effort"
                  data-testid="conversation-status-effort-submenu"
                  onKeyDown={handleSubmenuKeyDown}
                  className={`${MENU_PANEL_CLASS} ${SUBMENU_POSITION_CLASS}`}
                  style={SUBMENU_COMPACT_PANEL_STYLE}
                >
                  <div className="mx-1 flex flex-col" style={SUBMENU_LIST_STYLE}>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={activeEffort === null}
                      data-testid="conversation-status-effort-default"
                      onClick={() => handleSelectEffort(null)}
                      className={MENU_ROW_CLASS}
                      style={MENU_ROW_STYLE}
                    >
                      <span aria-hidden="true" className="w-3.5 shrink-0 text-default">
                        {activeEffort === null ? '✓' : ''}
                      </span>
                      <span className="min-w-0 truncate">Default</span>
                    </button>
                    {effortChoices.map((option) => {
                      const checked = activeEffort === option;
                      return (
                        <button
                          key={option}
                          type="button"
                          role="menuitemradio"
                          aria-checked={checked}
                          data-testid="conversation-status-effort-option"
                          data-effort={option}
                          onClick={() => handleSelectEffort(option)}
                          className={MENU_ROW_CLASS}
                          style={MENU_ROW_STYLE}
                        >
                          <span aria-hidden="true" className="w-3.5 shrink-0 text-default">
                            {checked ? '✓' : ''}
                          </span>
                          <span className="min-w-0 truncate">{formatEffortLabel(option)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
              {submenu === 'context' && showContextRow ? (
                <div
                  ref={submenuRef}
                  role="menu"
                  aria-label="Context"
                  data-testid="conversation-status-context-submenu"
                  onKeyDown={handleSubmenuKeyDown}
                  className={`${MENU_PANEL_CLASS} ${SUBMENU_POSITION_CLASS}`}
                  style={SUBMENU_COMPACT_PANEL_STYLE}
                >
                  <div className="mx-1 flex flex-col" style={SUBMENU_LIST_STYLE}>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={selectedContextWindow === null}
                      data-testid="conversation-status-context-default"
                      onClick={() => handleSelectContextWindow(null)}
                      className={MENU_ROW_CLASS}
                      style={MENU_ROW_STYLE}
                    >
                      <span aria-hidden="true" className="w-3.5 shrink-0 text-default">
                        {selectedContextWindow === null ? '✓' : ''}
                      </span>
                      <span className="min-w-0 truncate">Default</span>
                    </button>
                    {contextWindowChoices.map((option) => {
                      const checked = selectedContextWindow === option;
                      return (
                        <button
                          key={option}
                          type="button"
                          role="menuitemradio"
                          aria-checked={checked}
                          data-testid="conversation-status-context-option"
                          data-context-window={option}
                          onClick={() => handleSelectContextWindow(option)}
                          className={MENU_ROW_CLASS}
                          style={MENU_ROW_STYLE}
                        >
                          <span aria-hidden="true" className="w-3.5 shrink-0 text-default">
                            {checked ? '✓' : ''}
                          </span>
                          <span className="min-w-0 truncate">{formatContextWindowLabel(option)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </span>
      <span className="relative inline-flex">
        <button
          type="button"
          ref={modeButtonRef}
          data-testid="conversation-status-mode"
          data-mode={activeMode}
          aria-haspopup="menu"
          aria-expanded={modeMenuOpen}
          aria-controls={modeMenuOpen ? modeMenuId : undefined}
          aria-label={`${MODE_MENU_TITLE}: ${resolvedModeLabel}`}
          title={resolvedModeLabel}
          onClick={toggleModeMenu}
          onKeyDown={handleModeButtonKeyDown}
          className={GHOST_BUTTON_CLASS}
        >
          <span className="min-w-0 truncate">{resolvedModeLabel}</span>
          <ChevronGlyph />
        </button>
        {modeMenuOpen ? (
          <div data-testid="conversation-status-mode-menu-container" className={MODE_MENU_CONTAINER_CLASS}>
            <div
              ref={modeMenuRef}
              id={modeMenuId}
              role="menu"
              aria-label={MODE_MENU_TITLE}
              data-testid="conversation-status-mode-menu"
              className={MENU_PANEL_CLASS}
              style={MODE_PANEL_STYLE}
              onKeyDown={handleModeMenuKeyDown}
            >
              <div style={MODE_PANEL_INSET_STYLE}>
                <ModeMenuPanel
                  mode={activeMode}
                  modes={modeOptions}
                  onModeChange={handleSelectMode}
                  onToolPermissionsClick={handleOpenToolPermissions}
                />
              </div>
            </div>
          </div>
        ) : null}
      </span>
      {sessionId ? (
        <span className="relative inline-flex">
          <button
            type="button"
            ref={ringRef}
            data-testid="status-context-ring"
            aria-label={contextAriaLabel}
            aria-haspopup="dialog"
            aria-expanded={contextOpen}
            aria-controls={contextOpen ? contextPopoverId : undefined}
            title={contextAriaLabel}
            data-popup-open={contextOpen ? '' : undefined}
            onClick={toggleContextPopover}
            className={TRIGGER_CLASS}
          >
            <ContextRingGlyph percent={contextPercent} />
          </button>
          {contextOpen ? (
            <div
              id={contextPopoverId}
              role="dialog"
              aria-label="Context usage"
              tabIndex={-1}
              data-testid="status-context-popover"
              className={`${CONTEXT_POPOVER_CLASS} ${contextHasData ? POPOVER_WIDE_CLASS : POPOVER_NARROW_CLASS}`}
              style={POPOVER_STYLE}
            >
              <div className="mx-1 flex flex-col divide-y divide-subtle">
                {context.error ? (
                  <div role="status" className="flex flex-col gap-1 px-1 py-2">
                    <p data-testid="status-context-error" className="text-body-small text-muted">
                      Context usage unavailable
                    </p>
                    <button
                      type="button"
                      data-testid="status-context-retry"
                      onClick={() => void context.refresh()}
                      className={USAGE_ACTION_ROW_CLASS}
                    >
                      Retry
                    </button>
                  </div>
                ) : normalizedUsage && contextHasData ? (
                  <UsageSummary usage={normalizedUsage} className="!gap-y-0 [&>div]:px-1 [&>div]:py-2" />
                ) : context.loading ? (
                  <p role="status" aria-busy="true" className="px-1 py-2 text-body-small text-muted">
                    Loading context usage…
                  </p>
                ) : (
                  <div role="status" className="flex flex-col gap-1 px-1 py-2">
                    <p data-testid="status-context-error" className="text-body-small text-muted">
                      Context usage unavailable
                    </p>
                    <button
                      type="button"
                      data-testid="status-context-retry"
                      onClick={() => void context.refresh()}
                      className={USAGE_ACTION_ROW_CLASS}
                    >
                      Retry
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </span>
      ) : null}
      {elapsedLabel ? (
        <span
          data-testid="conversation-status-elapsed"
          title={`Elapsed ${elapsedLabel}`}
          className="shrink-0 tabular-nums text-muted"
        >
          {elapsedLabel}
        </span>
      ) : null}
      </span>
    </div>
  );
}

export default ConversationStatusBar;
