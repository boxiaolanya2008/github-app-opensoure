import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  MessageBubble,
  areMessageBubblePropsEqual,
  type MessageBubbleProps,
} from '../frontend/src/features/conversation/MessageBubble';
import {
  ReasoningActivityRow,
  ThoughtRow,
  areReasoningActivityRowPropsEqual,
  areThoughtRowPropsEqual,
  type ReasoningActivityRowProps,
  type ThoughtRowProps,
} from '../frontend/src/features/conversation/ThoughtRow';
import type { ConversationAttachment } from '../frontend/src/features/conversation/types';

const MEMO_TYPE = Symbol.for('react.memo');
const CREATED_AT = '2027-01-02T10:00:00.000Z';

function bubbleProps(overrides: Partial<MessageBubbleProps> = {}): MessageBubbleProps {
  return {
    role: 'assistant',
    content: 'Streaming answer',
    messageId: 'assistant-1',
    createdAt: CREATED_AT,
    streaming: false,
    status: 'complete',
    ...overrides,
  };
}

function thoughtProps(overrides: Partial<ThoughtRowProps> = {}): ThoughtRowProps {
  return {
    content: 'Inspecting the timeline grouping logic.',
    isActive: false,
    startedAt: CREATED_AT,
    completedAt: '2027-01-02T10:00:03.000Z',
    announcementId: 'session-1::thought-1',
    ...overrides,
  };
}

function reasoningProps(overrides: Partial<ReasoningActivityRowProps> = {}): ReasoningActivityRowProps {
  return {
    content: 'Inspecting the timeline grouping logic.',
    isActive: false,
    collapsed: true,
    onCollapsedChange: () => undefined,
    startedAt: CREATED_AT,
    completedAt: '2027-01-02T10:00:03.000Z',
    announcementId: 'session-1::thought-1',
    ...overrides,
  };
}

describe('SW7 MessageBubble render performance', () => {
  it('wraps MessageBubble in React.memo', () => {
    expect((MessageBubble as unknown as { $$typeof: symbol }).$$typeof).toBe(MEMO_TYPE);
  });

  it('skips re-render when completed message props are unchanged', () => {
    expect(areMessageBubblePropsEqual(bubbleProps(), bubbleProps())).toBe(true);
  });

  it('re-renders while streaming content changes', () => {
    const prev = bubbleProps({ streaming: true, status: 'streaming', content: 'Hello' });
    const next = bubbleProps({ streaming: true, status: 'streaming', content: 'Hello world' });
    expect(areMessageBubblePropsEqual(prev, next)).toBe(false);
  });

  it('re-renders when the status or streaming flag transitions', () => {
    expect(
      areMessageBubblePropsEqual(
        bubbleProps({ streaming: true, status: 'streaming' }),
        bubbleProps({ streaming: false, status: 'complete' }),
      ),
    ).toBe(false);
    expect(areMessageBubblePropsEqual(bubbleProps({ status: 'pending' }), bubbleProps({ status: 'complete' }))).toBe(
      false,
    );
  });

  it('re-renders only when attachment contents change, not when re-created with the same fields', () => {
    const attachment: ConversationAttachment = {
      id: 'att-1',
      name: 'diagram.png',
      kind: 'image',
      mimeType: 'image/png',
      dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      size: 68,
    };
    const recreated: ConversationAttachment = { ...attachment };
    expect(
      areMessageBubblePropsEqual(bubbleProps({ role: 'user', attachments: [attachment] }), bubbleProps({ role: 'user', attachments: [recreated] })),
    ).toBe(true);

    const changed: ConversationAttachment = { ...attachment, size: 69 };
    expect(
      areMessageBubblePropsEqual(bubbleProps({ role: 'user', attachments: [attachment] }), bubbleProps({ role: 'user', attachments: [changed] })),
    ).toBe(false);
  });

  it('re-renders when the edit handler identity changes', () => {
    expect(
      areMessageBubblePropsEqual(
        bubbleProps({ role: 'user', onEditMessage: () => undefined }),
        bubbleProps({ role: 'user', onEditMessage: () => undefined }),
      ),
    ).toBe(false);
  });

  it('keeps streaming and completed markup intact', () => {
    const streaming = renderToStaticMarkup(
      createElement(MessageBubble, { ...bubbleProps({ streaming: true, status: 'streaming' }), content: 'Partial' }),
    );
    expect(streaming).toContain('data-streaming-cursor=""');
    expect(streaming).toContain('Partial');
    expect(streaming).not.toContain('assistant-message-actions');

    const completed = renderToStaticMarkup(createElement(MessageBubble, bubbleProps()));
    expect(completed).toContain('assistant-message-actions');
    expect(completed).not.toContain('data-streaming-cursor=""');
  });
});

describe('SW7 ThoughtRow render performance', () => {
  it('wraps ThoughtRow and ReasoningActivityRow in React.memo', () => {
    expect((ThoughtRow as unknown as { $$typeof: symbol }).$$typeof).toBe(MEMO_TYPE);
    expect((ReasoningActivityRow as unknown as { $$typeof: symbol }).$$typeof).toBe(MEMO_TYPE);
  });

  it('skips re-render when a completed thought received identical props', () => {
    expect(areThoughtRowPropsEqual(thoughtProps(), thoughtProps())).toBe(true);
    const onCollapsedChange = () => undefined;
    expect(
      areReasoningActivityRowPropsEqual(
        reasoningProps({ onCollapsedChange }),
        reasoningProps({ onCollapsedChange }),
      ),
    ).toBe(true);
  });

  it('re-renders while active content grows or completion arrives', () => {
    expect(
      areThoughtRowPropsEqual(
        thoughtProps({ isActive: true, content: 'Step one' }),
        thoughtProps({ isActive: true, content: 'Step one, step two' }),
      ),
    ).toBe(false);
    expect(areThoughtRowPropsEqual(thoughtProps({ isActive: true }), thoughtProps({ isActive: false }))).toBe(false);
    expect(
      areReasoningActivityRowPropsEqual(reasoningProps({ collapsed: true }), reasoningProps({ collapsed: false })),
    ).toBe(false);
  });

  it('treats omitted boolean defaults as equal to explicit false', () => {
    expect(
      areThoughtRowPropsEqual({ content: 'Modal state' }, { content: 'Modal state', isActive: false, treeLine: false }),
    ).toBe(true);
  });

  it('re-renders ReasoningActivityRow when its toggle callback identity changes', () => {
    expect(
      areReasoningActivityRowPropsEqual(
        reasoningProps({ onCollapsedChange: () => undefined }),
        reasoningProps({ onCollapsedChange: () => undefined }),
      ),
    ).toBe(false);
  });

  it('keeps the Thinking and completed labels on the memoized rows', () => {
    const active = renderToStaticMarkup(
      createElement(ThoughtRow, thoughtProps({ isActive: true, completedAt: undefined })),
    );
    expect(active).toContain('Thinking');
    expect(active).toContain('data-streaming="true"');

    const completed = renderToStaticMarkup(createElement(ThoughtRow, thoughtProps()));
    expect(completed).toContain('Thought for 3s');
    expect(completed).not.toContain('data-streaming="true"');
  });
});
