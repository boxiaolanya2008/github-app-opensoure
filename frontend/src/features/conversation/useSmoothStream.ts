import { useCallback, useEffect, useRef, useState } from 'react';

const FRAME_FALLBACK_MS = 16;
const MAX_FRAME_MS = 100;
const CATCH_UP_TAU_MS = 90;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function advanceSmoothLength(current: number, target: number, elapsedMs: number): number {
  if (target <= current) return Math.max(0, target);
  const backlog = target - current;
  if (backlog <= 1) return target;
  const elapsed = Number.isFinite(elapsedMs) && elapsedMs > 0 ? Math.min(elapsedMs, MAX_FRAME_MS) : FRAME_FALLBACK_MS;
  const step = Math.max(1, Math.ceil(backlog * (1 - Math.exp(-elapsed / CATCH_UP_TAU_MS))));
  return Math.min(target, current + step);
}

export function safeBoundary(text: string, index: number): number {
  if (index <= 0) return 0;
  if (index >= text.length) return text.length;
  const code = text.charCodeAt(index);
  if (code >= 0xdc00 && code <= 0xdfff) return index - 1;
  return index;
}

function canAnimate(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.requestAnimationFrame === 'function' &&
    typeof window.cancelAnimationFrame === 'function'
  );
}

export function useSmoothStream(content: string, streaming: boolean): string {
  const [visibleLength, setVisibleLength] = useState(content.length);
  const lengthRef = useRef(content.length);
  const contentRef = useRef(content);
  const prevContentRef = useRef(content);
  const wasStreamingRef = useRef(streaming);
  const streamingRef = useRef(streaming);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef(0);

  streamingRef.current = streaming;

  const onFrame = useCallback((timestamp: number) => {
    rafRef.current = null;
    if (!streamingRef.current) return;
    const current = contentRef.current;
    const elapsed = lastTsRef.current === 0 ? FRAME_FALLBACK_MS : timestamp - lastTsRef.current;
    lastTsRef.current = timestamp;
    const next = safeBoundary(current, advanceSmoothLength(lengthRef.current, current.length, elapsed));
    if (next !== lengthRef.current) {
      lengthRef.current = next;
      setVisibleLength(next);
    }
    if (next < current.length) {
      rafRef.current = window.requestAnimationFrame(onFrame);
    } else {
      lastTsRef.current = 0;
    }
  }, []);

  const schedule = useCallback(() => {
    if (rafRef.current !== null) return;
    lastTsRef.current = 0;
    rafRef.current = window.requestAnimationFrame(onFrame);
  }, [onFrame]);

  useEffect(() => {
    const previousContent = prevContentRef.current;
    const wasStreaming = wasStreamingRef.current;
    prevContentRef.current = content;
    wasStreamingRef.current = streaming;
    contentRef.current = content;

    const cancel = () => {
      if (rafRef.current !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafRef.current);
      }
      rafRef.current = null;
      lastTsRef.current = 0;
    };

    const snap = (target: number) => {
      cancel();
      if (lengthRef.current !== target) {
        lengthRef.current = target;
        setVisibleLength(target);
      }
    };

    if (!streaming) {
      snap(content.length);
      return;
    }

    if (!canAnimate() || prefersReducedMotion()) {
      snap(content.length);
      return;
    }

    const knownPrefix = previousContent.slice(0, Math.min(lengthRef.current, previousContent.length));
    const restarted = !wasStreaming || !content.startsWith(knownPrefix) || content.length < lengthRef.current;
    if (restarted) {
      snap(content.length);
      return;
    }

    if (lengthRef.current < content.length) schedule();
  }, [content, streaming, schedule]);

  useEffect(
    () => () => {
      if (rafRef.current !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafRef.current);
      }
      rafRef.current = null;
    },
    [],
  );

  if (!streaming) return content;
  if (content.length === 0) return content;
  if (!canAnimate() || prefersReducedMotion()) return content;
  const shown = Math.min(lengthRef.current, content.length);
  return shown >= content.length ? content : content.slice(0, shown);
}

export default useSmoothStream;
