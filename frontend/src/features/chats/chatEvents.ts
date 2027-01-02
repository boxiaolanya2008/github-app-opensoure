import type {
  ConversationAttachment,
  ConversationMessage,
  ConversationMessageKind,
  ConversationRole,
} from '@/features/conversation';

export type ChatMessage = ConversationMessage;

export interface SessionChatEvent {
  id?: string;
  type?: string;
  source_type?: string;
  kind?: string;
  timestamp?: string;
  data?: Record<string, unknown>;
}

export interface ChatEventApplication {
  messages?: ChatMessage[];
  running?: boolean;
  sessionTitle?: string;
}

type CanonicalEventType =
  | 'user_message'
  | 'message_delta'
  | 'message_completed'
  | 'reasoning_delta'
  | 'reasoning'
  | 'tool_call'
  | 'tool_delta'
  | 'tool_update'
  | 'tool_result'
  | 'status'
  | 'error'
  | 'session_title_changed'
  | 'ignored';

const LEGACY_TYPE_MAP: Record<string, CanonicalEventType> = {
  'user.message': 'user_message',
  'assistant.turn_start': 'status',
  'assistant.message_delta': 'message_delta',
  'assistant.message': 'message_completed',
  'assistant.reasoning_delta': 'reasoning_delta',
  'assistant.reasoning': 'reasoning',
  'reasoning.delta': 'reasoning_delta',
  'reasoning_delta': 'reasoning_delta',
  'reasoning': 'reasoning',
  'tool.execution_start': 'tool_call',
  'tool.execution_update': 'tool_update',
  'tool.execution_progress': 'tool_update',
  'tool.shell_output': 'tool_update',
  'tool.execution_partial_result': 'tool_update',
  'tool.arguments_delta': 'tool_delta',
  'tool.parameters_delta': 'tool_delta',
  'assistant.tool_call_delta': 'tool_delta',
  'tool.execution_complete': 'tool_result',
  'assistant.turn_end': 'status',
  'session.abort': 'status',
  'session.error': 'error',
  'session.idle': 'status',
  'session.title_changed': 'session_title_changed',
};

const LEGACY_PHASE_MAP: Record<string, string> = {
  'assistant.turn_start': 'turn_start',
  'assistant.turn_end': 'turn_end',
  'session.abort': 'aborted',
  'session.idle': 'idle',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

function readNumber(record: Record<string, unknown>, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return undefined;
}

function readReasoningText(data: Record<string, unknown>): string | undefined {
  return readString(data, ['deltaContent', 'deltaText', 'delta', 'content', 'reasoningText', 'reasoning_text']);
}

function durationBetween(startedAt: string | undefined, completedAt: string): number | undefined {
  if (!startedAt) return undefined;
  const start = Date.parse(startedAt);
  const end = Date.parse(completedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return undefined;
  return end - start;
}

function parseArgumentsText(args: unknown): string {
  if (typeof args === 'string') return args;
  if (args === undefined || args === null) return '{}';
  try {
    return JSON.stringify(args);
  } catch {
    return String(args);
  }
}

function normalizeRole(value: unknown, kind: string | undefined): ConversationRole {
  const role = typeof value === 'string' ? value.toLowerCase() : '';
  if (role === 'user' || role === 'assistant' || role === 'tool' || role === 'system') return role;
  if (kind === 'tool_call' || kind === 'tool_result') return 'tool';
  if (kind === 'error') return 'system';
  return 'assistant';
}

function normalizeStoredContent(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function normalizeAttachmentEntry(entry: unknown): ConversationAttachment | undefined {
  if (typeof entry === 'string' && entry.length > 0) {
    return /^data:image\//i.test(entry) ? { dataUrl: entry, kind: 'image' } : { name: entry };
  }
  if (!isRecord(entry)) return undefined;
  const attachment: ConversationAttachment = {};
  const id = readString(entry, ['id', 'attachmentId', 'attachment_id']);
  if (id) attachment.id = id;
  const name = readString(entry, ['name', 'filename', 'fileName', 'file_name', 'title']);
  if (name) attachment.name = name;
  const filename = readString(entry, ['filename', 'fileName', 'file_name']);
  if (filename) attachment.filename = filename;
  const path = readString(entry, ['path', 'filePath', 'file_path']);
  if (path) attachment.path = path;
  const mimeType = readString(entry, ['mimeType', 'mime_type', 'mime', 'contentType', 'content_type']);
  if (mimeType) attachment.mimeType = mimeType;
  const dataUrl = readString(entry, ['dataUrl', 'data_url', 'data']);
  if (dataUrl) attachment.dataUrl = dataUrl;
  const url = readString(entry, ['url', 'uri']);
  if (url) attachment.url = url;
  const thumbnail = readString(entry, ['thumbnail']);
  if (thumbnail) attachment.thumbnail = thumbnail;
  const size = readNumber(entry, ['size', 'sizeBytes', 'size_bytes']);
  if (size !== undefined) attachment.size = size;
  const kind = readString(entry, ['kind', 'type']);
  if (kind) attachment.kind = kind;
  if (!attachment.path && url) attachment.path = url;
  if (!attachment.dataUrl && url && /^data:image\//i.test(url)) {
    attachment.dataUrl = url;
    attachment.kind = attachment.kind ?? 'image';
  }
  if (!attachment.mimeType && attachment.dataUrl) {
    const match = /^data:([^;,]+)/i.exec(attachment.dataUrl);
    if (match) attachment.mimeType = match[1];
  }
  if (!attachment.kind && attachment.mimeType?.toLowerCase().startsWith('image/')) attachment.kind = 'image';
  return Object.keys(attachment).length > 0 ? attachment : undefined;
}

function normalizeAttachmentList(...values: unknown[]): ConversationAttachment[] | undefined {
  const result: ConversationAttachment[] = [];
  values.forEach((value) => {
    if (!Array.isArray(value)) return;
    value.forEach((entry) => {
      const normalized = normalizeAttachmentEntry(entry);
      if (normalized) result.push(normalized);
    });
  });
  return result.length > 0 ? result : undefined;
}

export function normalizeStoredMessages(payload: unknown, sessionId: string): ChatMessage[] {
  const list = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.messages)
      ? payload.messages
      : [];
  const messages: Array<{ message: ChatMessage; index: number }> = [];
  const usedIds = new Map<string, number>();
  list.forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const rawKind = readString(raw, ['kind', 'messageKind', 'type']);
    const role = normalizeRole(raw.role, rawKind);
    const kind: ConversationMessageKind = rawKind ?? (role === 'tool' ? 'tool_call' : 'text');
    let id = readString(raw, ['id', 'messageId', 'message_id']) ?? `${sessionId}:${index}`;
    const baseId = id;
    const seen = usedIds.get(baseId) ?? 0;
    usedIds.set(baseId, seen + 1);
    if (seen > 0 && role === 'assistant' && kind === 'text') {
      id = `${baseId}${TEXT_SEGMENT_SEPARATOR}${seen + 1}`;
    }
    const message: ChatMessage = {
      id,
      role,
      content: normalizeStoredContent(raw.content ?? raw.text ?? raw.message),
      kind,
      sessionId,
      createdAt: readString(raw, ['createdAt', 'created_at', 'timestamp']),
      status: readString(raw, ['status', 'state']),
      toolName: readString(raw, ['toolName', 'tool_name', 'name']),
      toolCallId: readString(raw, ['toolCallId', 'tool_call_id']),
      modelId: readString(raw, ['modelId', 'model_id']),
    };
    if (raw.arguments !== undefined) message.arguments = raw.arguments;
    const partialArguments = readString(raw, ['partialArguments', 'partial_arguments']);
    if (partialArguments !== undefined) message.partialArguments = partialArguments;
    if (typeof raw.streaming === 'boolean') message.streaming = raw.streaming;
    const outputDelta = readString(raw, ['outputDelta', 'output_delta']);
    if (outputDelta !== undefined) message.outputDelta = outputDelta;
    const resultValue = raw.result !== undefined ? raw.result : raw.output;
    if (resultValue !== undefined) message.result = resultValue;
    if (typeof raw.success === 'boolean') message.success = raw.success;
    const durationMs = readNumber(raw, ['durationMs', 'duration_ms']);
    if (durationMs !== undefined) message.durationMs = durationMs;
    const thoughtMs = readNumber(raw, ['thoughtMs', 'thought_ms']);
    if (thoughtMs !== undefined) message.thoughtMs = thoughtMs;
    const startedAt = readString(raw, ['startedAt', 'started_at']);
    if (startedAt) message.startedAt = startedAt;
    const completedAt = readString(raw, ['completedAt', 'completed_at']);
    if (completedAt) message.completedAt = completedAt;
    const attachments = normalizeAttachmentList(raw.attachments, raw.images, raw.files);
    if (attachments) message.attachments = attachments;
    if (kind === 'thought' || kind === 'reasoning' || kind === 'thinking') {
      message.isThought = true;
      message.isReasoning = true;
    }
    messages.push({ message, index });
  });
  return messages.sort(compareStoredOrder).map((entry) => entry.message);
}

function upsertMessage(
  messages: ChatMessage[],
  id: string,
  build: (existing: ChatMessage | undefined) => ChatMessage,
): ChatMessage[] {
  const index = messages.findIndex((message) => message.id === id);
  if (index === -1) return [...messages, build(undefined)];
  const next = messages.slice();
  next[index] = build(messages[index]);
  return next;
}

const TEXT_SEGMENT_SEPARATOR = '::seg:';

function textSegmentBaseId(id: string): string {
  const index = id.indexOf(TEXT_SEGMENT_SEPARATOR);
  return index === -1 ? id : id.slice(0, index);
}

function textSegmentOrdinal(id: string): number {
  const index = id.indexOf(TEXT_SEGMENT_SEPARATOR);
  if (index === -1) return 1;
  const value = Number(id.slice(index + TEXT_SEGMENT_SEPARATOR.length));
  return Number.isInteger(value) && value > 1 ? value : 1;
}

function isAssistantTextSegment(message: ChatMessage, messageId: string): boolean {
  return (
    message.role === 'assistant' &&
    (!message.kind || message.kind === 'text') &&
    textSegmentBaseId(message.id) === messageId
  );
}

function segmentIndices(messages: ChatMessage[], messageId: string): number[] {
  const indices: number[] = [];
  messages.forEach((message, index) => {
    if (isAssistantTextSegment(message, messageId)) indices.push(index);
  });
  return indices;
}

function isToolRow(message: ChatMessage): boolean {
  return message.role === 'tool' || message.kind === 'tool_call' || message.kind === 'tool_result';
}

function hasBoundaryAfter(messages: ChatMessage[], index: number, messageId: string): boolean {
  for (let cursor = index + 1; cursor < messages.length; cursor += 1) {
    const message = messages[cursor];
    if (isToolRow(message)) return true;
    if (message.role !== 'assistant') return true;
    if (!isAssistantTextSegment(message, messageId) && message.kind !== 'reasoning' && message.kind !== 'thought') {
      return true;
    }
  }
  return false;
}

function nextTextSegmentId(messages: ChatMessage[], messageId: string): string {
  let highest = 1;
  messages.forEach((message) => {
    if (isAssistantTextSegment(message, messageId)) {
      highest = Math.max(highest, textSegmentOrdinal(message.id));
    }
  });
  return `${messageId}${TEXT_SEGMENT_SEPARATOR}${highest + 1}`;
}

// A tool row that arrived after the current text segment must stay between the
// earlier text and any continuation text sharing the same messageId.
function resolveTextSegmentId(messages: ChatMessage[], messageId: string): string {
  const indices = segmentIndices(messages, messageId);
  if (indices.length === 0) return messageId;
  const lastIndex = indices[indices.length - 1];
  if (!hasBoundaryAfter(messages, lastIndex, messageId)) return messages[lastIndex].id;
  return nextTextSegmentId(messages, messageId);
}

interface AssistantTextCompletion {
  content?: string;
  status: string;
  modelId?: string;
  sessionId: string;
  timestamp: string;
}

function completeAssistantText(
  messages: ChatMessage[],
  messageId: string,
  completion: AssistantTextCompletion,
): ChatMessage[] {
  const indices = segmentIndices(messages, messageId);
  const { content, status, modelId, sessionId, timestamp } = completion;
  if (indices.length === 0) {
    if (content === undefined) return messages;
    return [
      ...messages,
      {
        id: messageId,
        role: 'assistant',
        content,
        kind: 'text',
        status,
        sessionId,
        ...(modelId ? { modelId } : {}),
        createdAt: timestamp,
      },
    ];
  }
  const lastIndex = indices[indices.length - 1];
  const last = messages[lastIndex];
  if (content === undefined) {
    const next = messages.slice();
    next[lastIndex] = { ...last, status, ...(modelId ? { modelId } : {}) };
    return next;
  }
  let tail = content;
  let cumulative = true;
  for (let cursor = 0; cursor < indices.length - 1; cursor += 1) {
    const segment = messages[indices[cursor]];
    if (segment.content.length > 0 && tail.startsWith(segment.content)) {
      tail = tail.slice(segment.content.length);
    } else {
      cumulative = false;
      tail = content;
      break;
    }
  }
  if (hasBoundaryAfter(messages, lastIndex, messageId)) {
    const extra =
      cumulative && last.content.length > 0 && tail.startsWith(last.content)
        ? tail.slice(last.content.length)
        : tail;
    const next = messages.slice();
    next[lastIndex] = { ...last, status, ...(modelId ? { modelId } : {}) };
    if (extra.length === 0) return next;
    return [
      ...next,
      {
        id: nextTextSegmentId(messages, messageId),
        role: 'assistant',
        content: extra,
        kind: 'text',
        status,
        sessionId,
        ...(modelId ? { modelId } : {}),
        createdAt: timestamp,
      },
    ];
  }
  const next = messages.slice();
  next[lastIndex] = {
    ...last,
    content: tail,
    status,
    ...(modelId ? { modelId } : {}),
  };
  return next;
}

function compareStoredOrder(left: { message: ChatMessage; index: number }, right: { message: ChatMessage; index: number }): number {
  const leftTime = left.message.createdAt ? Date.parse(left.message.createdAt) : NaN;
  const rightTime = right.message.createdAt ? Date.parse(right.message.createdAt) : NaN;
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) return leftTime - rightTime;
  if (textSegmentBaseId(left.message.id) === textSegmentBaseId(right.message.id)) {
    const ordinalDiff = textSegmentOrdinal(left.message.id) - textSegmentOrdinal(right.message.id);
    if (ordinalDiff !== 0) return ordinalDiff;
  }
  return left.index - right.index;
}

function findToolMessageId(messages: ChatMessage[], toolCallId: string): string | null {
  const liveId = `tool:${toolCallId}`;
  const direct = messages.find((message) => message.id === liveId);
  if (direct) return direct.id;
  const byCallId = messages.find((message) => message.toolCallId === toolCallId);
  if (byCallId) return byCallId.id;
  const byId = messages.find((message) => message.id === toolCallId);
  return byId ? byId.id : null;
}

const ARGUMENT_DELTA_KEYS = [
  'argumentsDelta',
  'arguments_delta',
  'deltaArguments',
  'delta_arguments',
  'partialJson',
  'partial_json',
  'partialArguments',
  'partial_arguments',
  'argumentsPartial',
  'arguments_partial',
  'inputJson',
  'input_json',
  'deltaContent',
];

interface ArgumentFragment {
  text: string;
  replace: boolean;
}

function isSettledToolStatus(status: string | undefined): boolean {
  return status === 'complete' || status === 'failed' || status === 'cancelled';
}

function stringifyArguments(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function readArgumentFragment(data: Record<string, unknown>, allowContentDelta: boolean): ArgumentFragment | undefined {
  for (const key of ARGUMENT_DELTA_KEYS) {
    const value = data[key];
    if (typeof value === 'string') return { text: value, replace: false };
  }
  if (allowContentDelta) {
    for (const key of ['delta', 'content', 'deltaText']) {
      const value = data[key];
      if (typeof value === 'string') return { text: value, replace: false };
    }
  }
  for (const key of ['arguments', 'args', 'input']) {
    const value = data[key];
    if (typeof value === 'string') return { text: value, replace: false };
    if (value !== undefined && value !== null) return { text: stringifyArguments(value), replace: true };
  }
  return undefined;
}

function readToolFragments(data: Record<string, unknown>): Array<Record<string, unknown>> {
  const fragments: Array<Record<string, unknown>> = [];
  for (const key of [
    'toolCalls',
    'tool_calls',
    'toolUse',
    'tool_use',
    'toolCallDelta',
    'tool_call_delta',
    'toolArguments',
    'tool_arguments',
  ]) {
    const value = data[key];
    if (Array.isArray(value)) {
      value.forEach((entry) => {
        if (isRecord(entry)) fragments.push(entry);
      });
    } else if (isRecord(value)) {
      fragments.push(value);
    }
  }
  if (Array.isArray(data.content)) {
    data.content.forEach((entry) => {
      if (isRecord(entry) && (entry.type === 'tool_use' || entry.type === 'tool_call')) fragments.push(entry);
    });
  }
  return fragments;
}

function applyToolArgumentFragment(
  messages: ChatMessage[],
  sessionId: string,
  toolCallId: string,
  toolName: string | undefined,
  fragment: ArgumentFragment,
  timestamp: string,
): ChatMessage[] {
  const fallbackId = `tool:${toolCallId}`;
  const targetId = findToolMessageId(messages, toolCallId) ?? fallbackId;
  return upsertMessage(messages, targetId, (existing) => {
    if (existing && isSettledToolStatus(existing.status)) {
      if (!fragment.replace) return existing;
      return existing;
    }
    const base = fragment.replace ? fragment.text : `${existing?.partialArguments ?? ''}${fragment.text}`;
    return {
      ...(existing ?? { id: targetId, role: 'tool', content: base, kind: 'tool_call' }),
      role: 'tool',
      kind: existing?.kind ?? 'tool_call',
      content: base,
      arguments: base,
      partialArguments: base,
      streaming: true,
      toolName: toolName ?? existing?.toolName,
      toolCallId,
      status: 'running',
      toolPhase: 'running',
      sessionId,
      startedAt: existing?.startedAt ?? timestamp,
      createdAt: existing?.createdAt ?? timestamp,
    };
  });
}

function applyToolFragments(
  messages: ChatMessage[],
  sessionId: string,
  fragments: Array<Record<string, unknown>>,
  defaults: { turnId: string; timestamp: string },
): ChatMessage[] {
  let next = messages;
  fragments.forEach((fragmentRecord, position) => {
    const toolCallId =
      readString(fragmentRecord, ['toolCallId', 'tool_call_id', 'callId', 'call_id', 'id']) ??
      `call:${defaults.turnId}:${readNumber(fragmentRecord, ['index']) ?? position}`;
    const toolName = readString(fragmentRecord, ['toolName', 'tool_name', 'name']);
    const fragment = readArgumentFragment(fragmentRecord, true);
    if (!fragment) return;
    next = applyToolArgumentFragment(next, sessionId, toolCallId, toolName, fragment, defaults.timestamp);
  });
  return next;
}

function resolveCompletedArguments(
  existing: ChatMessage | undefined,
  data: Record<string, unknown>,
): { arguments?: unknown; content: string } {
  const finalArgs = data.arguments !== undefined ? data.arguments : data.args !== undefined ? data.args : data.input;
  if (finalArgs !== undefined) {
    return { arguments: finalArgs, content: parseArgumentsText(finalArgs) };
  }
  const partial = existing?.partialArguments;
  if (partial !== undefined) {
    try {
      return { arguments: JSON.parse(partial), content: partial };
    } catch {
      return { arguments: partial, content: partial };
    }
  }
  return { content: existing?.content ?? '' };
}

function canonicalize(event: SessionChatEvent): { type: CanonicalEventType; phase?: string; data: Record<string, unknown> } {
  const type = typeof event.type === 'string' ? event.type : '';
  const data = isRecord(event.data) ? event.data : {};
  const legacy = LEGACY_TYPE_MAP[type];
  if (legacy) {
    const phase = legacy === 'status' ? readString(data, ['phase']) ?? LEGACY_PHASE_MAP[type] : undefined;
    return { type: legacy, phase, data };
  }
  if (
    type === 'user_message' ||
    type === 'message_delta' ||
    type === 'message_completed' ||
    type === 'reasoning_delta' ||
    type === 'reasoning' ||
    type === 'tool_call' ||
    type === 'tool_delta' ||
    type === 'tool_update' ||
    type === 'tool_result' ||
    type === 'status' ||
    type === 'error'
  ) {
    const sourceType = typeof event.source_type === 'string' ? event.source_type : '';
    const phase = type === 'status' ? readString(data, ['phase']) ?? LEGACY_PHASE_MAP[sourceType] : undefined;
    return { type, phase, data };
  }
  if (type === 'session.title_changed') return { type: 'session_title_changed', data };
  const sourceType = typeof event.source_type === 'string' ? event.source_type : '';
  const sourceMapped = LEGACY_TYPE_MAP[sourceType];
  if (sourceMapped && sourceMapped !== 'ignored') {
    const phase = sourceMapped === 'status' ? readString(data, ['phase']) ?? LEGACY_PHASE_MAP[sourceType] : undefined;
    return { type: sourceMapped, phase, data };
  }
  return { type: 'ignored', data };
}

function reasoningMessageId(data: Record<string, unknown>, eventId: string, allowEventFallback: boolean): string {
  const key =
    readString(data, ['reasoningId', 'reasoning_id', 'messageId', 'message_id']) ??
    (allowEventFallback ? readString(data, ['turnId', 'turn_id']) ?? eventId : undefined);
  return `reasoning:${key ?? 'live'}`;
}

export function applyChatEvent(messages: ChatMessage[], sessionId: string, event: SessionChatEvent): ChatEventApplication {
  const timestamp = event.timestamp ?? new Date().toISOString();
  const eventId = event.id ?? `${event.type ?? 'event'}:${timestamp}`;
  const { type, phase, data } = canonicalize(event);

  switch (type) {
    case 'user_message': {
      const messageId = readString(data, ['messageId', 'message_id']) ?? `user:${eventId}`;
      const content = readString(data, ['content', 'text']) ?? '';
      const attachments = normalizeAttachmentList(data.attachments, data.images, data.files);
      const next = upsertMessage(messages, messageId, (existing) => {
        const merged = attachments ?? existing?.attachments;
        return {
          ...(existing ?? { id: messageId, role: 'user', content: '', kind: 'text' }),
          role: 'user',
          content,
          kind: 'text',
          status: 'complete',
          sessionId,
          ...(merged && merged.length > 0 ? { attachments: merged } : {}),
          createdAt: existing?.createdAt ?? timestamp,
        };
      });
      return { messages: next, running: true };
    }
    case 'message_delta': {
      const messageId =
        readString(data, ['messageId', 'message_id']) ?? `assistant:${readString(data, ['turnId', 'turn_id']) ?? 'live'}`;
      const fragments = readToolFragments(data);
      let next = fragments.length > 0
        ? applyToolFragments(messages, sessionId, fragments, {
            turnId: readString(data, ['turnId', 'turn_id']) ?? 'live',
            timestamp,
          })
        : messages;
      const delta = readString(data, ['deltaContent', 'delta', 'content', 'text']) ?? '';
      if (delta.length === 0) return fragments.length > 0 ? { messages: next, running: true } : { running: true };
      const targetId = resolveTextSegmentId(next, messageId);
      next = upsertMessage(next, targetId, (existing) => {
        if (
          existing &&
          existing.status &&
          existing.status !== 'streaming' &&
          (existing.role !== 'assistant' || existing.kind !== 'text')
        ) {
          return existing;
        }
        return {
          ...(existing ?? { id: targetId, role: 'assistant', content: '', kind: 'text' }),
          role: 'assistant',
          content: `${existing?.content ?? ''}${delta}`,
          kind: 'text',
          status: 'streaming',
          sessionId,
          createdAt: existing?.createdAt ?? timestamp,
        };
      });
      return { messages: next, running: true };
    }
    case 'reasoning_delta': {
      const messageId = reasoningMessageId(data, eventId, true);
      const delta = readReasoningText(data) ?? '';
      if (delta.length === 0) return { running: true };
      const next = upsertMessage(messages, messageId, (existing) => {
        if (existing && existing.status && existing.status !== 'streaming') return existing;
        const content = `${existing?.content ?? ''}${delta}`;
        return {
          ...(existing ?? { id: messageId, role: 'assistant', content: '', kind: 'reasoning' }),
          role: 'assistant',
          kind: 'reasoning',
          content,
          reasoningText: content,
          isThought: true,
          isReasoning: true,
          status: 'streaming',
          sessionId,
          startedAt: existing?.startedAt ?? timestamp,
          createdAt: existing?.createdAt ?? timestamp,
        };
      });
      return { messages: next, running: true };
    }
    case 'reasoning': {
      const messageId = reasoningMessageId(data, eventId, true);
      const content = readReasoningText(data);
      const next = upsertMessage(messages, messageId, (existing) => {
        const resolved = content !== undefined ? content : existing?.content ?? '';
        const completedAt = existing?.completedAt ?? timestamp;
        const durationMs =
          existing?.durationMs ??
          readNumber(data, ['durationMs', 'duration_ms']) ??
          durationBetween(existing?.startedAt, completedAt);
        return {
          ...(existing ?? { id: messageId, role: 'assistant', content: '', kind: 'reasoning' }),
          role: 'assistant',
          kind: 'reasoning',
          content: resolved,
          reasoningText: resolved,
          isThought: true,
          isReasoning: true,
          status: 'complete',
          sessionId,
          startedAt: existing?.startedAt ?? timestamp,
          createdAt: existing?.createdAt ?? timestamp,
          completedAt,
          ...(durationMs !== undefined ? { durationMs } : {}),
        };
      });
      return { messages: next };
    }
    case 'message_completed': {
      const messageId = readString(data, ['messageId', 'message_id']) ?? `assistant:${eventId}`;
      const content = readString(data, ['content', 'text']);
      const status = readString(data, ['status']) ?? 'complete';
      const modelId = readString(data, ['modelId', 'model_id']);
      let next = completeAssistantText(messages, messageId, { content, status, modelId, sessionId, timestamp });
      const reasoningText = readString(data, ['reasoningText', 'reasoning_text']);
      if (reasoningText !== undefined && reasoningText.trim().length > 0) {
        const reasoningId = reasoningMessageId(data, messageId, false);
        next = upsertMessage(next, reasoningId, (existing) => {
          const resolved =
            existing?.status === 'complete' && existing.content.trim().length > 0 ? existing.content : reasoningText;
          const completedAt = existing?.completedAt ?? timestamp;
          const durationMs = existing?.durationMs ?? durationBetween(existing?.startedAt, completedAt);
          return {
            ...(existing ?? { id: reasoningId, role: 'assistant', content: resolved, kind: 'reasoning' }),
            role: 'assistant',
            kind: 'reasoning',
            content: resolved,
            reasoningText: resolved,
            isThought: true,
            isReasoning: true,
            status: 'complete',
            sessionId,
            ...(modelId ? { modelId } : {}),
            startedAt: existing?.startedAt ?? timestamp,
            createdAt: existing?.createdAt ?? timestamp,
            completedAt,
            ...(durationMs !== undefined ? { durationMs } : {}),
          };
        });
      }
      return { messages: next };
    }
    case 'tool_call': {
      const toolCallId = readString(data, ['toolCallId', 'tool_call_id']) ?? eventId;
      const toolName = readString(data, ['toolName', 'tool_name', 'name']);
      const args = data.arguments !== undefined ? data.arguments : data.args;
      const id = `tool:${toolCallId}`;
      const next = upsertMessage(messages, id, (existing) => ({
        ...(existing ?? { id, role: 'tool', content: '{}', kind: 'tool_call' }),
        role: 'tool',
        kind: 'tool_call',
        content: parseArgumentsText(args ?? existing?.arguments ?? existing?.partialArguments),
        toolName: toolName ?? existing?.toolName,
        toolCallId,
        arguments: args ?? existing?.arguments ?? existing?.partialArguments,
        partialArguments: args !== undefined ? undefined : existing?.partialArguments,
        streaming: true,
        status: 'running',
        toolPhase: 'running',
        sessionId,
        createdAt: existing?.createdAt ?? timestamp,
      }));
      return { messages: next, running: true };
    }
    case 'tool_delta': {
      const toolCallId =
        readString(data, ['toolCallId', 'tool_call_id', 'callId', 'call_id']) ??
        `call:${readString(data, ['turnId', 'turn_id']) ?? 'live'}:0`;
      const toolName = readString(data, ['toolName', 'tool_name', 'name']);
      const fragment = readArgumentFragment(data, true);
      if (!fragment) return { running: true };
      const next = applyToolArgumentFragment(messages, sessionId, toolCallId, toolName, fragment, timestamp);
      return { messages: next, running: true };
    }
    case 'tool_update': {
      const toolCallId = readString(data, ['toolCallId', 'tool_call_id', 'callId', 'call_id']);
      if (!toolCallId) return {};
      const toolName = readString(data, ['toolName', 'tool_name', 'name']);
      const fragment = readArgumentFragment(data, false);
      let next = fragment
        ? applyToolArgumentFragment(messages, sessionId, toolCallId, toolName, fragment, timestamp)
        : messages;
      const progress = readString(data, ['message', 'progress', 'progressMessage', 'progress_message', 'text']);
      const structured = isRecord(data.structured) ? data.structured : undefined;
      const chunk = structured
        ? readString(structured, ['output', 'chunk', 'content', 'delta', 'text'])
        : readString(data, ['outputDelta', 'output_delta', 'output']);
      const statusRaw = readString(data, ['status', 'state']);
      if (!progress && !chunk && !statusRaw) return { messages: next, running: true };
      next = upsertMessage(next, findToolMessageId(next, toolCallId) ?? `tool:${toolCallId}`, (existing) => {
        const base: ChatMessage = existing ?? {
          id: `tool:${toolCallId}`,
          role: 'tool',
          content: '',
          kind: 'tool_call',
          toolCallId,
          sessionId,
          createdAt: timestamp,
        };
        if (isSettledToolStatus(base.status)) return base;
        const status = statusRaw === 'complete' || statusRaw === 'failed' || statusRaw === 'cancelled' ? statusRaw : 'running';
        return {
          ...base,
          ...(toolName && !base.toolName ? { toolName } : {}),
          ...(progress ? { progress } : {}),
          ...(chunk ? { output: `${base.output ?? ''}${chunk}`, outputDelta: chunk } : {}),
          status,
          toolPhase: status,
          streaming: status === 'running',
          sessionId,
          startedAt: base.startedAt ?? timestamp,
          createdAt: base.createdAt ?? timestamp,
        };
      });
      return { messages: next, running: true };
    }
    case 'tool_result': {
      const toolCallId = readString(data, ['toolCallId', 'tool_call_id', 'callId', 'call_id']) ?? eventId;
      const toolName = readString(data, ['toolName', 'tool_name', 'name']);
      const targetId = findToolMessageId(messages, toolCallId) ?? `tool:${toolCallId}`;
      const successValue = data.success;
      const errorText = readString(data, ['error']);
      const success = typeof successValue === 'boolean' ? successValue : errorText === undefined;
      const result = data.result !== undefined ? data.result : data.output;
      const outputText =
        typeof result === 'string'
          ? result
          : isRecord(result)
            ? readString(result, ['output', 'content', 'text', 'stdout'])
            : undefined;
      const next = upsertMessage(messages, targetId, (existing) => {
        const base: ChatMessage = existing ?? {
          id: targetId,
          role: 'tool',
          content: '',
          kind: 'tool_call',
          toolCallId,
          sessionId,
          createdAt: timestamp,
        };
        const completedArguments = resolveCompletedArguments(existing, data);
        return {
          ...base,
          role: 'tool',
          kind: base.kind ?? 'tool_call',
          ...(toolName && !base.toolName ? { toolName } : {}),
          toolCallId,
          content: completedArguments.content,
          ...(completedArguments.arguments !== undefined ? { arguments: completedArguments.arguments } : {}),
          partialArguments: undefined,
          streaming: false,
          success,
          status: success ? 'complete' : 'failed',
          toolPhase: success ? 'complete' : 'failed',
          ...(outputText !== undefined ? { output: outputText } : {}),
          completedAt: base.completedAt ?? timestamp,
          result: result ?? (errorText ? { content: errorText, error: errorText } : base.result),
        };
      });
      return { messages: next };
    }
    case 'status': {
      if (phase === 'turn_start') {
        return { running: true };
      }
      if (phase === 'turn_end' || phase === 'aborted' || phase === 'idle') {
        const interrupted =
          data.interrupted === true || phase === 'aborted' || data.turnState === 'cancelled' || data.turnState === 'error';
        const settled = messages.map((message) => {
          if (message.status !== 'streaming' && !message.streaming) return message;
          return {
            ...message,
            status: message.status === 'streaming' ? (interrupted ? 'interrupted' : 'complete') : message.status,
            streaming: false,
          };
        });
        return { messages: settled, running: false };
      }
      return {};
    }
    case 'error': {
      const message = readString(data, ['message', 'error']) ?? 'Something went wrong';
      const id = `error:${eventId}`;
      const next = upsertMessage(messages, id, (existing) => ({
        ...(existing ?? { id, role: 'system', content: message, kind: 'error' }),
        role: 'system',
        kind: 'error',
        content: message,
        status: 'error',
        sessionId,
        createdAt: existing?.createdAt ?? timestamp,
      }));
      return { messages: next, running: false };
    }
    case 'session_title_changed': {
      const title = readString(data, ['title']);
      return title ? { sessionTitle: title } : {};
    }
    default:
      return {};
  }
}
