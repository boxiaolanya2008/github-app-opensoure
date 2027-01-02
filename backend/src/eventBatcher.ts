export const DEFAULT_BATCH_WINDOW_MS = 24;
const MAX_MERGED_DELTAS = 128;

export interface EventBatcherOptions {
  windowMs?: number;
  emit: (payloads: unknown[]) => void;
}

export interface EventBatcher {
  push: (payload: unknown) => void;
  flush: () => void;
  pendingCount: () => number;
  dispose: () => void;
}

type Shape = 'envelope' | 'flat';

interface DeltaTarget {
  key: string;
  shape: Shape;
  clone: Record<string, unknown>;
  event?: Record<string, unknown>;
  data?: Record<string, unknown>;
  merged: number;
}

const ENVELOPE_KEYS = new Set(['type', 'session_id', 'event']);
const ENVELOPE_EVENT_KEYS = new Set(['id', 'type', 'source_type', 'timestamp', 'kind', 'ephemeral', 'data']);
const DELTA_DATA_KEYS = new Set([
  'messageId',
  'message_id',
  'deltaContent',
  'turnId',
  'turn_id',
  'reasoningId',
  'reasoning_id',
]);
const FLAT_DELTA_KEYS = new Set([
  'type',
  'session_id',
  'sessionId',
  'messageId',
  'message_id',
  'turnId',
  'turn_id',
  'reasoningId',
  'reasoning_id',
  'deltaContent',
  'timestamp',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function onlyKeys(record: Record<string, unknown>, allowed: Set<string>): boolean {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) return false;
  }
  return true;
}

function readString(record: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return undefined;
}

function isDeltaType(type: unknown): type is 'message_delta' | 'reasoning_delta' {
  return type === 'message_delta' || type === 'reasoning_delta';
}

function validDeltaIdentity(type: string, messageId: string | undefined, reasoningId: string | undefined): boolean {
  if (type === 'message_delta') return messageId !== undefined;
  return messageId !== undefined || reasoningId !== undefined;
}

function resolveDeltaTarget(payload: unknown): DeltaTarget | null {
  if (!isRecord(payload)) return null;
  if (payload.type === 'session_event') {
    const event = payload.event;
    if (!isRecord(event) || !onlyKeys(payload, ENVELOPE_KEYS) || !onlyKeys(event, ENVELOPE_EVENT_KEYS)) return null;
    if (!isDeltaType(event.type)) return null;
    const data = event.data;
    if (!isRecord(data) || !onlyKeys(data, DELTA_DATA_KEYS) || typeof data.deltaContent !== 'string') return null;
    const sessionId = readString(payload, ['session_id']);
    const messageId = readString(data, ['messageId', 'message_id']);
    const reasoningId = readString(data, ['reasoningId', 'reasoning_id']);
    if (!sessionId || !validDeltaIdentity(event.type, messageId, reasoningId)) return null;
    const cloneEvent: Record<string, unknown> = { ...event, data: { ...data } };
    const clone: Record<string, unknown> = { ...payload, event: cloneEvent };
    return {
      shape: 'envelope',
      key: [
        sessionId,
        event.type,
        readString(event, ['source_type']) ?? '',
        readString(event, ['kind']) ?? '',
        messageId ?? '',
        reasoningId ?? '',
        readString(data, ['turnId', 'turn_id']) ?? '',
      ].join('|'),
      clone,
      event: cloneEvent,
      data: cloneEvent.data as Record<string, unknown>,
      merged: 1,
    };
  }
  if (!isDeltaType(payload.type) || !onlyKeys(payload, FLAT_DELTA_KEYS) || typeof payload.deltaContent !== 'string') {
    return null;
  }
  const sessionId = readString(payload, ['session_id', 'sessionId']);
  const messageId = readString(payload, ['messageId', 'message_id']);
  const reasoningId = readString(payload, ['reasoningId', 'reasoning_id']);
  if (!sessionId || !validDeltaIdentity(payload.type, messageId, reasoningId)) return null;
  const clone: Record<string, unknown> = { ...payload };
  return {
    shape: 'flat',
    key: [
      sessionId,
      payload.type,
      messageId ?? '',
      reasoningId ?? '',
      readString(payload, ['turnId', 'turn_id']) ?? '',
    ].join('|'),
    clone,
    merged: 1,
  };
}

function mergeDelta(target: DeltaTarget, next: DeltaTarget): void {
  if (target.shape === 'envelope' && target.event && target.data && next.event && next.data) {
    if (typeof next.event.id === 'string') target.event.id = next.event.id;
    if (typeof next.event.timestamp === 'string') target.event.timestamp = next.event.timestamp;
    target.data.deltaContent = `${target.data.deltaContent as string}${next.data.deltaContent as string}`;
  } else {
    if (typeof next.clone.timestamp === 'string') target.clone.timestamp = next.clone.timestamp;
    target.clone.deltaContent = `${target.clone.deltaContent as string}${next.clone.deltaContent as string}`;
  }
  target.merged += 1;
}

function eventIdentity(payload: unknown): string | null {
  if (!isRecord(payload) || payload.type !== 'session_event') return null;
  const event = payload.event;
  if (!isRecord(event)) return null;
  return typeof event.id === 'string' && event.id.length > 0 ? event.id : null;
}

export function createEventBatcher(options: EventBatcherOptions): EventBatcher {
  const windowMs = Math.max(0, options.windowMs ?? DEFAULT_BATCH_WINDOW_MS);
  const pending: DeltaTarget[] = [];
  const seenEventIds = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const rememberEvent = (id: string): boolean => {
    if (seenEventIds.has(id)) return false;
    seenEventIds.add(id);
    if (seenEventIds.size > 512) {
      const oldest = seenEventIds.values().next().value;
      if (typeof oldest === 'string') seenEventIds.delete(oldest);
    }
    return true;
  };

  const emitAll = (targets: DeltaTarget[]): void => {
    if (targets.length === 0) return;
    options.emit(targets.map((target) => target.clone));
  };

  const flush = (): void => {
    clearTimer();
    if (pending.length === 0) return;
    emitAll(pending.splice(0, pending.length));
  };

  const schedule = (): void => {
    if (timer !== null || windowMs === 0) return;
    timer = setTimeout(() => {
      timer = null;
      flush();
    }, windowMs);
    timer.unref?.();
  };

  const push = (payload: unknown): void => {
    if (disposed) return;
    const target = resolveDeltaTarget(payload);
    if (target) {
      const tail = pending[pending.length - 1];
      if (tail && tail.key === target.key && tail.merged < MAX_MERGED_DELTAS) {
        mergeDelta(tail, target);
        schedule();
        return;
      }
      if (windowMs === 0) {
        flush();
        emitAll([target]);
        return;
      }
      pending.push(target);
      schedule();
      return;
    }
    flush();
    const id = eventIdentity(payload);
    if (id !== null && !rememberEvent(id)) return;
    options.emit([payload]);
  };

  const dispose = (): void => {
    disposed = true;
    clearTimer();
    pending.length = 0;
  };

  return {
    push,
    flush,
    pendingCount: () => pending.length,
    dispose,
  };
}
