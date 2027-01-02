import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const STYLE_PATH = fileURLToPath(new URL('../frontend/src/styles/sw7-layout.css', import.meta.url));
const MAIN_PATH = fileURLToPath(new URL('../frontend/src/main.tsx', import.meta.url));
const APP_PATH = fileURLToPath(new URL('../frontend/src/App.tsx', import.meta.url));
const ORIGINAL_DIR = fileURLToPath(new URL('../frontend/src/styles/original/', import.meta.url));

const css = existsSync(STYLE_PATH) ? readFileSync(STYLE_PATH, 'utf8').replace(/\r\n/g, '\n') : '';
const entry = (existsSync(MAIN_PATH) ? readFileSync(MAIN_PATH, 'utf8') : readFileSync(APP_PATH, 'utf8')).replace(
  /\r\n/g,
  '\n',
);

function ruleBlock(selector: string): string {
  const index = css.indexOf(selector);
  if (index < 0) return '';
  const open = css.indexOf('{', index);
  const close = css.indexOf('}', open);
  return open < 0 || close < 0 ? '' : css.slice(open + 1, close);
}

describe('SW7 layout wrap stylesheet', () => {
  it('exists and is imported after the original stylesheet entry', () => {
    expect(existsSync(STYLE_PATH)).toBe(true);
    const importLine = "import './styles/sw7-layout.css';";
    expect(entry).toContain(importLine);
    const originalIndex = entry.indexOf("import './styles/original/index.css';");
    if (originalIndex >= 0) {
      expect(entry.indexOf(importLine)).toBeGreaterThan(originalIndex);
    }
  });

  it('keeps the original stylesheets untouched', () => {
    expect(existsSync(`${ORIGINAL_DIR}index.css`)).toBe(true);
    expect(css).not.toContain('@layer utilities');
  });

  it('resets prose containers to normal word breaking', () => {
    const block = ruleBlock('[data-selection-boundary="conversation-transcript"],');
    expect(block).toContain('overflow-wrap: break-word');
    expect(block).toContain('word-break: normal');
    expect(block).toContain('line-break: auto');
    expect(block).toContain('white-space: normal');
    expect(css).toContain('[data-markdown-root]');
    expect(css).toContain('[data-markdown-compact]');
    expect(css).toContain('[data-user-message-bubble]');
    expect(css).toContain('[data-user-message-bubble] .prose');
  });

  it('overrides the prebuilt prose paragraph rule that split every glyph', () => {
    const originalProse = readFileSync(`${ORIGINAL_DIR}app-base.part8.css`, 'utf8');
    expect(originalProse).toContain('word-break: break-word');
    const block = ruleBlock('[data-selection-boundary="conversation-transcript"] .prose p,');
    expect(block).toContain('overflow-wrap: break-word');
    expect(block).toContain('word-break: normal');
    expect(block).toContain('line-break: auto');
  });

  it('allows long unbreakable tokens to wrap in assistant text only', () => {
    const block = ruleBlock('[data-role="assistant"] .prose a,');
    expect(block).toContain('overflow-wrap: anywhere');
    expect(block).toContain('word-break: normal');
    const userBlock = ruleBlock('[data-user-message-bubble] p,');
    expect(userBlock).toContain('overflow-wrap: break-word');
    expect(userBlock).not.toContain('anywhere');
  });

  it('protects code blocks and tool code views from prose wrapping', () => {
    const block = ruleBlock('.prose pre,\n.prose pre code,');
    expect(block).toContain('white-space: pre');
    expect(block).toContain('word-break: normal');
    expect(block).toContain('overflow-wrap: normal');
    expect(css).toContain('[data-testid="code-block"] pre');
    expect(css).toContain('[data-testid="tool-code-view"] pre code');
  });

  it('leaves the existing break-all utility rule intact in the original stylesheet', () => {
    const utilities = readFileSync(`${ORIGINAL_DIR}app-base.part3.css`, 'utf8').replace(/\r\n/g, '\n');
    expect(utilities).toContain('.break-all {\n  word-break: break-all\n}');
    expect(css).not.toContain('.break-all');
  });
});
