import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { applyChatEvent, normalizeStoredMessages } from '../frontend/src/features/chats/chatEvents';
import { MessageBubble } from '../frontend/src/features/conversation/MessageBubble';
import type { ConversationMessage } from '../frontend/src/features/conversation/types';

const T0 = '2027-01-02T10:00:00.000Z';
const T1 = '2027-01-02T10:00:01.000Z';
const T2 = '2027-01-02T10:00:02.000Z';
const T3 = '2027-01-02T10:00:03.000Z';
const T4 = '2027-01-02T10:00:04.000Z';
const T5 = '2027-01-02T10:00:05.000Z';
const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function outline(messages: ConversationMessage[]): string[] {
  return messages.map((message) => {
    if (message.role === 'tool') return `tool:${message.toolCallId}`;
    return `${message.role}:${message.content}`;
  });
}

describe('SW7 attachment normalization in chatEvents', () => {
  it('normalizes stored message attachments across legacy field names', () => {
    const messages = normalizeStoredMessages(
      {
        messages: [
          {
            id: 'user-1',
            role: 'user',
            content: 'look at these',
            createdAt: T0,
            attachments: [
              { filename: 'shot.PNG', mime_type: 'image/png', data_url: PNG_DATA_URL, size: 68 },
              { name: 'notes.txt', path: '/tmp/notes.txt', type: 'file', size_bytes: 12 },
            ],
          },
        ],
      },
      's1',
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].attachments).toHaveLength(2);
    expect(messages[0].attachments?.[0]).toMatchObject({
      name: 'shot.PNG',
      filename: 'shot.PNG',
      mimeType: 'image/png',
      dataUrl: PNG_DATA_URL,
      size: 68,
    });
    expect(messages[0].attachments?.[1]).toMatchObject({
      name: 'notes.txt',
      path: '/tmp/notes.txt',
      kind: 'file',
      size: 12,
    });
  });

  it('infers image kind from a data url when kind and mime type are missing', () => {
    const messages = normalizeStoredMessages(
      [{ id: 'u', role: 'user', content: '', attachments: [{ url: PNG_DATA_URL }] }],
      's1',
    );
    const attachment = messages[0].attachments?.[0];
    expect(attachment?.kind).toBe('image');
    expect(attachment?.dataUrl).toBe(PNG_DATA_URL);
    expect(attachment?.mimeType).toBe('image/png');
  });

  it('keeps attachments on live user_message events and merges legacy images arrays', () => {
    const applied = applyChatEvent([], 's1', {
      id: 'e1',
      type: 'user_message',
      timestamp: T0,
      data: {
        messageId: 'user-1',
        content: 'see image',
        attachments: [{ name: 'photo.png', mime_type: 'image/png', data_url: PNG_DATA_URL, size: 10 }],
        images: [PNG_DATA_URL],
      },
    });
    const message = applied.messages?.[0];
    expect(message?.attachments).toHaveLength(2);
    expect(message?.attachments?.[0]).toMatchObject({ name: 'photo.png', mimeType: 'image/png', dataUrl: PNG_DATA_URL, kind: 'image' });
    expect(message?.attachments?.[1]).toMatchObject({ dataUrl: PNG_DATA_URL, kind: 'image' });
  });

  it('preserves existing attachments when a later user_message event carries none', () => {
    const first = applyChatEvent([], 's1', {
      id: 'e1',
      type: 'user_message',
      timestamp: T0,
      data: { messageId: 'user-1', content: 'a', attachments: [{ name: 'x.png', kind: 'image', data_url: PNG_DATA_URL }] },
    });
    const second = applyChatEvent(first.messages ?? [], 's1', {
      id: 'e2',
      type: 'user_message',
      timestamp: T1,
      data: { messageId: 'user-1', content: 'b' },
    });
    expect(second.messages?.[0].content).toBe('b');
    expect(second.messages?.[0].attachments?.[0].name).toBe('x.png');
  });
});

describe('SW7 MessageBubble renders user attachments', () => {
  it('renders image thumbnails and file chips below the text', () => {
    const html = renderToStaticMarkup(
      createElement(MessageBubble, {
        role: 'user',
        content: 'check this',
        messageId: 'user-1',
        createdAt: T0,
        attachments: [
          { name: 'photo.png', mimeType: 'image/png', dataUrl: PNG_DATA_URL, kind: 'image' },
          { name: 'report.pdf', path: '/tmp/report.pdf', kind: 'file' },
        ],
      }),
    );
    expect(html).toContain('data-testid="user-message-attachments"');
    expect(html).toContain('data-testid="user-message-attachment-image"');
    expect(html).toContain(`src="${PNG_DATA_URL}"`);
    expect(html).toContain('data-testid="user-message-attachment-chip"');
    expect(html).toContain('report.pdf');
    expect(html.indexOf('check this')).toBeLessThan(html.indexOf('data-testid="user-message-attachments"'));
  });

  it('renders attachments for optimistic pending user messages too', () => {
    const html = renderToStaticMarkup(
      createElement(MessageBubble, {
        role: 'user',
        content: '',
        status: 'pending',
        attachments: [{ name: 'photo.jpg', url: 'https://example.test/photo.jpg', kind: 'image' }],
      }),
    );
    expect(html).toContain('data-testid="user-message-attachment-image"');
    expect(html).toContain('src="https://example.test/photo.jpg"');
  });

  it('renders no attachment container without attachments', () => {
    const html = renderToStaticMarkup(createElement(MessageBubble, { role: 'user', content: 'hi' }));
    expect(html).not.toContain('user-message-attachments');
  });
});

describe('SW7 text segments around tool rows', () => {
  it('keeps start / tool / middle / tool / end segments in order without merging', () => {
    let messages: ConversationMessage[] = [];
    const id = 'msg_turn';
    const steps: Array<Parameters<typeof applyChatEvent>[2]> = [
      { type: 'message_delta', timestamp: T0, data: { messageId: id, deltaContent: 'Start ' } },
      { type: 'message_delta', timestamp: T0, data: { messageId: id, deltaContent: 'here.' } },
      { type: 'message_completed', timestamp: T0, data: { messageId: id, content: 'Start here.', status: 'complete' } },
      { type: 'tool_call', timestamp: T1, data: { toolCallId: 'call_1', toolName: 'read_file', arguments: { path: 'a.txt' } } },
      { type: 'tool_result', timestamp: T1, data: { toolCallId: 'call_1', toolName: 'read_file', success: true, result: { content: 'ok' } } },
      { type: 'message_delta', timestamp: T2, data: { messageId: 'msg_turn_2', deltaContent: 'Middle text.' } },
      { type: 'message_completed', timestamp: T2, data: { messageId: 'msg_turn_2', content: 'Middle text.', status: 'complete' } },
      { type: 'tool_call', timestamp: T3, data: { toolCallId: 'call_2', toolName: 'bash', arguments: { command: 'ls' } } },
      { type: 'tool_result', timestamp: T3, data: { toolCallId: 'call_2', toolName: 'bash', success: true, result: 'out' } },
      { type: 'message_delta', timestamp: T4, data: { messageId: 'msg_turn_3', deltaContent: 'Final ' } },
      { type: 'message_delta', timestamp: T4, data: { messageId: 'msg_turn_3', deltaContent: 'answer.' } },
      { type: 'message_completed', timestamp: T5, data: { messageId: 'msg_turn_3', content: 'Final answer.', status: 'complete' } },
    ];
    for (const step of steps) {
      const applied = applyChatEvent(messages, 's1', step);
      if (applied.messages) messages = applied.messages;
    }

    expect(outline(messages)).toEqual([
      'assistant:Start here.',
      'tool:call_1',
      'assistant:Middle text.',
      'tool:call_2',
      'assistant:Final answer.',
    ]);
    expect(messages.filter((message) => message.role === 'assistant').map((message) => message.status)).toEqual([
      'complete',
      'complete',
      'complete',
    ]);
  });

  it('keeps a plain single-round reply as one complete assistant message', () => {
    let messages: ConversationMessage[] = [];
    const steps: Array<Parameters<typeof applyChatEvent>[2]> = [
      { type: 'user_message', timestamp: T0, data: { messageId: 'user-1', content: 'hello' } },
      { type: 'message_delta', timestamp: T1, data: { messageId: 'assistant-1', deltaContent: 'Hi ' } },
      { type: 'message_delta', timestamp: T1, data: { messageId: 'assistant-1', deltaContent: 'there!' } },
      { type: 'message_completed', timestamp: T2, data: { messageId: 'assistant-1', content: 'Hi there!', status: 'complete' } },
    ];
    for (const step of steps) {
      const applied = applyChatEvent(messages, 's1', step);
      if (applied.messages) messages = applied.messages;
    }
    expect(outline(messages)).toEqual(['user:hello', 'assistant:Hi there!']);
    expect(messages[1].id).toBe('assistant-1');
    expect(messages[1].status).toBe('complete');
    expect(messages[1].streaming).toBeUndefined();
  });

  it('keeps consecutive turns on the same messageId as one segment while the turn continues', () => {
    let messages: ConversationMessage[] = [];
    for (const step of [
      { type: 'message_delta', timestamp: T0, data: { messageId: 'm1', deltaContent: 'part one ' } },
      { type: 'message_delta', timestamp: T1, data: { messageId: 'm1', deltaContent: 'part two' } },
    ] as Array<Parameters<typeof applyChatEvent>[2]>) {
      const applied = applyChatEvent(messages, 's1', step);
      if (applied.messages) messages = applied.messages;
    }
    expect(messages).toHaveLength(1);
    expect(messages[0].content).toBe('part one part two');
    expect(messages[0].status).toBe('streaming');
  });
});

describe('SW7 normal reply is not treated as session end', () => {
  it('message_completed alone does not stop the run or settle the session', () => {
    let messages: ConversationMessage[] = [];
    const started = applyChatEvent(messages, 's1', {
      type: 'user_message',
      timestamp: T0,
      data: { messageId: 'user-1', content: 'hello' },
    });
    messages = started.messages ?? [];
    expect(started.running).toBe(true);

    const delta = applyChatEvent(messages, 's1', {
      type: 'message_delta',
      timestamp: T1,
      data: { messageId: 'assistant-1', deltaContent: 'Hello!' },
    });
    messages = delta.messages ?? [];
    expect(delta.running).toBe(true);

    const completed = applyChatEvent(messages, 's1', {
      type: 'message_completed',
      timestamp: T2,
      data: { messageId: 'assistant-1', content: 'Hello!', status: 'complete' },
    });
    expect(completed.running).toBeUndefined();
    messages = completed.messages ?? [];
    expect(messages[1].status).toBe('complete');
  });

  it('only idle / turn_end settles streaming text to complete and stops running', () => {
    let messages: ConversationMessage[] = [];
    for (const step of [
      { type: 'user_message', timestamp: T0, data: { messageId: 'user-1', content: 'hello' } },
      { type: 'message_delta', timestamp: T1, data: { messageId: 'assistant-1', deltaContent: 'Hi' } },
    ] as Array<Parameters<typeof applyChatEvent>[2]>) {
      const applied = applyChatEvent(messages, 's1', step);
      if (applied.messages) messages = applied.messages;
    }
    expect(messages[1].status).toBe('streaming');

    const turnEnd = applyChatEvent(messages, 's1', {
      type: 'status',
      source_type: 'assistant.turn_end',
      timestamp: T2,
      data: { phase: 'turn_end', turnState: 'complete' },
    });
    expect(turnEnd.running).toBe(false);
    expect(turnEnd.messages?.[1].status).toBe('complete');
    expect(turnEnd.messages?.[1].streaming).toBe(false);

    const idle = applyChatEvent(turnEnd.messages ?? [], 's1', {
      type: 'status',
      source_type: 'session.idle',
      timestamp: T3,
      data: { phase: 'idle' },
    });
    expect(idle.running).toBe(false);
  });

  it('interrupts streaming text on aborted and on cancelled turn_end', () => {
    let messages: ConversationMessage[] = [];
    const applied = applyChatEvent(messages, 's1', {
      type: 'message_delta',
      timestamp: T0,
      data: { messageId: 'a1', deltaContent: 'partial' },
    });
    messages = applied.messages ?? [];

    const aborted = applyChatEvent(messages, 's1', {
      type: 'status',
      source_type: 'session.abort',
      timestamp: T1,
      data: { phase: 'aborted', turnState: 'cancelled' },
    });
    expect(aborted.running).toBe(false);
    expect(aborted.messages?.[0].status).toBe('interrupted');

    const cancelled = applyChatEvent(messages, 's1', {
      type: 'status',
      timestamp: T1,
      data: { phase: 'turn_end', turnState: 'cancelled' },
    });
    expect(cancelled.messages?.[0].status).toBe('interrupted');
  });

  it('turn_start keeps the run active between tool rounds', () => {
    const applied = applyChatEvent([], 's1', {
      type: 'status',
      source_type: 'assistant.turn_start',
      timestamp: T0,
      data: { phase: 'turn_start' },
    });
    expect(applied.running).toBe(true);
  });

  it('keeps a plain reply after a tool round as its own message and not a new session', () => {
    let messages: ConversationMessage[] = [];
    const steps: Array<Parameters<typeof applyChatEvent>[2]> = [
      { type: 'user_message', timestamp: T0, data: { messageId: 'user-1', content: 'q1' } },
      { type: 'message_delta', timestamp: T1, data: { messageId: 'assistant-1', deltaContent: 'pre' } },
      { type: 'tool_call', timestamp: T2, data: { toolCallId: 'c1', toolName: 'bash', arguments: {} } },
      { type: 'message_delta', timestamp: T3, data: { messageId: 'assistant-2', deltaContent: 'post' } },
      { type: 'message_completed', timestamp: T4, data: { messageId: 'assistant-2', content: 'post', status: 'complete' } },
      { type: 'status', timestamp: T4, data: { phase: 'turn_end', turnState: 'complete' } },
      { type: 'user_message', timestamp: T5, data: { messageId: 'user-2', content: 'q2' } },
      { type: 'message_delta', timestamp: T5, data: { messageId: 'assistant-3', deltaContent: 'new reply' } },
      { type: 'message_completed', timestamp: T5, data: { messageId: 'assistant-3', content: 'new reply', status: 'complete' } },
    ];
    for (const step of steps) {
      const applied = applyChatEvent(messages, 's1', step);
      if (applied.messages) messages = applied.messages;
    }
    expect(outline(messages)).toEqual([
      'user:q1',
      'assistant:pre',
      'tool:c1',
      'assistant:post',
      'user:q2',
      'assistant:new reply',
    ]);
    expect(messages.filter((message) => message.role === 'assistant').map((message) => message.status)).toEqual([
      'complete',
      'complete',
      'complete',
    ]);
  });
});
