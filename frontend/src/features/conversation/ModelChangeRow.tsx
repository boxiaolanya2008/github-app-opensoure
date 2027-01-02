import type { ReactNode } from 'react';
import { CONVERSATION_ICON_SIZE, ModelIcon } from './icons';
import { formatFullTimestamp, formatTimestamp } from './format';

const AUTO_MODEL_ID = 'auto';
const DEFAULT_AUTO_LABEL = 'Auto';

const RATE_LIMIT_SUMMARIES: Record<string, string> = {
  quota_exceeded: 'Monthly AI credits exhausted',
  session_quota_exceeded: 'Session spending cap reached',
  billing_not_configured: 'Billing setup required',
  additional_spend_limit_reached: 'Additional usage limit reached',
};

const USAGE_LIMIT_CODES = new Set(['user_session_rate_limited', 'user_weekly_rate_limited']);
const QUOTA_CODES = new Set(Object.keys(RATE_LIMIT_SUMMARIES));

const MODEL_FAILURE_PATTERN = /Failed to get response from the AI model; retried \d+ times/i;
const NETWORK_FAILURE_PATTERN =
  /ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ENETUNREACH|timed out|error sending request|connection (?:error|closed|refused|reset)|client error \(Connect\)/i;

const REQUEST_ID_PATTERN = /\s*\(Request ID:\s*([^)]+)\)\s*$/;

export interface ModelChangeRowProps {
  text?: string;
  modelName?: string;
  previousModelName?: string;
  createdAt?: string;
  kind?: string;
  modelId?: string;
  previousModelId?: string;
  selectionReason?: string;
  cause?: string;
  observedUnderAuto?: boolean;
  isPending?: boolean;
  isQueued?: boolean;
  isUnconfirmed?: boolean;
  autoModelLabel?: string;
  autoTier?: string;
  previousAutoTier?: string;
  staticAutoTiers?: boolean;
  reasoningEffort?: string;
  previousReasoningEffort?: string;
  contextTier?: string;
  contextSizeLabel?: string;
  providerName?: string;
  sensitiveDetailsHidden?: boolean;
  hiddenModel?: boolean;
  modelNameById?: Record<string, string>;
  errorType?: string;
  errorCode?: string;
  warning?: boolean;
  requestId?: string;
  details?: string;
}

interface ModelNoticeParts {
  text: string;
  providerLabel?: string;
  contextLabel?: string;
  autoTierLabel?: string;
  reasoningEffortLabel?: string;
}

function collapseRepeatedUnit(value: string): string {
  const length = value.length;
  if (length < 4) return value;
  for (let unit = 1; unit <= Math.floor(length / 2); unit += 1) {
    if (length % unit !== 0) continue;
    const chunk = value.slice(0, unit);
    if (chunk.repeat(length / unit) === value) return chunk.trim();
  }
  return value;
}

function collapseRepeatedWords(value: string): string {
  const words = value.split(/\s+/).filter(Boolean);
  if (words.length < 4) return value;
  for (let period = 1; period <= Math.floor(words.length / 2); period += 1) {
    if (words.length % period !== 0) continue;
    let repeated = true;
    for (let index = period; index < words.length; index += 1) {
      if (words[index] !== words[index % period]) {
        repeated = false;
        break;
      }
    }
    if (repeated) return words.slice(0, period).join(' ');
  }
  return value;
}

export function dedupeNoticeText(text: string | null | undefined): string {
  const source = (text ?? '').trim();
  if (!source) return '';
  const lines = source.split(/\r?\n/);
  const uniqueLines: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (uniqueLines.length > 0 && uniqueLines[uniqueLines.length - 1] !== '') uniqueLines.push('');
      continue;
    }
    if (uniqueLines[uniqueLines.length - 1] === trimmed) continue;
    uniqueLines.push(trimmed);
  }
  return uniqueLines
    .map((line) => (line ? collapseRepeatedWords(collapseRepeatedUnit(line)) : line))
    .join('\n')
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isAutoModel(modelId: string | undefined): boolean {
  return modelId === AUTO_MODEL_ID;
}

function formatReasoningEffort(value: string): string {
  if (value === 'xhigh') return 'Extra High';
  return value.length > 0 ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function formatAutoTier(value: string, staticAutoTiers: boolean | undefined): string {
  if (value === 'efficiency') return 'Standard';
  if (value === 'balance') return staticAutoTiers ? 'Standard' : 'High';
  if (value === 'intelligence') return staticAutoTiers ? 'High' : 'Max';
  const words = value.split(/[-_\s]+/).filter(Boolean).join(' ');
  return words.length > 0 ? words.charAt(0).toUpperCase() + words.slice(1) : value;
}

function resolveModelName(
  modelId: string | undefined,
  modelName: string | undefined,
  modelNameById: Record<string, string> | undefined,
  autoModelLabel: string | undefined,
): string {
  if (modelName && modelName.trim().length > 0) return modelName.trim();
  if (isAutoModel(modelId)) return autoModelLabel ?? DEFAULT_AUTO_LABEL;
  if (modelId && modelNameById?.[modelId]) return modelNameById[modelId];
  return modelId && modelId.length > 0 ? modelId : DEFAULT_AUTO_LABEL;
}

// Mirrors the original reason formatter: mentions of the selected model id become its display name.
function replaceModelReference(text: string, modelId: string | undefined, display: string): string {
  if (!modelId || !display || display === modelId) return text;
  const idSource = escapeRegExp(modelId);
  const displaySource = escapeRegExp(display);
  const pattern = new RegExp(
    `(${displaySource})|(^|[^A-Za-z0-9_./:-])(?:(${displaySource})|(${idSource})(?![A-Za-z0-9_/-]|[.:][A-Za-z0-9]))`,
    'g',
  );
  return text.replace(pattern, (match, seen: string | undefined, prefix: string | undefined, seenAfterBoundary: string | undefined) => {
    if (seen !== undefined || seenAfterBoundary !== undefined) return match;
    return `${prefix ?? ''}${display}`;
  });
}

function buildSelectionReason(reason: string, modelId: string | undefined, display: string, sensitiveDetailsHidden: boolean | undefined, hiddenModel: boolean | undefined, autoModelLabel: string | undefined): string {
  if (sensitiveDetailsHidden && (hiddenModel || (modelId ? modelId.endsWith('-local') : false))) {
    return `${autoModelLabel ?? DEFAULT_AUTO_LABEL} selected Hidden Model.`;
  }
  const replaced = replaceModelReference(reason, modelId, display);
  if (replaced !== reason) return replaced;
  if (sensitiveDetailsHidden && hiddenModel) return `${autoModelLabel ?? DEFAULT_AUTO_LABEL} selected Hidden Model.`;
  return reason;
}

function buildPrefix(
  cause: string | undefined,
  observedUnderAuto: boolean | undefined,
  isPending: boolean | undefined,
  isQueued: boolean | undefined,
  isUnconfirmed: boolean | undefined,
  fromLabel: string | undefined,
  autoModelLabel: string | undefined,
): string {
  const from = fromLabel ? `from ${fromLabel} ` : '';
  if (cause === 'rate_limit_auto_switch') return `Limit reached. Model changed ${from}to `;
  if (cause === 'refusal_fallback') return `Content policy refusal. Model changed ${from}to `;
  if (observedUnderAuto) return `${autoModelLabel ?? DEFAULT_AUTO_LABEL} switched ${from}to `;
  if (isUnconfirmed && !isPending && !isQueued) return `Changing model ${from}to `;
  if (isPending || isUnconfirmed) return `${isQueued ? 'Queued: ' : ''}Model will change ${from}to `;
  return `Model changed ${from}to `;
}

function buildAttributeChanges(
  modelId: string | undefined,
  autoTier: string | undefined,
  previousAutoTier: string | undefined,
  reasoningEffort: string | undefined,
  previousReasoningEffort: string | undefined,
  autoModelLabel: string | undefined,
  staticAutoTiers: boolean | undefined,
  pending: boolean,
): string[] {
  const changes: string[] = [];
  const auto = isAutoModel(modelId);
  if (auto) {
    if (autoTier && autoTier !== previousAutoTier) {
      const label = `${autoModelLabel ?? DEFAULT_AUTO_LABEL} effort`;
      const next = formatAutoTier(autoTier, staticAutoTiers);
      changes.push(pending ? `${label} will change to ${next}` : `${label} changed to ${next}`);
    }
    return changes;
  }
  const normalize = (effort: string | undefined) => (effort && effort !== 'none' ? effort : undefined);
  const nextEffort = normalize(reasoningEffort);
  const prevEffort = normalize(previousReasoningEffort);
  if (nextEffort && nextEffort !== prevEffort) {
    const next = formatReasoningEffort(nextEffort);
    if (pending) {
      changes.push(prevEffort ? `Reasoning effort will change from ${formatReasoningEffort(prevEffort)} to ${next}` : `Reasoning effort will be set to ${next}`);
    } else {
      changes.push(prevEffort ? `Reasoning effort changed from ${formatReasoningEffort(prevEffort)} to ${next}` : `Reasoning effort set to ${next}`);
    }
  }
  return changes;
}

function buildModelNotice(props: ModelChangeRowProps): ModelNoticeParts {
  const {
    text,
    modelName,
    previousModelName,
    modelId,
    previousModelId,
    selectionReason,
    cause,
    observedUnderAuto,
    isPending,
    isQueued,
    isUnconfirmed,
    autoModelLabel,
    autoTier,
    previousAutoTier,
    staticAutoTiers,
    reasoningEffort,
    previousReasoningEffort,
    contextTier,
    contextSizeLabel,
    providerName,
    sensitiveDetailsHidden,
    hiddenModel,
    modelNameById,
  } = props;

  const dedupedText = dedupeNoticeText(text);
  if (dedupedText.length > 0) return { text: dedupedText };

  const auto = isAutoModel(modelId);
  const targetDisplay = resolveModelName(modelId, modelName, modelNameById, autoModelLabel);
  const previousDisplay = previousModelName ?? (previousModelId ? resolveModelName(previousModelId, undefined, modelNameById, autoModelLabel) : undefined);
  const sameModel = (previousModelId !== undefined && modelId !== undefined && previousModelId === modelId) || (previousModelId === undefined && previousModelName !== undefined && modelName !== undefined && previousModelName === modelName);

  let fromLabel: string | undefined;
  if (previousDisplay && previousDisplay !== targetDisplay) {
    if (previousModelName) fromLabel = previousModelName;
    else if (previousModelId && !isAutoModel(previousModelId) && previousModelId !== modelId) fromLabel = previousDisplay;
  }

  if (selectionReason) {
    const reason = buildSelectionReason(selectionReason, modelId, targetDisplay, sensitiveDetailsHidden, hiddenModel, autoModelLabel);
    return { text: fromLabel ? `${reason} · From ${fromLabel}` : reason };
  }

  const pending = isPending === true || isUnconfirmed === true;
  if (sameModel) {
    const changes = buildAttributeChanges(
      modelId ?? previousModelId,
      autoTier,
      previousAutoTier,
      reasoningEffort,
      previousReasoningEffort,
      autoModelLabel,
      staticAutoTiers,
      pending,
    );
    if (changes.length > 0) return { text: `${isQueued ? 'Queued: ' : ''}${changes.join('. ')}` };
  }

  const prefix = buildPrefix(cause, observedUnderAuto, isPending, isQueued, isUnconfirmed, fromLabel, autoModelLabel);
  const base = auto ? autoModelLabel ?? DEFAULT_AUTO_LABEL : targetDisplay;
  const label = observedUnderAuto ? `${prefix}${base} to match task complexity.` : `${prefix}${base}`;

  return {
    text: label,
    providerLabel: !auto && providerName ? providerName : undefined,
    contextLabel: !auto && contextTier === 'long_context' ? contextSizeLabel ?? 'Long context' : undefined,
    autoTierLabel: auto && autoTier ? formatAutoTier(autoTier, staticAutoTiers) : undefined,
    reasoningEffortLabel: !auto && reasoningEffort && reasoningEffort !== 'none' ? formatReasoningEffort(reasoningEffort) : undefined,
  };
}

function parseJsonErrorMessage(value: string): string | null {
  const start = value.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let end = -1;
  for (let index = start; index < value.length; index += 1) {
    const char = value[index];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        end = index;
        break;
      }
    }
  }
  if (end === -1) return null;
  try {
    const parsed: unknown = JSON.parse(value.slice(start, end + 1));
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as { error?: unknown; message?: unknown };
    if (record.error && typeof record.error === 'object') {
      const nested = record.error as { message?: unknown };
      if (typeof nested.message === 'string') return nested.message;
    }
    if (typeof record.message === 'string') return record.message;
  } catch {
    return null;
  }
  return null;
}

function errorSummaryFromText(value: string): string {
  const matched = value.match(MODEL_FAILURE_PATTERN);
  if (matched) {
    const lastError = value.match(/Last error:\s*([\s\S]*)$/i)?.[1] ?? '';
    return NETWORK_FAILURE_PATTERN.test(lastError)
      ? 'Failed to connect to GitHub Copilot. Check your network connection and try again.'
      : "GitHub Copilot didn't respond after several attempts. Try again in a moment.";
  }
  const statusMatch = value.match(/^(\d{3})\s+/);
  const body = statusMatch ? value.slice(statusMatch[0].length) : value;
  const jsonMessage = parseJsonErrorMessage(body);
  if (jsonMessage) return jsonMessage;
  return statusMatch ? body : value;
}

function resolveRateLimitSummary(props: ModelChangeRowProps, raw: string): string | undefined {
  const code = props.errorCode;
  if (props.errorType !== 'rate_limit' && !(code && (QUOTA_CODES.has(code) || USAGE_LIMIT_CODES.has(code))) && !/\b(?:no quota|quota.*exhaust)/i.test(raw)) {
    return undefined;
  }
  if (code && RATE_LIMIT_SUMMARIES[code]) return RATE_LIMIT_SUMMARIES[code];
  if (code && USAGE_LIMIT_CODES.has(code)) return 'Usage limits reached';
  return 'Limit reached';
}

function resolveErrorNotice(props: ModelChangeRowProps): { summary: string; detail?: string; requestId?: string } {
  const rawText = dedupeNoticeText(props.text);
  const withoutPrefix = rawText.startsWith('Error: ') ? rawText.slice(7) : rawText;
  const requestMatch = withoutPrefix.match(REQUEST_ID_PATTERN);
  const detail = (requestMatch ? withoutPrefix.slice(0, requestMatch.index).trim() : withoutPrefix) || 'Unknown error';
  const requestId = props.requestId ?? requestMatch?.[1]?.trim();
  const rateLimitSummary = resolveRateLimitSummary(props, detail);
  const summary = rateLimitSummary ?? errorSummaryFromText(detail);
  return { summary, detail, requestId };
}

function ErrorIcon() {
  return (
    <svg width={CONVERSATION_ICON_SIZE.action} height={CONVERSATION_ICON_SIZE.action} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M8 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Zm0 1.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0 1.75a.75.75 0 0 1 .75.75v2.75a.75.75 0 0 1-1.5 0V5.5A.75.75 0 0 1 8 4.75Zm0 5.25a.87.87 0 1 1 0 1.75.87.87 0 0 1 0-1.75Z" />
    </svg>
  );
}

function WarningIcon() {
  return (
    <svg width={CONVERSATION_ICON_SIZE.action} height={CONVERSATION_ICON_SIZE.action} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M8.72 1.9a.83.83 0 0 0-1.44 0L.86 13.4A.83.83 0 0 0 1.58 14.65h12.84a.83.83 0 0 0 .72-1.25L8.72 1.9Zm-.72 3.6a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 5.5Zm0 6.25a.87.87 0 1 1 0 1.75.87.87 0 0 1 0-1.75Z" />
    </svg>
  );
}

function TimelineRow({ children }: { children: ReactNode }) {
  return (
    <div
      className="group/message flex w-full justify-start"
      data-testid="conversation-message-row"
      data-role="system"
      data-entities="row"
    >
      <div className="group/reasoning-activity relative min-w-0 flex-1 flex flex-col gap-2">{children}</div>
    </div>
  );
}

function Timestamp({ createdAt }: { createdAt?: string }) {
  if (!createdAt) return null;
  return (
    <time
      dateTime={createdAt}
      title={formatFullTimestamp(createdAt)}
      className="ml-2 shrink-0 text-caption text-muted tabular-nums"
    >
      {formatTimestamp(createdAt)}
    </time>
  );
}

function ModelChangeNotice({ props }: { props: ModelChangeRowProps }) {
  const notice = buildModelNotice(props);
  return (
    <div
      className="flex items-start gap-2 text-body-ui leading-body-ui text-muted"
      data-testid="model-change-notice"
      data-a11y-chat-announcement="model-change"
    >
      <span className="relative flex h-(--leading-body-ui) w-3.5 shrink-0 items-center justify-center">
        <ModelIcon size={CONVERSATION_ICON_SIZE.action} className="shrink-0" />
      </span>
      <div className="min-w-0" data-selectable="true">
        <span>{notice.text}</span>
        {notice.providerLabel ? <span>{` · ${notice.providerLabel}`}</span> : null}
        {notice.contextLabel ? <span>{` · ${notice.contextLabel}`}</span> : null}
        {notice.autoTierLabel ? <span className="text-disabled">{` · ${notice.autoTierLabel}`}</span> : null}
        {notice.reasoningEffortLabel ? (
          <>
            {' '}
            <span className="ms-1 text-disabled">{notice.reasoningEffortLabel}</span>
          </>
        ) : null}
        <Timestamp createdAt={props.createdAt} />
      </div>
    </div>
  );
}

function SystemNoticeRow({ props }: { props: ModelChangeRowProps }) {
  const noticeText = dedupeNoticeText(props.text);
  const label = noticeText.length > 0 ? noticeText : (props.modelName ?? DEFAULT_AUTO_LABEL);
  return (
    <div
      className="flex items-start gap-2 text-body-ui leading-body-ui text-muted"
      data-testid="system-notice-row"
    >
      <span className="relative flex h-(--leading-body-ui) w-3.5 shrink-0 items-center justify-center">
        <ModelIcon size={CONVERSATION_ICON_SIZE.action} className="shrink-0" />
      </span>
      <div className="min-w-0" data-selectable="true">
        <span>{label}</span>
        <Timestamp createdAt={props.createdAt} />
      </div>
    </div>
  );
}

function SystemErrorRow({ props }: { props: ModelChangeRowProps }) {
  const { summary, requestId } = resolveErrorNotice(props);
  const isWarning = props.warning === true;
  const detailText = dedupeNoticeText(props.details);
  const hasDetails = detailText.length > 0 && detailText !== summary;
  const icon = isWarning ? (
    <WarningIcon />
  ) : (
    <span className="flex items-center justify-center text-muted">
      <ErrorIcon />
    </span>
  );
  const iconClass = 'mt-[3px] flex size-3.5 shrink-0 items-center justify-center';
  return (
    <div
      data-testid="system-error-row"
      data-policy-helper-severity={isWarning ? 'warning' : undefined}
      className="flex w-full items-start gap-2 text-body-ui leading-body-ui text-muted"
    >
      {hasDetails ? (
        <details className="min-w-0 flex-1">
          <summary className={`${iconClass} list-none cursor-pointer`} aria-label={isWarning ? 'Plugin preparation warning details' : 'Expand error details'}>
            {icon}
            <span className="ml-2 break-words" data-selectable="true">
              {isWarning ? `Warning: ${summary}` : summary}
            </span>
          </summary>
          <div className="mt-1 text-caption text-muted break-words" data-selectable="true">
            {props.details}
          </div>
          {requestId ? (
            <span data-coordinator-event-ancillary="" className="mt-0.5 block text-caption text-disabled">
              {`Request ID: ${requestId}`}
            </span>
          ) : null}
        </details>
      ) : (
        <>
          <span className={iconClass} aria-hidden="true">
            {icon}
          </span>
          <div className="min-w-0" role="alert">
            <span className="break-words" data-selectable="true">
              {isWarning ? `Warning: ${summary}` : summary}
            </span>
            {requestId ? (
              <span data-coordinator-event-ancillary="" className="mt-0.5 block text-caption text-disabled">
                {`Request ID: ${requestId}`}
              </span>
            ) : null}
            <Timestamp createdAt={props.createdAt} />
          </div>
        </>
      )}
    </div>
  );
}

export function ModelChangeRow(props: ModelChangeRowProps) {
  const { kind } = props;
  if (kind === 'model_change') {
    return (
      <TimelineRow>
        <ModelChangeNotice props={props} />
      </TimelineRow>
    );
  }
  if (kind === 'error') {
    return (
      <TimelineRow>
        <SystemErrorRow props={props} />
      </TimelineRow>
    );
  }
  return (
    <TimelineRow>
      <SystemNoticeRow props={props} />
    </TimelineRow>
  );
}

export default ModelChangeRow;
