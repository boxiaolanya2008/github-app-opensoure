import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConversationStatusBar } from '../frontend/src/features/conversation/ConversationStatusBar';
import { ConversationTimeline } from '../frontend/src/features/conversation/ConversationTimeline';
import { ConversationErrorRow } from '../frontend/src/features/conversation/ConversationErrorRow';
import { isConnectionError } from '../frontend/src/features/conversation/connectionError';

const STATUS_BAR_PATH = fileURLToPath(
  new URL('../frontend/src/features/conversation/ConversationStatusBar.tsx', import.meta.url),
);
const ERROR_ROW_PATH = fileURLToPath(
  new URL('../frontend/src/features/conversation/ConversationErrorRow.tsx', import.meta.url),
);
const TIMELINE_PATH = fileURLToPath(
  new URL('../frontend/src/features/conversation/ConversationTimeline.tsx', import.meta.url),
);

function readSource(path: string): string {
  return readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
}

function renderStatusBar(extra: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(
    createElement(ConversationStatusBar, {
      status: 'idle',
      sessionId: 'session-1',
      mode: 'interactive',
      ...extra,
    }),
  );
}

describe('R18-08 status bar Retry removed, T1 Stop removed', () => {
  const source = readSource(STATUS_BAR_PATH);

  it('no longer renders the conversation-status-retry button', () => {
    expect(source).not.toContain('conversation-status-retry');
    expect(source).not.toContain('RETRYABLE_STATUSES');
    expect(source).not.toContain('showRetry');
  });

  it('keeps onRetry optional for existing callers without rendering text', () => {
    expect(source).toContain('onRetry?: () => void');
  });

  it('shows only the Failed dot and label for failed status even when onRetry is passed', () => {
    for (const status of ['error', 'failed', 'stopped', 'cancelled', 'canceled', 'interrupted']) {
      const html = renderStatusBar({ status, onRetry: () => undefined });
      expect(html).toContain('data-testid="conversation-status-bar"');
      expect(html).toContain('data-testid="conversation-status-dot"');
      expect(html).not.toContain('conversation-status-retry');
      expect(html).not.toContain('>Retry<');
    }
  });

  it('no longer renders a Stop button even while busy', () => {
    const html = renderStatusBar({ status: 'working', running: true, onStop: () => undefined });
    expect(html).not.toContain('conversation-status-stop');
    expect(html).not.toContain('>Stop<');
    expect(source).not.toContain('StopGlyph');
    expect(source).not.toContain('showStop');
    expect(source).not.toContain('handleStop');
    expect(source).not.toContain('conversation-status-stop');
  });

  it('keeps the Retry inside failed message rows', () => {
    const timeline = readSource(TIMELINE_PATH);
    expect(timeline).toMatch(/function RetryButton\b/);
    const errorRow = readSource(ERROR_ROW_PATH);
    expect(errorRow).toContain('conversation-error-retry-button');
  });
});

describe('T1 isConnectionError', () => {
  it('detects connection failures', () => {
    for (const text of [
      'Error: connect ECONNREFUSED 127.0.0.1:7801',
      'request timed out',
      'WebSocket connection lost',
      'WebSocket transport closed',
      'transport unavailable',
      'Failed to connect to GitHub Copilot.',
      'socket hang up',
      'client error (Connect)',
      'error sending request for url',
    ]) {
      expect(isConnectionError(text), text).toBe(true);
    }
  });

  it('ignores non-connection errors and empty input', () => {
    for (const text of [
      null,
      undefined,
      '',
      '   ',
      'Monthly AI credits exhausted',
      'Rate limit reached',
      'The tool call failed',
      'Model returned an invalid response',
    ]) {
      expect(isConnectionError(text), String(text)).toBe(false);
    }
  });
});

describe('T1 Retry only on connection errors', () => {
  const timelineHtml = (error: string | null) =>
    renderToStaticMarkup(
      createElement(ConversationTimeline, {
        messages: [],
        error,
        onRetry: () => undefined,
      }),
    );

  const errorRowHtml = (error: string) =>
    renderToStaticMarkup(
      createElement(ConversationErrorRow, {
        error,
        onRetry: () => undefined,
      }),
    );

  it('renders the timeline Retry button only for connection errors', () => {
    expect(timelineHtml('ECONNREFUSED connecting to backend')).toContain('conversation-retry-button');
    expect(timelineHtml('request timed out')).toContain('conversation-retry-button');
    expect(timelineHtml('Monthly AI credits exhausted')).not.toContain('conversation-retry-button');
    expect(timelineHtml('The tool call failed')).not.toContain('conversation-retry-button');
  });

  it('renders the timeline Retry button only when onRetry is provided', () => {
    const html = renderToStaticMarkup(
      createElement(ConversationTimeline, {
        messages: [],
        error: 'ECONNREFUSED connecting to backend',
      }),
    );
    expect(html).not.toContain('conversation-retry-button');
  });

  it('renders the error row Try again button only for connection failures', () => {
    expect(errorRowHtml('Error: connect ECONNREFUSED')).toContain('conversation-error-retry-button');
    expect(errorRowHtml('WebSocket connection lost')).toContain('conversation-error-retry-button');
    expect(errorRowHtml('{"code":"quota_exceeded","message":"No quota"}')).not.toContain(
      'conversation-error-retry-button',
    );
    expect(errorRowHtml('Rate limit reached')).not.toContain('conversation-error-retry-button');
    expect(errorRowHtml('Tool execution failed')).not.toContain('conversation-error-retry-button');
  });
});
