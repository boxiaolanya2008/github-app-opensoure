import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ToolCallRow,
  collapseRepeatedRanText,
  dedupeToolCallsByKey,
  stripRanWrapper,
} from '../frontend/src/features/conversation/ToolCallRow';
import {
  ToolCallGroup,
  dedupeGroupChildren,
  dedupeGroupMessages,
  isGroupRunning,
  summarizeToolGroup,
} from '../frontend/src/features/conversation/ToolCallGroup';
import { dedupeLoadingText, ConversationLoadingIndicator } from '../frontend/src/features/conversation/ConversationLoadingIndicator';
import { ConversationLoadingRow } from '../frontend/src/features/conversation/ConversationLoadingRow';
import { ModelChangeRow, dedupeNoticeText } from '../frontend/src/features/conversation/ModelChangeRow';
import type { ConversationMessage } from '../frontend/src/features/conversation/types';

const CONVERSATION_DIR = fileURLToPath(new URL('../frontend/src/features/conversation/', import.meta.url));

function readConversation(name: string): string {
  return readFileSync(`${CONVERSATION_DIR}${name}`, 'utf8').replace(/\r\n/g, '\n');
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

function toolMessage(partial: Partial<ConversationMessage>): ConversationMessage {
  return {
    id: 'tool-1',
    role: 'tool',
    content: '',
    kind: 'tool_call',
    status: 'complete',
    ...partial,
  };
}

describe('ToolCallRow dedupe', () => {
  it('collapses repeated Ran prefixes and wrappers in labels and commands', () => {
    expect(collapseRepeatedRanText('Ran `npm test`')).toBe('Ran `npm test`');
    expect(collapseRepeatedRanText('Ran `npm test` Ran `npm test`')).toBe('Ran `npm test`');
    expect(collapseRepeatedRanText('Ran `npm test` Ran `npm test` Ran `npm test`')).toBe('Ran `npm test`');
    expect(collapseRepeatedRanText('Ran `a` Ran `b`')).toBe('Ran `a` Ran `b`');
    expect(stripRanWrapper('Ran `npm test`')).toBe('npm test');
    expect(stripRanWrapper('Ran `npm test` Ran `npm test`')).toBe('npm test');
    expect(stripRanWrapper('npm test')).toBe('npm test');
  });

  it('dedupes repeated tool calls by toolCallId before rendering', () => {
    const first = toolMessage({ id: 'tool:call-1', toolCallId: 'call-1', toolName: 'bash' });
    const duplicate = toolMessage({ id: 'tool:call-1-dup', toolCallId: 'call-1', toolName: 'bash' });
    const second = toolMessage({ id: 'tool:call-2', toolCallId: 'call-2', toolName: 'bash' });
    expect(dedupeToolCallsByKey([first, duplicate, second])).toEqual([first, second]);
  });

  it('renders a generic row with the duplicated Ran label collapsed exactly once', () => {
    const html = renderToStaticMarkup(
      createElement(ToolCallRow, {
        id: 'call-1',
        toolName: 'custom_tool',
        label: 'Ran `npm test` Ran `npm test`',
        status: 'complete',
      }),
    );
    expect(html).toContain('data-testid="generic-tool-call"');
    expect(countOccurrences(html, 'Ran')).toBe(1);
    expect(html).toContain('npm test');
  });

  it('keeps variant test ids, auto-expand on failure and no duplicate command prefix', () => {
    const source = readConversation('ToolCallRow.tsx');
    expect(source).toContain("bash: 'bash-tool-call'");
    expect(source).toContain("edit: 'edit-tool-call'");
    expect(source).toContain("search: 'search-tool-call'");
    expect(source).toContain("view: 'view-tool-call'");
    expect(source).toContain("generic: 'generic-tool-call'");
    expect(source).toContain('if (failed) setOpen(true);');
    expect(source).toContain('stripRanWrapper(rawCommand)');
    expect(source).not.toMatch(/Ran.*Ran/);
  });
});

describe('ToolCallGroup dedupe', () => {
  it('dedupes messages within a group by toolCallId', () => {
    const a = toolMessage({ id: 'tool:a', toolCallId: 'a', toolName: 'bash' });
    const aDup = toolMessage({ id: 'tool:a2', toolCallId: 'a', toolName: 'bash' });
    const b = toolMessage({ id: 'tool:b', toolCallId: 'b', toolName: 'view' });
    expect(dedupeGroupMessages([a, aDup, b])).toEqual([a, b]);
    expect(summarizeToolGroup([a, aDup, b])).toBe('Ran shell command and 1 other tool call');
  });

  it('keeps running detection stable when duplicates are present', () => {
    const complete = toolMessage({ id: 'tool:a', toolCallId: 'a', status: 'complete' });
    const running = toolMessage({ id: 'tool:b', toolCallId: 'b', status: 'running' });
    expect(isGroupRunning([complete], false)).toBe(false);
    expect(isGroupRunning([complete, running], false)).toBe(true);
    expect(isGroupRunning([complete], true)).toBe(true);
  });

  it('dedupes keyed children before rendering', () => {
    const first = createElement('div', { key: 'a' }, 'first');
    const duplicate = createElement('div', { key: 'a' }, 'second');
    const other = createElement('div', { key: 'b' }, 'other-child');
    const unique = dedupeGroupChildren([first, duplicate, other]);
    expect(unique).toHaveLength(2);
    const html = renderToStaticMarkup(
      createElement(
        ToolCallGroup,
        {
          groupId: 'g1',
          messages: [toolMessage({ id: 'tool:a', toolCallId: 'a' }), toolMessage({ id: 'tool:b', toolCallId: 'b' })],
          running: true,
          children: [first, duplicate, other],
        },
      ),
    );
    expect(html).toContain('data-testid="tool-call-group"');
    expect(countOccurrences(html, 'first')).toBe(1);
    expect(countOccurrences(html, 'second')).toBe(0);
    expect(countOccurrences(html, 'other-child')).toBe(1);
  });

  it('keeps the group contract markers intact', () => {
    const source = readConversation('ToolCallGroup.tsx');
    expect(source).toContain('data-testid="tool-call-group"');
    expect(source).toContain('data-testid="tool-call-group-panel"');
    expect(source).toContain('useDisclosurePanel(open)');
    expect(source).toContain('disclosureState.get(stateKey) ?? groupRunning');
  });
});

describe('ConversationLoadingRow / Indicator dedupe', () => {
  it('dedupes repeated loading segments and words', () => {
    expect(dedupeLoadingText('Thought for 1s · Thought for 1s')).toBe('Thought for 1s');
    expect(dedupeLoadingText('Thinking · Thinking · Thinking')).toBe('Thinking');
    expect(dedupeLoadingText('WorkWork')).toBe('Work');
    expect(dedupeLoadingText('Thought for 1sThought for 1s')).toBe('Thought for 1s');
    expect(dedupeLoadingText('Resuming session · Working')).toBe('Resuming session · Working');
    expect(dedupeLoadingText('')).toBe('');
  });

  it('renders the loading indicator label once for duplicated input', () => {
    const html = renderToStaticMarkup(
      createElement(ConversationLoadingIndicator, {
        label: 'Thought for 1s · Thought for 1s',
        showTimer: false,
        showSpinner: false,
        testId: 'loading-indicator',
      }),
    );
    expect(html).toContain('data-testid="loading-indicator"');
    expect(countOccurrences(html, 'Thought for 1s')).toBe(1);
  });

  it('keeps a single loading row for duplicated progress labels', () => {
    const html = renderToStaticMarkup(
      createElement(ConversationLoadingRow, {
        progressLabel: 'Thinking · Thinking',
        showTimer: false,
        showSpinner: false,
      }),
    );
    expect(html).toContain('data-testid="conversation-loading-row"');
    expect(countOccurrences(html, 'Thinking')).toBe(1);
    expect(countOccurrences(html, 'data-testid="conversation-loading-row"')).toBe(1);
  });

  it('keeps the indicator wiring and default test id', () => {
    const rowSource = readConversation('ConversationLoadingRow.tsx');
    expect(rowSource).toContain("testId = 'conversation-loading-row'");
    expect(rowSource).toContain('<ConversationLoadingIndicator');
    expect(rowSource).toContain('deriveConversationLoadingLabel');
  });
});

describe('ModelChangeRow dedupe', () => {
  it('dedupes identical adjacent lines and repeated units', () => {
    expect(dedupeNoticeText('Same line\nSame line')).toBe('Same line');
    expect(dedupeNoticeText('Same line\nSame line\nOther line')).toBe('Same line\nOther line');
    expect(dedupeNoticeText('Model changed to GPT-5 Model changed to GPT-5')).toBe('Model changed to GPT-5');
    expect(dedupeNoticeText('')).toBe('');
  });

  it('renders an identical error detail only once', () => {
    const text = 'Rate limit reached';
    const html = renderToStaticMarkup(
      createElement(ModelChangeRow, {
        kind: 'error',
        text: `${text}\n${text}`,
        details: text,
      }),
    );
    expect(html).toContain('data-testid="system-error-row"');
    expect(countOccurrences(html, text)).toBe(1);
  });

  it('renders a duplicated model change text once', () => {
    const html = renderToStaticMarkup(
      createElement(ModelChangeRow, {
        kind: 'model_change',
        text: 'Model changed to GPT-5 Model changed to GPT-5',
      }),
    );
    expect(html).toContain('data-testid="model-change-notice"');
    expect(countOccurrences(html, 'Model changed to GPT-5')).toBe(1);
  });

  it('keeps system notice dedupe for notice rows', () => {
    const html = renderToStaticMarkup(
      createElement(ModelChangeRow, {
        kind: 'system',
        text: 'Notice\nNotice',
      }),
    );
    expect(html).toContain('data-testid="system-notice-row"');
    expect(countOccurrences(html, 'Notice')).toBe(1);
  });
});
