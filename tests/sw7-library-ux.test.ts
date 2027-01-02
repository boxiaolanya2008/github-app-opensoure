import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  computeComposerMenuPosition,
  isTextEntryTarget,
  sameMenuPosition,
  type MenuAnchorRect,
  type MenuPosition,
  type MenuViewport,
} from '../frontend/src/features/composer/ComposerMenu';

const COMPOSER_MENU_PATH = fileURLToPath(
  new URL('../frontend/src/features/composer/ComposerMenu.tsx', import.meta.url),
);

function readSource(path: string): string {
  return readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
}

const VIEWPORT: MenuViewport = { width: 1200, height: 800 };

function anchor(partial: Partial<MenuAnchorRect>): MenuAnchorRect {
  const left = partial.left ?? 200;
  const top = partial.top ?? 500;
  const width = partial.width ?? 160;
  const height = partial.height ?? 36;
  const right = partial.right ?? left + width;
  const bottom = partial.bottom ?? top + height;
  return { top, left, right, bottom, width };
}

describe('SW7 composer menu position stays inside the viewport', () => {
  it('keeps below placement within the viewport bottom and top edge', () => {
    const position = computeComposerMenuPosition({
      rect: anchor({ top: 100, bottom: 136 }),
      viewport: VIEWPORT,
      side: 'bottom',
      align: 'start',
    });
    expect(position.top).toBe(140);
    expect(position.maxHeight).toBe(VIEWPORT.height - 136 - 4 - 8);
    expect(position.left).toBe(200);
  });

  it('keeps above placement anchored to the trigger top with the gap', () => {
    const position = computeComposerMenuPosition({
      rect: anchor({ top: 600, bottom: 636 }),
      viewport: VIEWPORT,
      side: 'top',
      align: 'start',
    });
    expect(position.bottom).toBe(VIEWPORT.height - 600 + 4);
    expect(position.maxHeight).toBe(600 - 4 - 8);
    expect(position.top).toBeUndefined();
  });

  it('clamps horizontally for align=end and anchorWidth placements', () => {
    const end = computeComposerMenuPosition({
      rect: anchor({ left: 2000, right: 2160 }),
      viewport: VIEWPORT,
      side: 'bottom',
      align: 'end',
    });
    expect(end.right).toBe(8);
    expect(end.left).toBeUndefined();

    const matched = computeComposerMenuPosition({
      rect: anchor({ left: 1150, width: 200 }),
      viewport: VIEWPORT,
      side: 'bottom',
      align: 'start',
      anchorWidth: true,
    });
    expect(matched.left).toBe(VIEWPORT.width - 200 - 8);
    expect(matched.width).toBe(200);
  });

  it('never returns a maxHeight below the 120 floor', () => {
    const position = computeComposerMenuPosition({
      rect: anchor({ top: 780, bottom: 800 }),
      viewport: VIEWPORT,
      side: 'bottom',
      align: 'start',
    });
    expect(position.maxHeight).toBe(120);
  });
});

describe('sameMenuPosition avoids redundant position updates', () => {
  const base: MenuPosition = { top: 140, left: 200, maxHeight: 320 };

  it('treats equal coordinate snapshots as unchanged', () => {
    expect(sameMenuPosition(base, { ...base })).toBe(true);
    expect(sameMenuPosition(null, null)).toBe(true);
  });

  it('detects any changed coordinate or null transition', () => {
    expect(sameMenuPosition(base, { ...base, top: 141 })).toBe(false);
    expect(sameMenuPosition(base, { ...base, maxHeight: 300 })).toBe(false);
    expect(sameMenuPosition(base, { bottom: 140, left: 200, maxHeight: 320 })).toBe(false);
    expect(sameMenuPosition(null, base)).toBe(false);
    expect(sameMenuPosition(base, null)).toBe(false);
  });
});

describe('isTextEntryTarget guards text inputs from menu navigation keys', () => {
  const input = { tagName: 'INPUT' } as unknown as EventTarget;
  const textarea = { tagName: 'TEXTAREA' } as unknown as EventTarget;
  const editable = { tagName: 'DIV', isContentEditable: true } as unknown as EventTarget;
  const button = { tagName: 'BUTTON', isContentEditable: false } as unknown as EventTarget;

  it('recognises inputs, textareas and contenteditable elements', () => {
    expect(isTextEntryTarget(input)).toBe(true);
    expect(isTextEntryTarget(textarea)).toBe(true);
    expect(isTextEntryTarget(editable)).toBe(true);
  });

  it('ignores menu buttons, null and non-element targets', () => {
    expect(isTextEntryTarget(button)).toBe(false);
    expect(isTextEntryTarget(null)).toBe(false);
    expect(isTextEntryTarget({} as unknown as EventTarget)).toBe(false);
  });
});

describe('ComposerMenu positioning lifecycle source contract', () => {
  const source = readSource(COMPOSER_MENU_PATH);

  it('positions with useLayoutEffect and reuses the same callback on scroll/resize', () => {
    expect(source).toContain('useLayoutEffect(() => {');
    expect(source).toContain("window.addEventListener('resize', updatePosition)");
    expect(source).toContain("window.addEventListener('scroll', updatePosition, true)");
    expect(source).toContain("window.removeEventListener('scroll', updatePosition, true)");
    expect(source).toMatch(/setPosition\(\(previous\) => \(sameMenuPosition\(previous, next\) \? previous : next\)\)/);
  });

  it('only clears position on close and never repositions or remounts on child updates', () => {
    expect(source).toMatch(/if \(!open\) \{\s*setPosition\(null\);\s*return;\s*\}/);
    expect(source).toMatch(/\}, \[open, updatePosition\]\);/);
    expect(source).toMatch(/if \(!open\) return null;/);
    expect(source).not.toMatch(/scrollTop\s*=/);
    expect(source).not.toMatch(/key=\{/);
  });

  it('keeps the scroll container independent from the positioning layer', () => {
    expect(source).toContain('overflowY: \'auto\'');
    expect(source).toContain('overflow-y-auto overscroll-contain');
    expect(source).toMatch(/ref=\{menuRef\}[\s\S]*?data-composer-menu=""/);
  });

  it('keeps keyboard navigation and text-entry isolation in place', () => {
    expect(source).toContain("event.key === 'Escape'");
    expect(source).toContain("event.key === 'Home'");
    expect(source).toContain("event.key === 'End'");
    expect(source).toContain('isTextEntryTarget(event.target)');
    expect(source).toContain("['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)");
    expect(source).toContain('queryEnabledMenuItems(menuRef.current)');
  });
});
