import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MarkdownLite, normalizeMarkdownSource } from '../frontend/src/features/conversation/MarkdownLite';
import {
  advanceSmoothLength,
  prefersReducedMotion,
  safeBoundary,
} from '../frontend/src/features/conversation/useSmoothStream';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function readSource(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), 'utf8').replace(/\r\n/g, '\n');
}

const LONG_MARKDOWN = Array.from({ length: 120 }, (_, index) => [
  `## Section ${index + 1}`,
  '',
  `Paragraph ${index + 1} with **bold inside text**, \`inline code\`, and a [link](https://example.com/${index + 1}).`,
  '',
  ...(index % 3 === 0
    ? ['```ts', `const value${index} = ${index};`, 'console.log(value);', '```', '']
    : []),
  ...(index === 0
    ? ['| A | B |', '| --- | :-: |', '| 1 | 2 |', '']
    : []),
  ...(index === 1 ? ['- [x] done task', '- [ ] open task', ''] : []),
].join('\n')).join('\n');

describe('MarkdownLite parsing cache and streaming behavior', () => {
  it('produces identical markup across repeated renders of the same source', () => {
    const first = renderToStaticMarkup(createElement(MarkdownLite, { text: LONG_MARKDOWN }));
    const second = renderToStaticMarkup(createElement(MarkdownLite, { text: LONG_MARKDOWN }));
    expect(second).toBe(first);
    expect(first).toContain('data-testid="code-block"');
    expect(first).toContain('data-testid="code-block-toolbar"');
    expect(first).toContain('<table>');
    expect(first).toContain('contains-task-list');
    expect(first).toContain('href="https://example.com/1"');
    expect(first).toContain('target="_blank"');
    expect(first).toContain('rel="noopener noreferrer"');
  });

  it('drops unsafe link and image targets while keeping safe ones', () => {
    const html = renderToStaticMarkup(
      createElement(MarkdownLite, {
        text: 'bad [x](javascript:alert(1)) and ![y](data:text/html,boom) and [ok](https://example.com)',
      }),
    );
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('data:text/html');
    expect(html).toContain('href="https://example.com"');
  });

  it('renders line numbers and collapsed long code blocks without changing testids', () => {
    const source = ['```ts', ...Array.from({ length: 40 }, (_, i) => `line(${i + 1});`), '```'].join('\n');
    const html = renderToStaticMarkup(
      createElement(MarkdownLite, { text: source, showLineNumbers: true, collapsibleCode: true }),
    );
    expect(html).toContain('data-testid="code-block-line-numbers"');
    expect(html).toContain('Show more');
    expect(html).not.toContain('Show less');
  });

  it('appends only the streaming cursor when streaming is enabled', () => {
    const plain = renderToStaticMarkup(createElement(MarkdownLite, { text: 'hello **world**' }));
    const streaming = renderToStaticMarkup(createElement(MarkdownLite, { text: 'hello **world**', streaming: true }));
    expect(streaming).toContain('data-streaming-cursor');
    expect(streaming.replace(/<span data-streaming-cursor[\s\S]*?<\/span>/, '')).toBe(plain);
  });

  it('keeps normalized output stable through repeated normalization', () => {
    const raw = LONG_MARKDOWN;
    const normalized = normalizeMarkdownSource(raw);
    expect(normalizeMarkdownSource(normalized)).toBe(normalized);
    expect(normalizeMarkdownSource('a\n\n\n\nb')).toBe('a\n\nb');
  });

  it('memoizes parse results by source with a bounded cache', () => {
    const source = readSource('frontend/src/features/conversation/MarkdownLite.tsx');
    expect(source).toContain('PARSE_CACHE_LIMIT');
    expect(source).toContain('SOURCE_CACHE_LIMIT');
    expect(source).toContain('parseCached');
    expect(source).toContain('normalizeCached');
    expect(source).toContain('memo(function CodeBlockView');
    expect(source).toContain('memo(function TableBlock');
    expect(source).toMatch(/cache\.size > limit/);
    expect(source).toMatch(/blockRenderCache = new WeakMap/);
  });

  it('renders unchanged blocks from previous parsed nodes when text grows', () => {
    const prefix = '# Title\n\nfirst paragraph\n\nsecond paragraph';
    const shorter = renderToStaticMarkup(createElement(MarkdownLite, { text: prefix }));
    const longer = renderToStaticMarkup(createElement(MarkdownLite, { text: `${prefix}\n\nthird paragraph` }));
    expect(shorter).toContain('<h1>Title</h1>');
    expect(longer).toContain('<h1>Title</h1>');
    expect(longer).toContain('<p>third paragraph</p>');
    expect(longer).toContain('<p>first paragraph</p>');
  });

  it('keeps the cache bounded when rendering many distinct sources', () => {
    for (let i = 0; i < 100; i += 1) {
      renderToStaticMarkup(createElement(MarkdownLite, { text: `unique paragraph ${i} **bold ${i}**` }));
    }
    const source = readSource('frontend/src/features/conversation/MarkdownLite.tsx');
    const limitMatch = /PARSE_CACHE_LIMIT = (\d+)/.exec(source);
    expect(limitMatch).not.toBeNull();
    expect(Number(limitMatch?.[1])).toBeLessThan(100);
  });
});

describe('useSmoothStream helpers', () => {
  it('advances monotonically toward the target without overshooting', () => {
    let current = 0;
    for (let i = 0; i < 200 && current < 500; i += 1) {
      const next = advanceSmoothLength(current, 500, 16);
      expect(next).toBeGreaterThan(current);
      expect(next).toBeLessThanOrEqual(500);
      current = next;
    }
    expect(current).toBe(500);
    expect(advanceSmoothLength(500, 500, 16)).toBe(500);
    expect(advanceSmoothLength(100, 40, 16)).toBe(40);
  });

  it('handles invalid elapsed values and tiny backlogs', () => {
    expect(advanceSmoothLength(0, 1, Number.NaN)).toBe(1);
    expect(advanceSmoothLength(0, 5, Number.POSITIVE_INFINITY)).toBe(1);
    expect(advanceSmoothLength(0, 5, -100)).toBe(1);
  });

  it('keeps surrogate pairs intact at slice boundaries', () => {
    const emoji = 'a😀b';
    expect(safeBoundary(emoji, 2)).toBe(1);
    expect(safeBoundary(emoji, 1)).toBe(1);
    expect(safeBoundary(emoji, 3)).toBe(3);
    expect(safeBoundary(emoji, 0)).toBe(0);
    expect(safeBoundary(emoji, 99)).toBe(emoji.length);
  });

  it('returns a boolean for reduced motion in the node environment', () => {
    expect(typeof prefersReducedMotion()).toBe('boolean');
  });

  it('schedules at most one rAF loop and converges to the full text after streaming ends', () => {
    const source = readSource('frontend/src/features/conversation/useSmoothStream.ts');
    expect(source).toMatch(/requestAnimationFrame\(onFrame\)/);
    expect(source).toContain('if (rafRef.current !== null) return;');
    expect(source).toContain('if (!streaming) return content;');
    expect(source).toMatch(/if \(!streaming\) \{\s*snap\(content\.length\)/);
  });
});
