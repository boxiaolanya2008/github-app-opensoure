import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { joinClassNames } from './composerStrings';

export interface ComposerMenuProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  align?: 'start' | 'end';
  side?: 'top' | 'bottom';
  className?: string;
  role?: 'menu' | 'listbox';
  ariaLabel?: string;
  anchorWidth?: boolean;
  style?: CSSProperties;
  contentStyle?: CSSProperties;
  offsetX?: number;
  autoFocus?: boolean;
}

export interface MenuPosition {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
  width?: number;
  maxHeight: number;
}

export interface MenuAnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
}

export interface MenuViewport {
  width: number;
  height: number;
}

export interface MenuPositionInput {
  rect: MenuAnchorRect;
  viewport: MenuViewport;
  side: 'top' | 'bottom';
  align: 'start' | 'end';
  anchorWidth?: boolean;
  offsetX?: number;
}

const GAP = 4;
const EDGE = 8;

const MENU_ITEM_SELECTOR = '[role="menuitem"], [role="menuitemradio"], [role="option"]';

function queryEnabledMenuItems(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR)).filter(
    (item) => !item.hasAttribute('disabled') && item.getAttribute('aria-disabled') !== 'true',
  );
}

export function isTextEntryTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element || typeof element.tagName !== 'string') return false;
  return element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.isContentEditable;
}

export function computeComposerMenuPosition({
  rect,
  viewport,
  side,
  align,
  anchorWidth = false,
  offsetX = 0,
}: MenuPositionInput): MenuPosition {
  const next: MenuPosition = { maxHeight: 320 };
  if (side === 'top') {
    next.bottom = viewport.height - rect.top + GAP;
    next.maxHeight = Math.max(120, rect.top - GAP - EDGE);
  } else {
    next.top = rect.bottom + GAP;
    next.maxHeight = Math.max(120, viewport.height - rect.bottom - GAP - EDGE);
  }
  if (anchorWidth) {
    next.left = Math.max(EDGE, Math.min(rect.left + offsetX, viewport.width - rect.width - EDGE));
    next.width = rect.width;
  } else if (align === 'end') {
    next.right = Math.max(EDGE, viewport.width - rect.right - offsetX);
  } else {
    next.left = Math.max(EDGE, Math.min(rect.left + offsetX, viewport.width - EDGE));
  }
  return next;
}

export function sameMenuPosition(a: MenuPosition | null, b: MenuPosition | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.top === b.top &&
    a.bottom === b.bottom &&
    a.left === b.left &&
    a.right === b.right &&
    a.width === b.width &&
    a.maxHeight === b.maxHeight
  );
}

// Rendered in place only as a zero-size anchor marker; the menu itself is portaled to document.body
// so it floats above the composer box and is never clipped by the input bar or its overflow contexts.
// Surface and viewport classes mirror the original menu popup (button-group-C7CH_e9N.js `Vr`/menu surface).
export function ComposerMenu({
  open,
  onClose,
  children,
  align = 'start',
  side = 'bottom',
  className,
  role = 'menu',
  ariaLabel,
  anchorWidth = false,
  style: styleOverride,
  contentStyle,
  offsetX = 0,
  autoFocus = false,
}: ComposerMenuProps) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<MenuPosition | null>(null);

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const next = computeComposerMenuPosition({
      rect,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      side,
      align,
      anchorWidth,
      offsetX,
    });
    setPosition((previous) => (sameMenuPosition(previous, next) ? previous : next));
  }, [side, align, anchorWidth, offsetX]);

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

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (anchorRef.current?.parentElement?.contains(target)) return;
      onClose();
    };
    const moveFocus = (items: HTMLElement[], index: number) => {
      const next = ((index % items.length) + items.length) % items.length;
      items[next]?.focus();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      if (isTextEntryTarget(event.target)) return;
      const items = queryEnabledMenuItems(menuRef.current);
      if (items.length === 0) return;
      const current = items.indexOf(document.activeElement as HTMLElement);
      event.preventDefault();
      if (event.key === 'Home') moveFocus(items, 0);
      else if (event.key === 'End') moveFocus(items, items.length - 1);
      else if (event.key === 'ArrowDown') moveFocus(items, current < 0 ? 0 : current + 1);
      else moveFocus(items, current < 0 ? items.length - 1 : current - 1);
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !autoFocus) return;
    const root = menuRef.current;
    const checked = root?.querySelector<HTMLElement>('[aria-checked="true"]');
    (checked ?? queryEnabledMenuItems(root)[0])?.focus();
  }, [open, autoFocus]);

  if (!open) return null;

  const style: CSSProperties = {
    position: 'fixed',
    zIndex: 80,
    ...(position?.top !== undefined ? { top: position.top } : {}),
    ...(position?.bottom !== undefined ? { bottom: position.bottom } : {}),
    ...(position?.left !== undefined ? { left: position.left } : {}),
    ...(position?.right !== undefined ? { right: position.right } : {}),
    ...(position?.width !== undefined ? { width: position.width } : {}),
    minWidth: 192,
    maxHeight: position?.maxHeight ?? 320,
    overflowY: 'auto',
    backgroundColor: 'var(--background-color-floating, var(--surface-fill-floating, var(--background-color-default, #ffffff)))',
    color: 'var(--text-color-default, #1f2328)',
    border: '1px solid var(--border-color-muted, var(--shadow-border-ring-color, #d1d9e0))',
    borderRadius: 'var(--border-radius-large, 12px)',
    boxShadow: 'var(--shadow-floating-border-medium, 0 8px 24px rgba(0, 0, 0, 0.16))',
    visibility: position ? undefined : 'hidden',
    ...styleOverride,
  };

  return (
    <>
      <span ref={anchorRef} aria-hidden="true" className="pointer-events-none absolute inset-0" />
      {createPortal(
        <div
          ref={menuRef}
          data-composer-menu=""
          role={role}
          aria-label={ariaLabel}
          style={style}
          className={joinClassNames(
            'z-context-menu flex min-w-48 flex-col rounded-large surface-floating bg-clip-padding px-1 py-2 shadow-[var(--shadow-floating-border-medium)]',
            className,
          )}
        >
          <div
            className="group/menu-popup flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-0.5 py-1"
            style={contentStyle}
          >
            {children}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

export interface ComposerMenuItemProps {
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
  description?: string;
  onSelect: () => void;
  onPointerEnter?: () => void;
  leadingVisual?: ReactNode;
  trailingVisual?: ReactNode;
  role?: 'menuitem' | 'menuitemradio' | 'option';
  ariaChecked?: boolean;
  style?: CSSProperties;
  className?: string;
  'data-testid'?: string;
}

// Item classes mirror the original menu item (`Br`/`Vr`/`Ur` in button-group-C7CH_e9N.js).
export function ComposerMenuItem({
  children,
  active,
  disabled,
  description,
  onSelect,
  onPointerEnter,
  leadingVisual,
  trailingVisual,
  role = 'menuitem',
  ariaChecked,
  style,
  className,
  'data-testid': testId,
}: ComposerMenuItemProps) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={ariaChecked}
      disabled={disabled}
      data-testid={testId}
      data-disabled={disabled ? '' : undefined}
      data-highlighted={active ? '' : undefined}
      style={style}
      onMouseEnter={(event) => {
        if (!active) event.currentTarget.setAttribute('data-highlighted', '');
        onPointerEnter?.();
      }}
      onMouseLeave={(event) => {
        if (!active) event.currentTarget.removeAttribute('data-highlighted');
      }}
      onFocus={(event) => {
        if (!active) event.currentTarget.setAttribute('data-highlighted', '');
      }}
      onBlur={(event) => {
        if (!active) event.currentTarget.removeAttribute('data-highlighted');
      }}
      onClick={(event) => {
        event.preventDefault();
        if (!disabled) onSelect();
      }}
      className={joinClassNames(
        'group group/item text-body-ui leading-body-ui rounded-medium flex min-h-7 w-full shrink-0 cursor-default items-center px-2 py-1 text-left outline-none select-none',
        'data-highlighted:relative data-highlighted:z-base data-highlighted:before:absolute data-highlighted:before:inset-x-0 data-highlighted:before:inset-y-0 data-highlighted:before:z-underlay data-highlighted:before:rounded-medium data-highlighted:before:bg-control-transparent-hover',
        'data-disabled:pointer-events-none data-disabled:text-muted',
        active && 'relative z-base before:absolute before:inset-x-0 before:inset-y-0 before:z-underlay before:rounded-medium before:bg-control-transparent-hover',
        className,
      )}
    >
      {leadingVisual ? (
        <span className="mr-2 flex size-3.5 shrink-0 items-center justify-center self-center text-muted">{leadingVisual}</span>
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate has-[~[data-menu-description]]:font-medium">{children}</span>
        {description ? (
          <span data-menu-description="" className="truncate text-body-ui leading-body-ui font-normal text-muted">
            {description}
          </span>
        ) : null}
      </span>
      {trailingVisual ? <span className="ml-6 flex shrink-0 items-center self-center text-muted">{trailingVisual}</span> : null}
    </button>
  );
}
