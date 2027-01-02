import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  LIBRARY_RENDER_BATCH,
  ensureLibraryOptionVisible,
  nextRenderLimit,
} from '../frontend/src/features/composer/LibraryMenu';

const LIBRARY_SOURCE = readFileSync(
  fileURLToPath(new URL('../frontend/src/features/composer/LibraryMenu.tsx', import.meta.url)),
  'utf8',
).replace(/\r\n/g, '\n');

const COMPOSER_SOURCE = readFileSync(
  fileURLToPath(new URL('../frontend/src/features/composer/MessageComposer.tsx', import.meta.url)),
  'utf8',
).replace(/\r\n/g, '\n');

describe('nextRenderLimit', () => {
  it('never shrinks the rendered batch for a given list', () => {
    const raised = nextRenderLimit(LIBRARY_RENDER_BATCH, LIBRARY_RENDER_BATCH + 10, 1000);
    expect(raised).toBe(LIBRARY_RENDER_BATCH * 2);
    expect(nextRenderLimit(raised, 5, 1000)).toBe(raised);
    expect(nextRenderLimit(raised, 3, 1000)).toBe(raised);
  });

  it('grows to the smallest batch that covers the active index and caps at item count', () => {
    expect(nextRenderLimit(LIBRARY_RENDER_BATCH, 0, 500)).toBe(LIBRARY_RENDER_BATCH);
    expect(nextRenderLimit(LIBRARY_RENDER_BATCH, 10, 50)).toBe(LIBRARY_RENDER_BATCH);
    expect(nextRenderLimit(LIBRARY_RENDER_BATCH, 400, 1000)).toBe(LIBRARY_RENDER_BATCH * 3);
  });
});

describe('ensureLibraryOptionVisible', () => {
  const listAt = (top: number, bottom: number, scrollTop = 100) => ({
    getBoundingClientRect: () => ({ top, bottom }),
    scrollTop,
  });

  it('does nothing when the option is already inside the viewport', () => {
    const option = { getBoundingClientRect: () => ({ top: 120, bottom: 150 }), scrollIntoView: () => undefined };
    const list = listAt(100, 200);
    ensureLibraryOptionVisible(list, option);
    expect(list.scrollTop).toBe(100);
  });

  it('uses nearest scrollIntoView only when the option is outside the viewport', () => {
    const calls: ScrollIntoViewOptions[] = [];
    const option = {
      getBoundingClientRect: () => ({ top: 190, bottom: 220 }),
      scrollIntoView: (options?: ScrollIntoViewOptions) => {
        calls.push(options ?? {});
      },
    };
    ensureLibraryOptionVisible(listAt(100, 200), option);
    expect(calls).toEqual([{ block: 'nearest' }]);
  });

  it('falls back to minimal scrollTop adjustment without scrollIntoView', () => {
    const aboveList = listAt(100, 200, 100);
    ensureLibraryOptionVisible(aboveList, { getBoundingClientRect: () => ({ top: 80, bottom: 110 }) });
    expect(aboveList.scrollTop).toBe(80);

    const belowList = listAt(100, 200, 100);
    ensureLibraryOptionVisible(belowList, { getBoundingClientRect: () => ({ top: 190, bottom: 220 }) });
    expect(belowList.scrollTop).toBe(120);
  });
});

describe('LibraryMenu scroll stability source contract', () => {
  it('resets renderLimit and scroll position only when opened or the filter key changes', () => {
    const resetEffect = LIBRARY_SOURCE.match(/useEffect\(\(\) => \{\s*if \(!open\) return;[\s\S]*?\}, \[([^\]]*)\]\);/);
    expect(resetEffect).not.toBeNull();
    expect(resetEffect![1]).toBe('open, resetKey');
    expect(resetEffect![0]).toContain('setRenderLimit(LIBRARY_RENDER_BATCH)');
    expect(resetEffect![0]).toContain('scrollTop = 0');
  });

  it('only grows renderLimit and never resets it from items identity changes', () => {
    expect(LIBRARY_SOURCE).not.toMatch(/setRenderLimit\(LIBRARY_RENDER_BATCH\)\);\s*\}, \[open, items\]/);
    expect(LIBRARY_SOURCE).toContain('nextRenderLimit(current, activeIndex, items.length)');
  });

  it('scrolls to the active option only for keyboard navigation', () => {
    const navEffect = LIBRARY_SOURCE.match(/if \(!keyboardScrollRef\.current\) return;[\s\S]*?\}, \[([^\]]*)\]\);/);
    expect(navEffect).not.toBeNull();
    expect(navEffect![0]).toContain('ensureLibraryOptionVisible(list, option)');
    expect(navEffect![1]).not.toContain('position');
    expect(navEffect![1]).not.toContain('renderLimit');
    expect(LIBRARY_SOURCE).not.toMatch(/list\.scrollTop\s*=(?!=)/);
    const keyHandler = LIBRARY_SOURCE.match(/if \(event\.key === 'ArrowDown' \|\| event\.key === 'ArrowUp'\) \{[\s\S]*?return;\s*\}/);
    expect(keyHandler).not.toBeNull();
    expect(keyHandler![0]).toContain('keyboardScrollRef.current = true');
    expect(LIBRARY_SOURCE).toContain('keyboardScrollRef.current = false');
  });

  it('keeps position out of the list scroll effect and merges scrollbar updates in rAF', () => {
    expect(LIBRARY_SOURCE).toContain('list.contains(target)');
    expect(LIBRARY_SOURCE).toContain('samePosition(previous, next) ? previous : next');
    expect(LIBRARY_SOURCE).toContain('requestAnimationFrame(() => {');
    expect(LIBRARY_SOURCE).toContain('thumbFrameRef.current = requestAnimationFrame');
    expect(LIBRARY_SOURCE).toContain('observer?.observe(list)');
  });

  it('extends renderLimit when scrolling near the bottom without moving scrollTop', () => {
    const scrollHandler = LIBRARY_SOURCE.match(/const handleScroll = \(\) => \{[\s\S]*?\};/);
    expect(scrollHandler).not.toBeNull();
    expect(scrollHandler![0]).toContain('scheduleScrollbar()');
    expect(scrollHandler![0]).toContain('setRenderLimit');
    expect(scrollHandler![0]).not.toMatch(/scrollTop\s*=/);
  });
});

describe('MessageComposer library memoization contract', () => {
  it('keeps libraryItems memoized without depending on selection or scroll state', () => {
    const memo = COMPOSER_SOURCE.match(/const libraryItems = useMemo<MentionCandidate\[\]>\(\s*\(\) =>[\s\S]*?\[([^\]]*)\],\s*\);/);
    expect(memo).not.toBeNull();
    expect(memo![1]).toBe('libraryActive, libraryTrigger, mentionCandidates');
    expect(memo![1]).not.toContain('activeIndex');
    expect(memo![1]).not.toContain('open');
    expect(COMPOSER_SOURCE).toMatch(/const libraryItems = useMemo<MentionCandidate\[\]>\([\s\S]*?filterMentionItems\(mentionCandidates, libraryTrigger \? libraryTrigger\.query : ''\)/);
  });

  it('derives a filter resetKey and passes it to the shared Library menu', () => {
    expect(COMPOSER_SOURCE).toContain('const libraryResetKey = libraryActive ?');
    expect(COMPOSER_SOURCE).toMatch(/<SharedLibraryMenu[\s\S]*?resetKey=\{libraryResetKey\}/);
    expect(COMPOSER_SOURCE).toMatch(/interface LibraryMenuComponentProps \{[\s\S]*?resetKey\?: string;/);
  });
});
