import { useState, type MouseEvent, type SVGProps } from 'react';
import type { ConversationMessage } from './types';
import { isConnectionError } from './connectionError';

export interface ConversationErrorRowProps {
  message?: ConversationMessage;
  error?: string;
  onRetry?: () => void;
  onDismiss?: () => void;
  className?: string;
}

type ErrorCategory = 'quota' | 'rate-limit' | 'network' | 'timeout' | 'tool' | 'error';

interface ParsedError {
  category: ErrorCategory;
  summary: string;
  rawDetails: string;
  requestId: string | null;
  resetsIn: string | null;
}

const NO_ERROR_DETAILS = 'No error details are available.';
const RETRY_FAILED_MESSAGE = "Couldn't retry this response. Try again.";

const CODE_SUMMARIES: Record<string, string> = {
  quota_exceeded: 'Monthly AI credits exhausted',
  session_quota_exceeded: 'Session spending cap reached',
  billing_not_configured: 'Billing setup required',
  additional_spend_limit_reached: 'Additional usage limit reached',
};

const QUOTA_CODES = new Set([
  'quota_exceeded',
  'session_quota_exceeded',
  'billing_not_configured',
  'additional_spend_limit_reached',
]);

const USAGE_LIMIT_CODES = new Set([
  'user_session_rate_limited',
  'user_weekly_rate_limited',
  'user_monthly_rate_limited',
]);

const RATE_LIMIT_CODES = new Set([
  'user_premium_rate_limited',
  'user_monthly_rate_limited',
  'user_weekly_rate_limited',
  'user_session_rate_limited',
  'copilot_overage_required',
  'billing_error',
]);

const RETRY_EXHAUSTED_PATTERN = /Failed to get response from the AI model; retried \d+ times/i;
const NETWORK_PATTERN =
  /ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ENETUNREACH|timed out|error sending request|connection (?:error|closed|refused|reset)|client error \(Connect\)/i;
const RESET_IN_PATTERN = /reset in ([^.]+?)(?:\s+or\s|\.|$)/i;
const REQUEST_ID_PATTERN = /\s*\(Request ID:\s*([^)]+)\)\s*$/;

function parseJsonPayload(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function extractJsonMessage(payload: Record<string, unknown>): string | null {
  const nested = payload.error;
  if (nested && typeof nested === 'object') {
    const message = (nested as Record<string, unknown>).message;
    if (typeof message === 'string' && message.trim().length > 0) return message.trim();
  }
  if (typeof payload.message === 'string' && payload.message.trim().length > 0) return payload.message.trim();
  return null;
}

function extractErrorCode(payload: Record<string, unknown> | null): string | null {
  if (!payload) return null;
  if (typeof payload.code === 'string') return payload.code;
  const nested = payload.error;
  if (nested && typeof nested === 'object') {
    const code = (nested as Record<string, unknown>).code;
    if (typeof code === 'string') return code;
  }
  return null;
}

function extractSummary(text: string): string {
  const payload = parseJsonPayload(text);
  const jsonMessage = payload ? extractJsonMessage(payload) : null;
  if (jsonMessage) return jsonMessage;
  if (RETRY_EXHAUSTED_PATTERN.test(text)) {
    const lastError = /Last error:\s*([\s\S]*)$/i.exec(text)?.[1] ?? '';
    if (NETWORK_PATTERN.test(lastError)) {
      return 'Failed to connect to GitHub Copilot. Check your network connection and try again.';
    }
    return /provider/i.test(text)
      ? "Your model provider didn't respond after several attempts. Try again in a moment."
      : "GitHub Copilot didn't respond after several attempts. Try again in a moment.";
  }
  const statusMatch = /^(\d{3})\s+/.exec(text);
  return statusMatch ? text.slice(statusMatch[0].length).trim() : text;
}

function classify(message: ConversationMessage | undefined, rawText: string): ParsedError {
  let text = rawText.trimStart();
  let requestId: string | null = null;
  const idMatch = REQUEST_ID_PATTERN.exec(text);
  if (idMatch?.[1]) {
    requestId = idMatch[1].trim();
    text = text.slice(0, idMatch.index).trim();
  }
  if (text.startsWith('Error: ')) text = text.slice(7);

  const payload = parseJsonPayload(text);
  const code = extractErrorCode(payload);
  const resetMatch = RESET_IN_PATTERN.exec(text);
  const resetsIn = resetMatch?.[1] ? `Resets in ${resetMatch[1].trim()}` : null;
  const rawDetails = text.trim() || rawText.trim();

  const isToolFailure =
    message?.role === 'tool' || (message?.kind === 'tool_result' && message?.success === false);

  if (isToolFailure) {
    const detail = rawDetails || '';
    return {
      category: 'tool',
      summary: detail.length > 0 ? 'Failed' : NO_ERROR_DETAILS,
      rawDetails: detail.length > 0 ? detail : NO_ERROR_DETAILS,
      requestId,
      resetsIn,
    };
  }

  const lower = text.toLowerCase();

  if ((code && QUOTA_CODES.has(code)) || /\bno quota\b|quota.*exhaust/i.test(lower)) {
    const summary = (code && CODE_SUMMARIES[code]) || 'Limit reached';
    return { category: 'quota', summary, rawDetails: rawDetails || NO_ERROR_DETAILS, requestId, resetsIn };
  }

  if (
    code === 'rate_limit' ||
    (code && RATE_LIMIT_CODES.has(code)) ||
    /\b(?:rate.?limit|hit your rate limit)\b/i.test(lower)
  ) {
    const summary =
      (code && CODE_SUMMARIES[code]) ||
      (code && USAGE_LIMIT_CODES.has(code) ? 'Usage limits reached' : 'Limit reached');
    return { category: 'rate-limit', summary, rawDetails: rawDetails || NO_ERROR_DETAILS, requestId, resetsIn };
  }

  if (NETWORK_PATTERN.test(text)) {
    const summary = extractSummary(text);
    return {
      category: 'network',
      summary: RETRY_EXHAUSTED_PATTERN.test(text)
        ? summary
        : 'Failed to connect to GitHub Copilot. Check your network connection and try again.',
      rawDetails: rawDetails || NO_ERROR_DETAILS,
      requestId,
      resetsIn,
    };
  }

  if (RETRY_EXHAUSTED_PATTERN.test(text)) {
    const provider = /provider/i.test(text);
    return {
      category: 'timeout',
      summary: provider
        ? "Your model provider didn't respond after several attempts. Try again in a moment."
        : "GitHub Copilot didn't respond after several attempts. Try again in a moment.",
      rawDetails: rawDetails || NO_ERROR_DETAILS,
      requestId,
      resetsIn,
    };
  }

  const summary = extractSummary(text) || NO_ERROR_DETAILS;
  return {
    category: 'error',
    summary,
    rawDetails: rawDetails || NO_ERROR_DETAILS,
    requestId,
    resetsIn,
  };
}

function iconProps(className: string | undefined) {
  return {
    width: 12,
    height: 12,
    viewBox: '0 0 16 16',
    fill: 'currentColor',
    'aria-hidden': true,
    focusable: 'false',
    className,
  } as SVGProps<SVGSVGElement>;
}

function AlertTriangleIcon({ className }: { className?: string }) {
  return (
    <svg {...iconProps(className)}>
      <path d="M8.87 2.02a1 1 0 0 0-1.74 0L.72 13.5A1 1 0 0 0 1.59 15h12.82a1 1 0 0 0 .87-1.5L8.87 2.02ZM8 5.25a.75.75 0 0 1 .75.75v3a.75.75 0 0 1-1.5 0V6A.75.75 0 0 1 8 5.25Zm0 6.5a.875.875 0 1 1 0-1.75.875.875 0 0 1 0 1.75Z" />
    </svg>
  );
}

function AlertCircleIcon({ className }: { className?: string }) {
  return (
    <svg {...iconProps(className)}>
      <path d="M8 1a7 7 0 1 1 0 14A7 7 0 0 1 8 1Zm0 1.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM8 4.25a.75.75 0 0 1 .75.75v3.25a.75.75 0 0 1-1.5 0V5A.75.75 0 0 1 8 4.25Zm0 6.5a.875.875 0 1 1 0-1.75.875.875 0 0 1 0 1.75Z" />
    </svg>
  );
}

function CopyIcon({ className }: { className?: string }) {
  return (
    <svg {...iconProps(className)}>
      <path d="M0 6.75C0 5.78.78 5 1.75 5h1a.75.75 0 0 1 0 1.5h-1a.25.25 0 0 0-.25.25v7.5c0 .14.11.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1a.75.75 0 0 1 1.5 0v1c0 .97-.78 1.75-1.75 1.75h-7.5C.78 16 0 15.22 0 14.25v-7.5Z" />
      <path d="M5.75 1h6.5C13.22 1 14 1.78 14 2.75v6.5c0 .97-.78 1.75-1.75 1.75h-6.5C4.78 11 4 10.22 4 9.25v-6.5C4 1.78 4.78 1 5.75 1Zm0 1.5a.25.25 0 0 0-.25.25v6.5c0 .14.11.25.25.25h6.5a.25.25 0 0 0 .25-.25v-6.5a.25.25 0 0 0-.25-.25h-6.5Z" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg {...iconProps(className)}>
      <path d="M13.78 4.22a.75.75 0 0 1 0 1.06l-6.5 6.5a.75.75 0 0 1-1.06 0l-2.5-2.5a.75.75 0 1 1 1.06-1.06L6.75 10.19l5.97-5.97a.75.75 0 0 1 1.06 0Z" />
    </svg>
  );
}

function CloseIcon({ className }: { className?: string }) {
  return (
    <svg {...iconProps(className)}>
      <path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 0 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z" />
    </svg>
  );
}

function RetrySpinner() {
  return (
    <svg className="size-3 shrink-0 animate-spin" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2" />
      <path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function rawErrorText(message: ConversationMessage | undefined, error: string | undefined): string {
  const fromMessage = message?.content?.trim();
  if (fromMessage) return fromMessage;
  return error?.trim() ?? '';
}

export function ConversationErrorRow({ message, error, onRetry, onDismiss, className }: ConversationErrorRowProps) {
  const [open, setOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const rawText = rawErrorText(message, error);
  const parsed = classify(message, rawText);
  const isWarning = parsed.category === 'quota' || parsed.category === 'rate-limit';
  const testId = parsed.category === 'quota' ? 'quota-error-row' : 'system-error-row';
  const hasDetails = parsed.rawDetails !== parsed.summary;
  const toggleable = hasDetails && parsed.rawDetails.length > 0;
  const connectionFailure =
    parsed.category === 'network' || parsed.category === 'timeout' || isConnectionError(rawText);
  const showRetry = typeof onRetry === 'function' && connectionFailure;

  const toggle = () => {
    if (toggleable) setOpen((value) => !value);
  };

  const handleRowClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!toggleable) return;
    if (event.target instanceof Element && event.target.closest('a, button')) return;
    toggle();
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(parsed.rawDetails);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const handleRetry = async () => {
    if (!onRetry || retrying) return;
    setRetrying(true);
    setRetryError(null);
    try {
      const result: unknown = onRetry();
      if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
        await (result as PromiseLike<unknown>);
      }
    } catch {
      setRetryError(RETRY_FAILED_MESSAGE);
    } finally {
      setRetrying(false);
    }
  };

  const icon = isWarning ? (
    <AlertTriangleIcon className="shrink-0 text-attention" />
  ) : (
    <AlertCircleIcon className="shrink-0 text-danger" />
  );

  return (
    <div
      data-testid={testId}
      data-conversation-error-row=""
      data-error-category={parsed.category}
      className={`flex w-full flex-col gap-1 ${className ?? ''}`.trim()}
    >
      <div
        role="alert"
        className={`flex w-full items-start gap-2 text-body-ui leading-body-ui text-muted${toggleable ? ' hover:text-default' : ''}`}
        data-row-link={toggleable ? 'true' : undefined}
        onClick={handleRowClick}
      >
        {toggleable ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? 'Collapse error details' : 'Expand error details'}
            data-panel-open={open ? '' : undefined}
            onClick={(event) => {
              event.stopPropagation();
              toggle();
            }}
            className="mt-[3px] flex size-3.5 shrink-0 items-center justify-center rounded-small focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
          >
            {icon}
          </button>
        ) : (
          <span className="mt-[3px] flex size-3.5 shrink-0 items-center justify-center">{icon}</span>
        )}
        <div className="min-w-0 flex-1" data-selectable={toggleable ? undefined : 'true'}>
          <span className="break-words">{parsed.summary}</span>
          {isWarning && parsed.resetsIn && !open ? (
            <span className="ml-2 shrink-0 text-disabled">{parsed.resetsIn}</span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {showRetry ? (
            <button
              type="button"
              data-testid="conversation-error-retry-button"
              onClick={handleRetry}
              disabled={retrying}
              aria-busy={retrying ? true : undefined}
              className="inline-flex items-center gap-1.5 rounded-medium border border-muted bg-default px-2.5 py-1 text-body-ui leading-body-ui text-default hover:bg-control-transparent-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default disabled:cursor-not-allowed disabled:opacity-60"
            >
              {retrying ? <RetrySpinner /> : null}
              <span>Try again</span>
            </button>
          ) : null}
          {onDismiss ? (
            <button
              type="button"
              data-testid="conversation-error-dismiss-button"
              aria-label="Dismiss"
              onClick={onDismiss}
              className="flex size-6 shrink-0 items-center justify-center rounded-small text-muted hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
            >
              <CloseIcon className="shrink-0" />
            </button>
          ) : null}
        </div>
      </div>

      {open && toggleable ? (
        <div className="group/error-panel mb-2 overflow-hidden rounded-medium border border-muted bg-muted">
          <div className="flex items-center justify-between gap-2 pt-2 pr-2 pl-4">
            <span className="text-body-small text-muted">Error details</span>
            <button
              type="button"
              aria-label="Copy error details"
              title="Copy error details"
              onClick={handleCopy}
              className="flex size-5 items-center justify-center rounded-small text-muted hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
            >
              {copied ? <CheckIcon className="shrink-0 text-success" /> : <CopyIcon className="shrink-0" />}
            </button>
          </div>
          <div className="max-h-96 overflow-auto p-4 pt-2" data-selectable="true">
            <pre className="m-0 whitespace-pre-wrap break-all font-mono text-code-block leading-code-block text-default">
              {parsed.rawDetails}
            </pre>
          </div>
        </div>
      ) : null}

      {parsed.requestId ? (
        <span data-coordinator-event-ancillary="" className="block text-caption text-disabled">
          Request ID: {parsed.requestId}
        </span>
      ) : null}

      {retryError ? (
        <span role="alert" className="text-body-small text-danger">
          {retryError}
        </span>
      ) : null}
    </div>
  );
}

export default ConversationErrorRow;
