import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConversationTimeline } from '../frontend/src/features/conversation/ConversationTimeline';
import type { ConversationMessage } from '../frontend/src/features/conversation/types';

const T0 = '2026-12-30T10:00:00.000Z';
const T1 = '2026-12-30T10:00:01.000Z';
const T2 = '2026-12-30T10:00:02.000Z';
const T3 = '2026-12-30T10:00:03.000Z';
const T4 = '2026-12-30T10:00:04.000Z';

function renderTimeline(messages: ConversationMessage[], streaming = false): string {
  return renderToStaticMarkup(
    createElement(ConversationTimeline, { messages, streaming, sessionId: 'sess-dedupe' }),
  );
}

function countOf(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

const USER: ConversationMessage = {
  id: 'user-1',
  role: 'user',
  kind: 'text',
  content: 'Run the tests.',
  createdAt: T0,
};

function toolCall(id: string, toolCallId: string, command: string): ConversationMessage {
  return {
    id,
    role: 'tool',
    kind: 'tool_call',
    toolName: 'bash',
    toolCallId,
    content: '{}',
    arguments: { command },
    status: 'complete',
    createdAt: T2,
  };
}

function thought(id: string, content: string, extra: Partial<ConversationMessage> = {}): ConversationMessage {
  return {
    id,
    role: 'assistant',
    kind: 'reasoning',
    content,
    isThought: true,
    isReasoning: true,
    status: 'complete',
    startedAt: T1,
    completedAt: T2,
    durationMs: 1000,
    createdAt: T1,
    ...extra,
  };
}

describe('SW7 timeline dedupe', () => {
  it('renders a message once when the same id and content repeat', () => {
    const assistant: ConversationMessage = {
      id: 'assistant-1',
      role: 'assistant',
      kind: 'text',
      content: 'Tests are green.',
      status: 'complete',
      createdAt: T3,
    };
    const html = renderTimeline([USER, assistant, { ...assistant }, { ...assistant }, assistant]);

    expect(countOf(html, 'Tests are green.')).toBe(1);
    expect(countOf(html, 'data-assistant-message-id="assistant-1"')).toBe(1);
  });

  it('collapses repeated reasoning rows into one Thought row', () => {
    const reasoning = { id: 'reasoning:turn-1::seg:2', content: 'Checking the failing test output.' };
    const streamed = thought(reasoning.id, 'Checking ', { status: 'streaming', durationMs: undefined });
    const completed = thought(reasoning.id, reasoning.content);
    const html = renderTimeline([USER, streamed, completed, { ...completed }]);

    expect(countOf(html, 'data-testid="assistant-reasoning-progress"')).toBe(1);
    expect(html).toContain('Thought for 1s');
  });

  it('renders a tool call once when tool_call rows repeat for the same toolCallId', () => {
    const first = toolCall('tool:call_1', 'call_1', 'npm test');
    const repeated = { ...toolCall('tool-call-copy', 'call_1', 'npm test'), createdAt: T4 };
    const html = renderTimeline([USER, first, repeated]);

    expect(countOf(html, 'data-testid="tool-call-row"')).toBe(1);
    expect(countOf(html, 'aria-label="Bash: npm test"')).toBe(1);
  });

  it('folds tool_result rows into their tool call without rendering them separately', () => {
    const call = { ...toolCall('tool:call_1', 'call_1', 'npm test'), status: 'running' };
    const result: ConversationMessage = {
      id: 'tool-result-copy',
      role: 'tool',
      kind: 'tool_result',
      toolCallId: 'call_1',
      toolName: 'bash',
      content: '',
      result: 'ok',
      success: true,
      createdAt: T3,
    };
    const html = renderTimeline([USER, call, result, { ...result }]);

    expect(countOf(html, 'data-testid="tool-call-row"')).toBe(1);
    expect(html).not.toContain('tool-result-copy');
  });

  it('keeps text -> tool -> text segment order with duplicate segment events', () => {
    const before: ConversationMessage = {
      id: 'assistant-1',
      role: 'assistant',
      kind: 'text',
      content: 'Running the suite now.',
      status: 'complete',
      createdAt: T1,
    };
    const after: ConversationMessage = {
      id: 'assistant-1::seg:2',
      role: 'assistant',
      kind: 'text',
      content: 'All 12 tests passed.',
      status: 'complete',
      createdAt: T3,
    };
    const html = renderTimeline([USER, before, toolCall('tool:call_1', 'call_1', 'npm test'), after, { ...after }]);

    const beforeAt = html.indexOf('Running the suite now.');
    const toolAt = html.indexOf('data-testid="tool-call-list"');
    const afterAt = html.indexOf('All 12 tests passed.');
    expect(beforeAt).toBeGreaterThanOrEqual(0);
    expect(toolAt).toBeGreaterThan(beforeAt);
    expect(afterAt).toBeGreaterThan(toolAt);
    expect(countOf(html, 'All 12 tests passed.')).toBe(1);
  });

  it('keeps distinct segments that reuse one id but carry different content', () => {
    const first: ConversationMessage = {
      id: 'assistant-same',
      role: 'assistant',
      kind: 'text',
      content: 'First part.',
      createdAt: T1,
    };
    const second: ConversationMessage = {
      id: 'assistant-same',
      role: 'assistant',
      kind: 'text',
      content: 'Second part.',
      createdAt: T4,
    };
    const html = renderTimeline([USER, first, toolCall('tool:call_1', 'call_1', 'npm test'), second]);

    expect(countOf(html, 'First part.')).toBe(1);
    expect(countOf(html, 'Second part.')).toBe(1);
  });

  it('keeps a stable recent-activity container across duplicate deliveries', () => {
    const assistant: ConversationMessage = {
      id: 'assistant-1',
      role: 'assistant',
      kind: 'text',
      content: 'Done.',
      createdAt: T3,
    };
    const once = renderTimeline([USER, assistant], true);
    const repeated = renderTimeline([USER, assistant, { ...assistant }], true);

    expect(once).toContain('data-testid="conversation-recent-activity"');
    expect(repeated).toContain('data-testid="conversation-recent-activity"');
    expect(countOf(repeated, 'data-conversation-row-layout')).toBe(countOf(once, 'data-conversation-row-layout'));
    expect(countOf(repeated, 'Done.')).toBe(1);
  });
});

describe('SW7 timeline streaming loading row', () => {
  it('hides the loading row while the last message is assistant text', () => {
    const assistant: ConversationMessage = {
      id: 'assistant-1',
      role: 'assistant',
      kind: 'text',
      content: 'Writing the answer',
      status: 'streaming',
      createdAt: T1,
    };
    const html = renderTimeline([USER, assistant], true);

    expect(html).not.toContain('data-testid="conversation-loading-row"');
  });

  it('hides the loading row while the last message is reasoning', () => {
    const reasoning = thought('reasoning:turn-1', 'Thinking it through', {
      status: 'streaming',
      completedAt: undefined,
      durationMs: undefined,
    });
    const html = renderTimeline([USER, reasoning], true);

    expect(html).not.toContain('data-testid="conversation-loading-row"');
    expect(countOf(html, 'data-testid="assistant-reasoning-progress"')).toBe(1);
  });

  it('shows one loading row while streaming when the last message is a tool call', () => {
    const call = { ...toolCall('tool:call_1', 'call_1', 'npm test'), status: 'running' };
    const html = renderTimeline([USER, call], true);

    expect(countOf(html, 'data-testid="conversation-loading-row"')).toBe(1);
  });

  it('never shows the loading row when not streaming', () => {
    const call = { ...toolCall('tool:call_1', 'call_1', 'npm test'), status: 'running' };
    const html = renderTimeline([USER, call], false);

    expect(html).not.toContain('data-testid="conversation-loading-row"');
  });
});
