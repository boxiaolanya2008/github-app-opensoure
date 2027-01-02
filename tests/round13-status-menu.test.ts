import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConversationStatusBar } from '../frontend/src/features/conversation/ConversationStatusBar';
import type { ComposerModelOption } from '../frontend/src/features/composer/types';

const STATUS_BAR_PATH = fileURLToPath(
  new URL('../frontend/src/features/conversation/ConversationStatusBar.tsx', import.meta.url),
);

function readSource(): string {
  return readFileSync(STATUS_BAR_PATH, 'utf8').replace(/\r\n/g, '\n');
}

function extractConst(source: string, name: string): string {
  const match = source.match(new RegExp(`const ${name}[^=]*=[\\s\\S]*?;\\n`));
  return match?.[0] ?? '';
}

const MODELS: ComposerModelOption[] = [
  { id: 'deepseek-v4', label: 'deepseek-v4.1-flash-1214', providerName: 'DeepSeek' },
  { id: 'gpt-5', label: 'GPT-5', providerName: 'OpenAI', isDefault: true },
];

function renderStatusBar(extra: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(
    createElement(ConversationStatusBar, {
      status: 'idle',
      sessionId: 'session-1',
      selectedModelId: 'deepseek-v4',
      models: MODELS,
      reasoningEffort: 'high',
      contextWindow: 200000,
      mode: 'interactive',
      onSelectModel: () => undefined,
      onSelectEffort: () => undefined,
      onSelectContextWindow: () => undefined,
      onModeChange: () => undefined,
      ...extra,
    }),
  );
}

describe('R13-01 status bar ghost triggers', () => {
  const source = readSource();

  it('defines a borderless, transparent trigger class', () => {
    const ghost = extractConst(source, 'GHOST_BUTTON_CLASS');
    expect(ghost).not.toBe('');
    expect(ghost).not.toContain('border');
    expect(ghost).not.toContain('bg-default');
    expect(ghost).toContain('hover:bg-control-transparent-hover');
    expect(ghost).toContain('hover:text-default');
    expect(ghost).toContain('focus-visible:outline');
  });

  it('uses the ghost class for the model and mode triggers only', () => {
    expect(source).toMatch(/data-testid="conversation-status-model-button"[\s\S]*?className=\{GHOST_BUTTON_CLASS\}/);
    expect(source).toMatch(/data-testid="conversation-status-mode"[\s\S]*?className=\{GHOST_BUTTON_CLASS\}/);
    expect(source).not.toContain('conversation-status-stop');
  });

  it('renders ghost model and mode buttons with chevrons and no pill chrome', () => {
    const html = renderStatusBar();
    const modelButton = html.match(/<button[^>]*data-testid="conversation-status-model-button"[^>]*>[\s\S]*?<\/button>/);
    const modeButton = html.match(/<button[^>]*data-testid="conversation-status-mode"[^>]*>[\s\S]*?<\/button>/);
    for (const button of [modelButton, modeButton]) {
      expect(button).not.toBeNull();
      const markup = button?.[0] ?? '';
      expect(markup).not.toContain('bg-default');
      expect(markup).not.toMatch(/\bborder\b/);
      expect(markup).toMatch(/<svg[\s\S]*?<path/);
      expect(markup).toMatch(/class="[^"]*focus-visible:outline/);
    }
    expect(modelButton?.[0]).toContain('deepseek-v4.1-flash-1214');
    expect(modeButton?.[0]).toContain('Interactive');
    expect(html).toContain('data-testid="status-context-ring"');
  });
});

describe('R13-01 menu anchoring without floating', () => {
  const source = readSource();

  it('anchors the primary panel and positions submenus absolutely beside it', () => {
    expect(source).toMatch(/const MENU_CONTAINER_CLASS = 'absolute bottom-full right-0 z-overlay mb-2';/);
    expect(source).not.toMatch(/const MENU_CONTAINER_CLASS = '[^']*\bflex\b/);
    expect(source).not.toMatch(/const MENU_CONTAINER_CLASS = '[^']*\bitems-start\b/);
    expect(source).not.toContain("style={{ flexDirection: 'row-reverse' }}");
    expect(source).toMatch(/const MENU_ANCHOR_CLASS = 'relative';/);
    expect(source).toMatch(/const SUBMENU_POSITION_CLASS = 'absolute top-0 right-full z-overlay mr-1';/);
    expect(source).toContain('<div className={MENU_ANCHOR_CLASS}>');
    expect(source).toMatch(/className=\{`\$\{MENU_PANEL_CLASS\} \$\{SUBMENU_POSITION_CLASS\}`\}/);
  });

  it('keeps hover switching, close delay, keyboard and outside-click dismissal', () => {
    expect(source).toContain('const SUBMENU_HOVER_CLOSE_DELAY_MS = 150;');
    expect(source).toContain('onMouseEnter={cancelSubmenuClose}');
    expect(source).toContain('onMouseLeave={scheduleSubmenuClose}');
    expect(source).toContain("onMouseEnter={() => openSubmenuOnHover('model')}");
    expect(source).toContain("onMouseEnter={() => openSubmenuOnHover('effort')}");
    expect(source).toContain("onMouseEnter={() => openSubmenuOnHover('context')}");
    expect(source).toContain("if (event.key === 'Escape')");
    expect(source).toContain("document.addEventListener('mousedown', handlePointerDown)");
    expect(source).toContain('handlePrimaryMenuKeyDown');
    expect(source).toContain('handleSubmenuKeyDown');
  });
});

describe('R13-01 compact menu sizing', () => {
  const source = readSource();

  it('shrinks the primary and submenu panels', () => {
    expect(source).toContain("const MENU_PANEL_STYLE: CSSProperties = { width: 280, maxWidth: 'calc(100vw - 16px)', borderRadius: 12 };");
    expect(source).toContain("const SUBMENU_PANEL_STYLE: CSSProperties = { width: 280, maxWidth: 'calc(100vw - 16px)', borderRadius: 12 };");
    expect(source).toMatch(/const SUBMENU_COMPACT_PANEL_STYLE: CSSProperties = \{[\s\S]*?width: 'max-content'[\s\S]*?\};/);
    expect(source).not.toMatch(/const MENU_PANEL_STYLE[^;]*width: 430/);
    expect(source).not.toMatch(/const SUBMENU_PANEL_STYLE[^;]*width: 360/);
    expect(source).toContain("const PRIMARY_LIST_STYLE: CSSProperties = { padding: '4px', gap: 2 };");
    expect(source).toContain("const SUBMENU_LIST_STYLE: CSSProperties = { padding: '2px' };");
    const row = extractConst(source, 'MENU_ROW_STYLE');
    expect(row).toContain('minHeight: 26');
    expect(row).toContain('fontSize: 12');
    expect(row).not.toContain('minHeight: 44');
  });

  it('lets ModeMenuPanel own its width while keeping the 20px inset', () => {
    expect(source).toMatch(/const MODE_PANEL_STYLE: CSSProperties = \{ maxWidth: 'calc\(100vw - 16px\)', borderRadius: MODE_MENU_RADIUS \};/);
    expect(source).not.toMatch(/const MODE_PANEL_STYLE[^;]*width: 430/);
    expect(source).toContain('MODE_MENU_RADIUS');
    expect(source).not.toMatch(/const MODE_PANEL_STYLE[^;]*borderRadius: 16/);
    expect(source).toContain("const MODE_PANEL_INSET_STYLE: CSSProperties = { padding: '8px 6px' };");
  });

  it('keeps primary menu testids and chevron affordance', () => {
    for (const testId of ['conversation-status-menu', 'conversation-status-model-menu', 'conversation-status-menu-model', 'conversation-status-menu-effort', 'conversation-status-menu-context']) {
      expect(source).toContain(`data-testid="${testId}"`);
    }
    expect(source).toContain('<ChevronRightGlyph />');
    expect(source).toMatch(/const SEARCH_INPUT_CLASS =\s*\n?\s*'h-7 /);
  });
});
