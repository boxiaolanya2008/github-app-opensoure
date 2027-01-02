import { Fragment, memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { formatLanguage, writeClipboard } from '@/features/markdown/CodeBlock';
import { MathExpression } from '@/features/markdown/math';
import {
  inlinePlainText,
  parseMarkdown,
  type BlockNode,
  type InlineNode,
  type ListItemNode,
  type TableAlign,
} from '@/features/markdown/parser';

const UNSAFE_SCHEME_RE = /^(?:javascript|vbscript|file):/i;
const DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp|avif);/i;

function sanitizeHref(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const compact = trimmed.replace(/[\u0000-\u0020]/g, '');
  if (UNSAFE_SCHEME_RE.test(compact)) return undefined;
  if (/^data:/i.test(compact)) return undefined;
  return trimmed;
}

function sanitizeImageSrc(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const compact = trimmed.replace(/[\u0000-\u0020]/g, '');
  if (UNSAFE_SCHEME_RE.test(compact)) return undefined;
  if (/^data:/i.test(compact) && !DATA_IMAGE_RE.test(trimmed)) return undefined;
  return trimmed;
}

function isExternalHref(href: string): boolean {
  return /^(?:https?:)?\/\//i.test(href) || /^mailto:/i.test(href);
}

const FENCE_LINE_RE = /^\s{0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE_RE = /^\s{0,3}(`{3,}|~{3,})\s*$/;

const SOURCE_CACHE_LIMIT = 64;
const PARSE_CACHE_LIMIT = 48;
const sourceCache = new Map<string, string>();
const blockCache = new Map<string, BlockNode[]>();

function cacheGet<T>(cache: Map<string, T>, key: string): T | undefined {
  const hit = cache.get(key);
  if (hit === undefined) return undefined;
  cache.delete(key);
  cache.set(key, hit);
  return hit;
}

function cacheSet<T>(cache: Map<string, T>, key: string, value: T, limit: number): void {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > limit) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function normalizeCached(raw: string): string {
  const hit = cacheGet(sourceCache, raw);
  if (hit !== undefined) return hit;
  const normalized = normalizeMarkdownSource(raw);
  cacheSet(sourceCache, raw, normalized, SOURCE_CACHE_LIMIT);
  return normalized;
}

function parseCached(source: string): BlockNode[] {
  const hit = cacheGet(blockCache, source);
  if (hit !== undefined) return hit;
  const blocks = parseMarkdown(source);
  cacheSet(blockCache, source, blocks, PARSE_CACHE_LIMIT);
  return blocks;
}

export function normalizeMarkdownSource(raw: string): string {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  const output: string[] = [];
  let fence: { char: string; length: number } | null = null;
  let pendingBlank = false;
  for (const line of lines) {
    if (fence) {
      output.push(line);
      const close = FENCE_CLOSE_RE.exec(line);
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) fence = null;
      continue;
    }
    const open = FENCE_LINE_RE.exec(line);
    if (open) {
      if (pendingBlank && output.length > 0) output.push('');
      pendingBlank = false;
      output.push(line);
      fence = { char: open[1][0], length: open[1].length };
      continue;
    }
    if (line.trim() === '') {
      pendingBlank = true;
      continue;
    }
    if (pendingBlank && output.length > 0) output.push('');
    pendingBlank = false;
    output.push(line.replace(/[ \t]+$/, ''));
  }
  return output.join('\n');
}

function renderTextWithBreaks(text: string, keyPrefix: string): ReactNode[] {
  const lines = text.replace(/\n{2,}/g, '\n').replace(/\n+$/, '').split('\n');
  const nodes: ReactNode[] = [];
  lines.forEach((line, lineIndex) => {
    if (lineIndex > 0) nodes.push(<br key={`${keyPrefix}-br-${lineIndex}`} />);
    if (line.length > 0) nodes.push(<Fragment key={`${keyPrefix}-t-${lineIndex}`}>{line}</Fragment>);
  });
  return nodes;
}

function hasRenderableInline(nodes: InlineNode[]): boolean {
  return nodes.some((node) => {
    switch (node.type) {
      case 'text':
        return node.text.trim().length > 0;
      case 'image':
      case 'math':
      case 'code':
      case 'link':
      case 'break':
        return true;
      case 'strong':
      case 'emphasis':
      case 'delete':
        return hasRenderableInline(node.children);
    }
  });
}

function renderInline(nodes: InlineNode[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{renderTextWithBreaks(node.text, key)}</Fragment>;
      case 'strong':
        return <strong key={key}>{renderInline(node.children, `${key}-s`)}</strong>;
      case 'emphasis':
        return <em key={key}>{renderInline(node.children, `${key}-e`)}</em>;
      case 'delete':
        return <del key={key}>{renderInline(node.children, `${key}-d`)}</del>;
      case 'code':
        return (
          <code
            key={key}
            className="not-prose rounded-compact bg-[var(--inline-code-background,var(--background-color-muted))] px-1 py-0.5 text-code-inline text-default"
          >
            {node.text}
          </code>
        );
      case 'link': {
        const href = sanitizeHref(node.href);
        const children = renderInline(node.children, `${key}-l`);
        if (!href) return <span key={key}>{children}</span>;
        const external = isExternalHref(href);
        return (
          <a
            key={key}
            href={href}
            title={node.title}
            data-selectable="true"
            target={external ? '_blank' : undefined}
            rel={external ? 'noopener noreferrer' : undefined}
            className="text-accent hover:underline !cursor-pointer select-text"
          >
            {children}
          </a>
        );
      }
      case 'image': {
        const src = sanitizeImageSrc(node.src);
        if (!src) return <span key={key}>{node.alt}</span>;
        return (
          <img
            key={key}
            src={src}
            alt={node.alt}
            title={node.title}
            loading="lazy"
            className="inline max-h-96 max-w-full rounded-medium transition-opacity"
          />
        );
      }
      case 'break':
        return <br key={key} />;
      case 'math':
        return <MathExpression key={key} expression={node.text} display={node.display} />;
    }
  });
}

function CopyIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M3.5 10.5V4a1.5 1.5 0 0 1 1.5-1.5h5.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const CODE_SIZE_CLASS = 'text-code-block leading-code-block';
const COLLAPSIBLE_LINE_LIMIT = 24;

const CodeBlockView = memo(function CodeBlockView({
  code,
  language,
  showLineNumbers = false,
  collapsible = false,
}: {
  code: string;
  language?: string;
  showLineNumbers?: boolean;
  collapsible?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const normalized = code.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const lineCount = normalized.endsWith('\n') ? lines.length - 1 : lines.length;
  const effectiveLanguage = language ?? 'plaintext';
  const displayLanguage = formatLanguage(effectiveLanguage);
  const copyLabel = `Copy ${displayLanguage} code`;
  const collapseCandidate = collapsible && lineCount > COLLAPSIBLE_LINE_LIMIT;

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  useEffect(() => {
    const scroller = scrollRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    const measure = () => setOverflowing(scroller.scrollWidth > scroller.clientWidth + 1);
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(content);
    return () => observer.disconnect();
  }, [normalized, showLineNumbers]);

  const handleCopy = async () => {
    const ok = await writeClipboard(code);
    if (!ok) return;
    setCopied(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1500);
  };

  const codeElement = (
    <pre className={`m-0 font-mono ${CODE_SIZE_CLASS}`}>
      <code className={`language-${effectiveLanguage}`}>{normalized}</code>
    </pre>
  );

  return (
    <div
      className="group relative my-4 overflow-hidden rounded-medium border border-muted bg-muted"
      data-component="code-block"
      data-testid="code-block"
      dir="ltr"
    >
      <div className="flex items-center justify-between gap-2 pt-2 pr-2 pl-4" data-testid="code-block-toolbar">
        <div
          className="text-body-small leading-[round(var(--text-body-small)*var(--leading-body-small),1px)] text-muted"
          data-code-block-language=""
          data-selectable="true"
        >
          {displayLanguage}
        </div>
        <div
          className="pointer-events-none opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"
          data-testid="code-block-copy-action"
        >
          <button
            type="button"
            aria-label={copyLabel}
            title={copied ? 'Copied' : copyLabel}
            data-copied={copied || undefined}
            onClick={handleCopy}
            className="inline-flex size-6 items-center justify-center rounded-small text-muted hover:bg-button-invisible-hover hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </button>
        </div>
      </div>
      <div
        ref={scrollRef}
        tabIndex={overflowing ? 0 : undefined}
        role={overflowing ? 'group' : undefined}
        aria-label={overflowing ? `${displayLanguage} code` : undefined}
        data-selectable="true"
        data-testid="code-block-scroll"
        className={`overflow-x-auto p-4 pt-2 outline-none${overflowing ? ' focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-default' : ''}${collapseCandidate && !expanded ? ' max-h-96 overflow-y-hidden' : ''}`}
      >
        <div ref={contentRef} className={`flex w-fit min-w-full${showLineNumbers ? ' relative isolate' : ''}`}>
          {showLineNumbers ? (
            <div
              className={`mr-4 shrink-0 cursor-default text-right text-muted select-none font-mono whitespace-pre ${CODE_SIZE_CLASS}`}
              data-testid="code-block-line-numbers"
              aria-hidden="true"
            >
              {Array.from({ length: Math.max(1, lineCount) }, (_, index) => (
                <div key={index}>{index + 1}</div>
              ))}
            </div>
          ) : null}
          {codeElement}
        </div>
      </div>
      {collapseCandidate ? (
        <div className="flex justify-center border-t border-muted py-1">
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="rounded-small px-2 py-0.5 text-body-small text-muted hover:text-default focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-default"
          >
            {expanded ? 'Show less' : 'Show more'}
          </button>
        </div>
      ) : null}
    </div>
  );
});

function AlertIcon({ type }: { type: string }) {
  if (type === 'TIP') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 1.75a4.25 4.25 0 0 0-2.6 7.61c.36.28.6.7.6 1.16v.23h4v-.23c0-.46.24-.88.6-1.16A4.25 4.25 0 0 0 8 1.75Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M6.25 12.75h3.5M6.75 14.25h2.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (type === 'WARNING' || type === 'CAUTION') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 2.25 14 13H2L8 2.25Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M8 6.25v3.25M8 11.5v.25" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (type === 'IMPORTANT') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.2" />
        <path d="M8 7.25V11M8 5v.25" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.2" />
      <path d="M8 7.5v3M8 5v.25" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

const ALERT_STYLES: Record<string, { label: string; borderClass: string; colorClass: string; borderStyle?: CSSProperties }> = {
  NOTE: { label: 'Note', borderClass: 'border-accent-emphasis', colorClass: 'text-accent' },
  TIP: { label: 'Tip', borderClass: 'border-success-emphasis', colorClass: 'text-success' },
  IMPORTANT: {
    label: 'Important',
    borderClass: '',
    colorClass: 'text-done',
    borderStyle: { borderColor: 'var(--text-color-done)' },
  },
  WARNING: { label: 'Warning', borderClass: 'border-attention-emphasis', colorClass: 'text-attention' },
  CAUTION: { label: 'Caution', borderClass: 'border-danger-emphasis', colorClass: 'text-danger' },
};

const ALERT_MARKER_RE = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][^\S\n]*(?:\n|$)?/i;

function dropLeadingInlineChars(nodes: InlineNode[], count: number): InlineNode[] {
  let remaining = count;
  const result: InlineNode[] = [];
  for (const node of nodes) {
    if (remaining <= 0) {
      result.push(node);
      continue;
    }
    if (node.type === 'text') {
      if (node.text.length <= remaining) {
        remaining -= node.text.length;
        continue;
      }
      result.push({ type: 'text', text: node.text.slice(remaining) });
      remaining = 0;
      continue;
    }
    if (node.type === 'break') {
      remaining -= 1;
      continue;
    }
    result.push(node);
  }
  return result;
}

function extractAlert(blocks: BlockNode[]): { type: string; blocks: BlockNode[] } | null {
  const first = blocks[0];
  if (!first || first.type !== 'paragraph') return null;
  const plain = inlinePlainText(first.children);
  const match = ALERT_MARKER_RE.exec(plain);
  if (!match) return null;
  const type = match[1].toUpperCase();
  const restChildren = dropLeadingInlineChars(first.children, match[0].length);
  const restBlocks: BlockNode[] = inlinePlainText(restChildren).trim().length > 0
    ? [{ type: 'paragraph', children: restChildren }, ...blocks.slice(1)]
    : blocks.slice(1);
  return { type, blocks: restBlocks };
}

function renderListItems(items: ListItemNode[], blockKey: string, options: RenderOptions): ReactNode[] {
  let taskIndex = 0;
  return items.map((item, index) => {
    const key = `${blockKey}-${index}`;
    const content = item.tight
      ? item.children.flatMap((child, childIndex) => {
          if (child.type === 'paragraph') {
            if (!hasRenderableInline(child.children)) return [];
            return renderInline(child.children, `${key}-p${childIndex}-`);
          }
          return [renderBlock(child, `${key}-b${childIndex}`, options)];
        })
      : item.children.map((child, childIndex) => renderBlock(child, `${key}-b${childIndex}`, options));
    if (item.checked !== undefined) {
      taskIndex += 1;
      return (
        <li key={key} className="task-list-item" data-task-state={item.checked ? 'checked' : 'unchecked'}>
          <span
            role="checkbox"
            tabIndex={-1}
            aria-checked={item.checked}
            aria-disabled="true"
            aria-label={`Task ${taskIndex}`}
            data-task-checkbox=""
          />
          {content}
        </li>
      );
    }
    return <li key={key}>{content}</li>;
  });
}

const TableBlock = memo(function TableBlock({ block, blockKey }: { block: Extract<BlockNode, { type: 'table' }>; blockKey: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    const table = tableRef.current;
    if (!container || !table) return;
    const measure = () => setOverflowing(container.scrollWidth > container.clientWidth + 1);
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(table);
    return () => observer.disconnect();
  }, []);

  const alignStyle = (align: TableAlign) => (align ? { textAlign: align } : undefined);

  return (
    <div
      ref={containerRef}
      tabIndex={overflowing ? 0 : undefined}
      role={overflowing ? 'group' : undefined}
      aria-label={overflowing ? 'Scrollable table' : undefined}
      className="markdown-breakout markdown-table-scroll outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-default"
    >
      <table ref={tableRef}>
        <thead>
          <tr>
            {block.head.map((cell, index) => (
              <th key={index} style={alignStyle(block.align[index] ?? null)}>
                {renderInline(cell, `${blockKey}-h${index}-`)}
              </th>
            ))}
          </tr>
        </thead>
        {block.rows.length > 0 ? (
          <tbody>
            {block.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} style={alignStyle(block.align[cellIndex] ?? null)}>
                    {renderInline(cell, `${blockKey}-r${rowIndex}c${cellIndex}-`)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ) : null}
      </table>
    </div>
  );
});

interface RenderOptions {
  showLineNumbers: boolean;
  collapsibleCode: boolean;
}

function renderBlock(block: BlockNode, key: string, options: RenderOptions): ReactNode {
  switch (block.type) {
    case 'heading': {
      const Tag = `h${block.depth}` as const;
      return <Tag key={key}>{renderInline(block.children, `${key}-`)}</Tag>;
    }
    case 'paragraph':
      if (!hasRenderableInline(block.children)) return null;
      return <p key={key}>{renderInline(block.children, `${key}-`)}</p>;
    case 'code':
      return (
        <CodeBlockView
          key={key}
          code={block.code}
          language={block.language}
          showLineNumbers={options.showLineNumbers}
          collapsible={options.collapsibleCode}
        />
      );
    case 'blockquote': {
      const alert = extractAlert(block.children);
      if (alert) {
        const style = ALERT_STYLES[alert.type];
        return (
          <div
            key={key}
            className={`my-3 border-l-[3px] py-1 pl-4 text-default ${style.borderClass}`}
            style={style.borderStyle}
          >
            <p className={`!mb-1 flex items-center gap-2 font-medium ${style.colorClass}`}>
              <AlertIcon type={alert.type} />
              {style.label}
            </p>
            <div className="[&>p:last-child]:!mb-0">
              {alert.blocks.map((child, index) => renderBlock(child, `${key}-a${index}`, options))}
            </div>
          </div>
        );
      }
      return (
        <blockquote key={key}>
          {block.children.map((child, index) => renderBlock(child, `${key}-${index}`, options))}
        </blockquote>
      );
    }
    case 'list': {
      const hasTask = block.items.some((item) => item.checked !== undefined);
      const Tag = block.ordered ? 'ol' : 'ul';
      return (
        <Tag
          key={key}
          start={block.ordered && block.start !== 1 ? block.start : undefined}
          className={hasTask ? 'contains-task-list' : undefined}
        >
          {renderListItems(block.items, key, options)}
        </Tag>
      );
    }
    case 'table':
      return <TableBlock key={key} block={block} blockKey={key} />;
    case 'hr':
      return <hr key={key} />;
    case 'math':
      return <MathExpression key={key} expression={block.text} display />;
  }
}

const BLOCK_RENDER_SUBCACHE_LIMIT = 8;
const blockRenderCache = new WeakMap<BlockNode, Map<string, ReactNode>>();

function renderBlockCached(block: BlockNode, key: string, options: RenderOptions): ReactNode {
  const cacheKey = `${key}|${options.showLineNumbers ? '1' : '0'}${options.collapsibleCode ? '1' : '0'}`;
  let entry = blockRenderCache.get(block);
  const hit = entry?.get(cacheKey);
  if (hit !== undefined) return hit;
  const node = renderBlock(block, key, options);
  if (node !== null && node !== undefined) {
    if (!entry) {
      entry = new Map();
      blockRenderCache.set(block, entry);
    }
    entry.set(cacheKey, node);
    while (entry.size > BLOCK_RENDER_SUBCACHE_LIMIT) {
      const oldest = entry.keys().next().value;
      if (oldest === undefined) break;
      entry.delete(oldest);
    }
  }
  return node;
}

function inlineEquals(a: InlineNode[], b: InlineNode[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left.type !== right.type) return false;
    switch (left.type) {
      case 'text':
      case 'code':
        if (left.text !== (right as typeof left).text) return false;
        break;
      case 'break':
        break;
      case 'image': {
        const other = right as typeof left;
        if (left.src !== other.src || left.alt !== other.alt || left.title !== other.title) return false;
        break;
      }
      case 'math': {
        const other = right as typeof left;
        if (left.text !== other.text || left.display !== other.display) return false;
        break;
      }
      case 'link': {
        const other = right as typeof left;
        if (left.href !== other.href || left.title !== other.title) return false;
        if (!inlineEquals(left.children, other.children)) return false;
        break;
      }
      case 'strong':
      case 'emphasis':
      case 'delete':
        if (!inlineEquals(left.children, (right as typeof left).children)) return false;
        break;
    }
  }
  return true;
}

function blockEquals(a: BlockNode, b: BlockNode): boolean {
  if (a === b) return true;
  if (a.type !== b.type) return false;
  switch (a.type) {
    case 'heading':
      return a.depth === (b as typeof a).depth && inlineEquals(a.children, (b as typeof a).children);
    case 'paragraph':
      return inlineEquals(a.children, (b as typeof a).children);
    case 'code': {
      const other = b as typeof a;
      return a.language === other.language && a.code === other.code;
    }
    case 'hr':
      return true;
    case 'math':
      return a.text === (b as typeof a).text;
    case 'blockquote': {
      const other = b as typeof a;
      return other.children.length === a.children.length && a.children.every((child, i) => blockEquals(child, other.children[i]));
    }
    case 'list': {
      const other = b as typeof a;
      if (a.ordered !== other.ordered || a.start !== other.start || a.items.length !== other.items.length) return false;
      return a.items.every((item, i) => {
        const peer = other.items[i];
        if (item.checked !== peer.checked || item.tight !== peer.tight) return false;
        return item.children.length === peer.children.length && item.children.every((child, j) => blockEquals(child, peer.children[j]));
      });
    }
    case 'table': {
      const other = b as typeof a;
      if (a.align.length !== other.align.length || a.head.length !== other.head.length || a.rows.length !== other.rows.length) return false;
      if (!a.align.every((align, i) => align === other.align[i])) return false;
      if (!a.head.every((cell, i) => inlineEquals(cell, other.head[i]))) return false;
      return a.rows.every(
        (row, i) =>
          row.length === other.rows[i].length && row.every((cell, j) => inlineEquals(cell, other.rows[i][j])),
      );
    }
  }
}

export interface MarkdownLiteProps {
  text: string;
  className?: string;
  streaming?: boolean;
  showLineNumbers?: boolean;
  collapsibleCode?: boolean;
}

export function MarkdownLite({
  text,
  className,
  streaming,
  showLineNumbers = false,
  collapsibleCode = false,
}: MarkdownLiteProps) {
  const prevBlocksRef = useRef<BlockNode[]>([]);
  const source = useMemo(() => normalizeCached(text), [text]);
  const blocks = useMemo(() => {
    const parsed = parseCached(source);
    const prev = prevBlocksRef.current;
    const merged =
      parsed.length === prev.length
        ? parsed.map((block, index) => (blockEquals(block, prev[index]) ? prev[index] : block))
        : parsed;
    prevBlocksRef.current = merged;
    return merged;
  }, [source]);
  const options = useMemo<RenderOptions>(
    () => ({ showLineNumbers, collapsibleCode }),
    [showLineNumbers, collapsibleCode],
  );
  return (
    <div
      className={`prose prose-sm w-full min-w-0 max-w-none text-default [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden${className ? ` ${className}` : ''}`}
      data-markdown-root=""
    >
      {blocks.map((block, index) => renderBlockCached(block, `b${index}`, options))}
      {streaming ? (
        <span
          data-streaming-cursor=""
          className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-current align-text-bottom"
          aria-hidden="true"
        />
      ) : null}
    </div>
  );
}

export default MarkdownLite;
