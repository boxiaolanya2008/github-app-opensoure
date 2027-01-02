import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SCROLL_BOTTOM_THRESHOLD,
  canAutoFollow,
  computeConversationScrollState,
} from '@/features/conversation/useConversationScroll';

const ROOT = path.resolve(__dirname, '..');
const HOOK_PATH = path.join(ROOT, 'frontend/src/features/conversation/useConversationScroll.ts');
const PAGE_PATH = path.join(ROOT, 'frontend/src/pages/ChatDetailPage.tsx');

const hookSource = fs.readFileSync(HOOK_PATH, 'utf8');
const pageSource = fs.readFileSync(PAGE_PATH, 'utf8');

describe('computeConversationScrollState', () => {
  it('reports at bottom when the viewport ends at the bottom edge', () => {
    expect(computeConversationScrollState({ scrollTop: 900, scrollHeight: 1000, clientHeight: 100 })).toEqual({
      atBottom: true,
      distanceFromBottom: 0,
      showScrollToBottom: false,
    });
  });

  it('uses a 48px threshold for at-bottom detection', () => {
    expect(SCROLL_BOTTOM_THRESHOLD).toBe(48);
    const boundary = computeConversationScrollState({ scrollTop: 852, scrollHeight: 1000, clientHeight: 100 });
    expect(boundary.distanceFromBottom).toBe(48);
    expect(boundary.atBottom).toBe(true);
    expect(boundary.showScrollToBottom).toBe(false);
  });

  it('shows the scroll-to-bottom button once scrolled beyond the threshold', () => {
    const state = computeConversationScrollState({ scrollTop: 851, scrollHeight: 1000, clientHeight: 100 });
    expect(state.distanceFromBottom).toBe(49);
    expect(state.atBottom).toBe(false);
    expect(state.showScrollToBottom).toBe(true);
  });

  it('clamps negative distance when content is shorter than the viewport', () => {
    const state = computeConversationScrollState({ scrollTop: 0, scrollHeight: 40, clientHeight: 100 });
    expect(state.distanceFromBottom).toBe(0);
    expect(state.atBottom).toBe(true);
  });
});

describe('canAutoFollow', () => {
  it('only follows when at the bottom and the user has not scrolled away', () => {
    expect(canAutoFollow({ atBottom: true, userScrolledAway: false })).toBe(true);
    expect(canAutoFollow({ atBottom: true, userScrolledAway: true })).toBe(false);
    expect(canAutoFollow({ atBottom: false, userScrolledAway: false })).toBe(false);
    expect(canAutoFollow({ atBottom: false, userScrolledAway: true })).toBe(false);
  });
});

describe('useConversationScroll source contract', () => {
  it('exports the scroll hook, pure helpers, and threshold', () => {
    expect(hookSource).toMatch(/export const SCROLL_BOTTOM_THRESHOLD = 48;/);
    expect(hookSource).toMatch(/export function computeConversationScrollState/);
    expect(hookSource).toMatch(/export function canAutoFollow/);
    expect(hookSource).toMatch(/export function useConversationScroll/);
  });

  it('guards observer-driven auto-follow with canAutoFollow', () => {
    expect(hookSource).toMatch(/if \(!canAutoFollow\(\{ atBottom: atBottomRef\.current, userScrolledAway: userScrolledAwayRef\.current \}\)\) return;/);
    expect(hookSource).toMatch(/new ResizeObserver/);
    expect(hookSource).toMatch(/new MutationObserver/);
    expect(hookSource).toMatch(/overflow|scrollTop = element\.scrollHeight/);
  });

  it('tracks upward wheel input and resets once per session change', () => {
    expect(hookSource).toMatch(/event\.deltaY < 0/);
    expect(hookSource).toMatch(/userScrolledAwayRef\.current = true/);
    expect(hookSource).toMatch(/lastSessionRef\.current === sessionId/);
  });

  it('returns the scroll ref, bottom flag, visibility flag, and handlers', () => {
    for (const key of ['scrollRef', 'atBottomRef', 'showScrollToBottom', 'scrollToBottom', 'handleScroll', 'handleWheel']) {
      expect(hookSource).toMatch(new RegExp(`\\b${key}\\b`));
    }
  });
});

describe('ChatDetailPage scroll and status bar contract', () => {
  it('uses the shared scroll hook and wires scroll and wheel handlers', () => {
    expect(pageSource).toMatch(/useConversationScroll\(\{ sessionId, contentRef: transcriptRef \}\)/);
    expect(pageSource).toMatch(/onScroll=\{handleScroll\}/);
    expect(pageSource).toMatch(/onWheel=\{handleWheel\}/);
    expect(pageSource).toMatch(/overflowAnchor: 'none'/);
  });

  it('keeps the scroll container stable across scroll button visibility changes', () => {
    expect(pageSource).not.toMatch(/key=\{showScrollToBottom\}/);
    expect(pageSource).not.toMatch(/<div[^>]*data-testid="conversation-body"[^>]*key=/);
  });

  it('does not re-pin on messages or composer height unless auto-follow allows it', () => {
    expect(pageSource).toMatch(/useEffect\(\(\) => \{\s*autoFollow\(\);\s*\}, \[messages, composerHeight, autoFollow\]\);/);
    expect(pageSource).not.toMatch(/distanceFromBottom < 48/);
  });

  it('renders the floating scroll-to-bottom button with the original styling', () => {
    expect(pageSource).toMatch(/showScrollToBottom \? \(/);
    expect(pageSource).toMatch(/aria-label="Scroll to bottom"/);
    expect(pageSource).toMatch(/onClick=\{\(\) => scrollToBottom\('smooth'\)\}/);
    expect(pageSource).toMatch(/size-8[^"]*rounded-full[^"]*border[^"]*border-muted[^"]*bg-default[^"]*shadow-small/);
    expect(pageSource).toMatch(/bottom: composerHeight \+ COMPOSER_BUTTON_GAP/);
  });

  it('never renders the raw session UUID or a "/No model" status label', () => {
    expect(pageSource).not.toMatch(/\{sessionId\}\/\{modelLabel\}/);
    expect(pageSource).not.toMatch(/\{sessionId\}\//);
    expect(pageSource).not.toMatch(/'No model'|"No model"/);
  });

  it('mounts ConversationStatusBar with session, mode, model, and callbacks', () => {
    expect(pageSource).toMatch(/import \{ ConversationStatusBar, ConversationTimeline \} from '@\/features\/conversation';/);
    expect(pageSource).toMatch(/<ConversationStatusBar\b/);
    expect(pageSource).toMatch(/sessionId=\{sessionId\}/);
    expect(pageSource).toMatch(/sessionTitle=\{session\?\.title\}/);
    expect(pageSource).toMatch(/mode=\{mode\}/);
    expect(pageSource).toMatch(/selectedModelId=\{selectedModelId\}/);
    expect(pageSource).toMatch(/running=\{running\}/);
    expect(pageSource).toMatch(/onSelectModel=\{handleSelectModel\}/);
    expect(pageSource).toMatch(/onOpenModelSettings=\{handleOpenModelSettings\}/);
    expect(pageSource).toMatch(/onStop=\{handleStop\}/);
    expect(pageSource).toMatch(/onRetry=\{handleRetry\}/);
  });

  it('keeps a selectable model state used by sendMessage', () => {
    expect(pageSource).toMatch(/const \[selectedModelId, setSelectedModelId\] = useState<string \| undefined>\(derivedModelId\)/);
    expect(pageSource).toMatch(/onModelChange=\{handleSelectModel\}/);
    expect(pageSource).toMatch(/modelId: selectedModelId/);
  });
});
