import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { computeComposerMenuPosition, type MenuPosition } from './ComposerMenu';
import { joinClassNames } from './composerStrings';
import { FileTypeIcon } from './fileTypeIcons';
import type { ComposerMentionItem } from './types';

// User-visible copy taken verbatim from WorkspaceView-Chy-k-E3.js (Library tab) and the shared typeahead.
export const LIBRARY_MENU_TEXT = {
  title: 'Library',
  loading: 'Loading Library…',
  empty: 'No results found.',
  retry: 'Try again.',
} as const;

export interface LibraryMenuProps {
  open: boolean;
  items: ComposerMentionItem[];
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onSelect: (item: ComposerMentionItem) => void;
  onClose: () => void;
  loading?: boolean;
  error?: string | null;
  onReload?: () => void;
  resetKey?: string;
  className?: string;
}

export const LIBRARY_MENU_MAX_HEIGHT = 280;
export const LIBRARY_RENDER_BATCH = 150;
const EDGE = 8;
const GAP = 4;

const ROW_CLASS =
  'relative flex w-full min-h-8 shrink-0 items-center gap-2 rounded-medium px-2.5 py-1.5 text-left text-body-small leading-body-small outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default';
const ROW_SELECTED_CLASS =
  'bg-control-transparent-hover after:absolute after:top-1/2 after:-left-0.5 after:h-5 after:w-1 after:-translate-y-1/2 after:rounded-full after:bg-accent-emphasis after:content-[""]';

function secondaryPath(item: ComposerMentionItem): string {
  if (item.parentPath) return item.parentPath;
  if (item.path && item.path !== item.label) return item.path;
  return item.description && item.description !== item.label ? item.description : '';
}

function samePosition(a: MenuPosition | null, b: MenuPosition): boolean {
  if (!a) return false;
  return a.top === b.top && a.bottom === b.bottom && a.left === b.left && a.right === b.right
    && a.width === b.width && a.maxHeight === b.maxHeight;
}

interface ScrollRect {
  top: number;
  bottom: number;
}

interface ScrollableList {
  getBoundingClientRect(): ScrollRect;
  scrollTop: number;
}

interface ScrollOption {
  getBoundingClientRect(): ScrollRect;
  scrollIntoView?(options?: ScrollIntoViewOptions): void;
}

export function ensureLibraryOptionVisible(list: ScrollableList, option: ScrollOption): void {
  const listRect = list.getBoundingClientRect();
  const optionRect = option.getBoundingClientRect();
  const above = optionRect.top < listRect.top;
  const below = optionRect.bottom > listRect.bottom;
  if (!above && !below) return;
  if (typeof option.scrollIntoView === 'function') {
    option.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (above) list.scrollTop -= listRect.top - optionRect.top;
  else list.scrollTop += optionRect.bottom - listRect.bottom;
}

export function nextRenderLimit(current: number, activeIndex: number, itemCount: number): number {
  if (activeIndex < current) return current;
  const needed = Math.min(itemCount, activeIndex + 1);
  if (current >= needed) return current;
  return Math.ceil(needed / LIBRARY_RENDER_BATCH) * LIBRARY_RENDER_BATCH;
}

export function LibraryMenu({
  open,
  items,
  activeIndex,
  onActiveIndexChange,
  onSelect,
  onClose,
  loading = false,
  error = null,
  onReload,
  resetKey = '',
  className,
}: LibraryMenuProps) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const thumbFrameRef = useRef<number | null>(null);
  const keyboardScrollRef = useRef(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const [thumb, setThumb] = useState({ height: 0, top: 0, opacity: 0 });
  const [renderLimit, setRenderLimit] = useState(LIBRARY_RENDER_BATCH);

  useEffect(() => {
    if (!open) return;
    setRenderLimit(LIBRARY_RENDER_BATCH);
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [open, resetKey]);

  useEffect(() => {
    setRenderLimit((current) => nextRenderLimit(current, activeIndex, items.length));
  }, [activeIndex, items.length, open]);

  const updatePosition = useCallback((event?: Event) => {
    const list = listRef.current;
    const target = event?.target;
    if (list && target instanceof Node && list.contains(target)) return;
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const computed = computeComposerMenuPosition({
      rect,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      side: 'top',
      align: 'start',
      anchorWidth: true,
    });
    const next: MenuPosition = { ...computed, maxHeight: Math.min(computed.maxHeight, LIBRARY_MENU_MAX_HEIGHT + GAP + EDGE) };
    setPosition((previous) => (samePosition(previous, next) ? previous : next));
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  const listMaxHeight = useMemo(() => {
    const available = position?.maxHeight ?? LIBRARY_MENU_MAX_HEIGHT;
    return Math.max(120, Math.min(LIBRARY_MENU_MAX_HEIGHT, available));
  }, [position]);

  const updateScrollbar = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const { clientHeight, scrollHeight, scrollTop } = list;
    if (clientHeight <= 0 || scrollHeight <= clientHeight + 1) {
      setThumb((previous) => (previous.opacity === 0 && previous.height === 0 ? previous : { height: 0, top: 0, opacity: 0 }));
      return;
    }
    const height = Math.max(20, (clientHeight * clientHeight) / scrollHeight);
    const range = scrollHeight - clientHeight;
    const top = range > 0 ? (scrollTop / range) * (clientHeight - height) : 0;
    setThumb((previous) =>
      previous.height === height && previous.top === top && previous.opacity === 1
        ? previous
        : { height, top, opacity: 1 },
    );
  }, []);

  const scheduleScrollbar = useCallback(() => {
    if (typeof requestAnimationFrame !== 'function') {
      updateScrollbar();
      return;
    }
    if (thumbFrameRef.current !== null) return;
    thumbFrameRef.current = requestAnimationFrame(() => {
      thumbFrameRef.current = null;
      updateScrollbar();
    });
  }, [updateScrollbar]);

  useEffect(
    () => () => {
      if (thumbFrameRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(thumbFrameRef.current);
      }
      thumbFrameRef.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    if (!list) return;
    const handleScroll = () => {
      scheduleScrollbar();
      if (list.scrollTop + list.clientHeight < list.scrollHeight - 120) return;
      setRenderLimit((current) => (current < items.length ? Math.min(items.length, current + LIBRARY_RENDER_BATCH) : current));
    };
    scheduleScrollbar();
    list.addEventListener('scroll', handleScroll, { passive: true });
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleScrollbar) : null;
    observer?.observe(list);
    return () => {
      list.removeEventListener('scroll', handleScroll);
      observer?.disconnect();
    };
  }, [open, items.length, loading, error, position, scheduleScrollbar]);

  useEffect(() => {
    if (!open || loading || error) return;
    if (!keyboardScrollRef.current) return;
    keyboardScrollRef.current = false;
    const list = listRef.current;
    if (!list) return;
    const option = list.querySelector<HTMLElement>(`[data-library-option-index="${activeIndex}"]`);
    if (!option) return;
    ensureLibraryOptionVisible(list, option);
    scheduleScrollbar();
  }, [activeIndex, loading, error, open, scheduleScrollbar]);

  const resetInitialRef = useRef(true);
  useEffect(() => {
    if (resetInitialRef.current) {
      resetInitialRef.current = false;
      return;
    }
    keyboardScrollRef.current = true;
    onActiveIndexChange(0);
  }, [resetKey, onActiveIndexChange]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (loading || error || items.length === 0) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        keyboardScrollRef.current = true;
        onActiveIndexChange((activeIndex + delta + items.length) % items.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        event.stopPropagation();
        const option = items[activeIndex] ?? items[0];
        if (option) onSelect(option);
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [open, items, activeIndex, loading, error, onActiveIndexChange, onSelect, onClose]);

  if (!open) return null;

  const style: CSSProperties = {
    position: 'fixed',
    zIndex: 80,
    ...(position?.top !== undefined ? { top: position.top } : {}),
    ...(position?.bottom !== undefined ? { bottom: position.bottom } : {}),
    ...(position?.left !== undefined ? { left: position.left } : {}),
    ...(position?.right !== undefined ? { right: position.right } : {}),
    ...(position?.width !== undefined ? { width: position.width } : {}),
    maxWidth: 'calc(100vw - 1rem)',
    backgroundColor: 'var(--background-color-floating, var(--surface-fill-floating, var(--background-color-default, #ffffff)))',
    color: 'var(--text-color-default, #1f2328)',
    border: '1px solid var(--border-color-muted, var(--shadow-border-ring-color, #d1d9e0))',
    borderRadius: 'var(--border-radius-large, 12px)',
    boxShadow: 'var(--shadow-floating-border-medium, 0 8px 24px rgba(0, 0, 0, 0.16))',
    visibility: position ? undefined : 'hidden',
  };

  const handlePointerMove = (index: number) => {
    if (index === activeIndex) return;
    keyboardScrollRef.current = false;
    onActiveIndexChange(index);
  };

  return (
    <>
      <span ref={anchorRef} aria-hidden="true" className="pointer-events-none absolute inset-0" />
      {createPortal(
        <div
          ref={menuRef}
          data-composer-menu=""
          data-library-menu=""
          role="dialog"
          aria-label={LIBRARY_MENU_TEXT.title}
          style={style}
          className={joinClassNames(
            'z-context-menu flex min-w-48 flex-col rounded-large surface-floating bg-clip-padding p-2 text-default',
            className,
          )}
          onMouseDown={(event) => event.preventDefault()}
        >
          <div className="flex items-center gap-2 px-2.5 pb-1 text-caption font-medium text-muted">
            <span>{LIBRARY_MENU_TEXT.title}</span>
          </div>
          <div className="relative flex min-h-0 flex-col">
            <div
              ref={listRef}
              role="listbox"
              aria-label={LIBRARY_MENU_TEXT.title}
              className="relative min-h-0 overflow-y-auto overscroll-contain outline-none"
              style={{ maxHeight: listMaxHeight, scrollbarWidth: 'none' }}
            >
              {loading ? (
                <div className="px-2.5 py-1.5 text-body-small text-muted">{LIBRARY_MENU_TEXT.loading}</div>
              ) : error ? (
                <div
                  role="alert"
                  data-library-error=""
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-body-small text-muted"
                >
                  <span title={error} className="min-w-0 flex-1 break-words">
                    {error}
                  </span>
                  {onReload ? (
                    <button
                      type="button"
                      data-library-retry=""
                      className="shrink-0 cursor-pointer rounded-small border-0 bg-transparent p-0 text-accent hover:underline"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={onReload}
                    >
                      {LIBRARY_MENU_TEXT.retry}
                    </button>
                  ) : null}
                </div>
              ) : items.length === 0 ? (
                <div className="px-2.5 py-1.5 text-body-small text-muted">{LIBRARY_MENU_TEXT.empty}</div>
              ) : (
                items.slice(0, renderLimit).map((item, index) => {
                  const selected = index === activeIndex;
                  const secondary = secondaryPath(item);
                  return (
                    <div
                      key={item.id}
                      id={`library-option-${item.id}`}
                      role="option"
                      tabIndex={-1}
                      aria-selected={selected}
                      data-highlighted={selected ? '' : undefined}
                      data-library-option-index={index}
                      className={joinClassNames(ROW_CLASS, selected && ROW_SELECTED_CLASS)}
                      onMouseDown={(event) => event.preventDefault()}
                      onPointerMove={() => handlePointerMove(index)}
                      onClick={() => onSelect(item)}
                    >
                      <FileTypeIcon
                        name={item.label}
                        kind={item.kind === 'folder' ? 'folder' : 'file'}
                        size={16}
                        className="text-muted"
                      />
                      <span className="flex min-w-0 flex-1 items-baseline gap-2">
                        <span className="shrink-0 truncate font-medium text-default">{item.label}</span>
                        {secondary ? (
                          <span data-library-option-path="" className="min-w-0 flex-1 truncate text-muted">
                            {secondary}
                          </span>
                        ) : null}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
            <div
              aria-hidden="true"
              data-testid="custom-scrollbar-thumb"
              className="pointer-events-none absolute right-0.5 top-0 z-20 w-2 rounded-full transition-colors"
              style={{
                height: thumb.height,
                transform: `translateY(${thumb.top}px)`,
                opacity: thumb.opacity,
                backgroundColor: 'var(--app-scrollbar-thumb-color, rgba(110, 118, 129, 0.4))',
              }}
            />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
