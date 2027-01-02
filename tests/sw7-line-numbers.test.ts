import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const CONVERSATION_DIR = fileURLToPath(new URL('../frontend/src/features/conversation/', import.meta.url));
const VIEW_TOOL = readFileSync(`${CONVERSATION_DIR}ViewTool.tsx`, 'utf8').replace(/\r\n/g, '\n');
const FILE_PREVIEW = readFileSync(`${CONVERSATION_DIR}ConversationFilePreview.tsx`, 'utf8').replace(/\r\n/g, '\n');

describe('ViewTool line number gutter', () => {
  it('gives the gutter width including padding so break-all cannot split digits', () => {
    expect(VIEW_TOOL).toContain('width: `calc(${gutterWidth} + 12px)`');
  });

  it('prevents digits from wrapping and aligns the gutter with the code line', () => {
    const gutterMatch = VIEW_TOOL.match(/data-line-number=""[\s\S]*?>/);
    expect(gutterMatch).not.toBeNull();
    const gutter = gutterMatch![0];
    expect(gutter).toContain('whitespace-nowrap');
    expect(gutter).toContain('break-normal');
    expect(gutter).toContain('shrink-0');
    expect(gutter).toContain('text-right');
    expect(VIEW_TOOL).toContain('<div key={`line-${index}`} className="flex items-start">');
  });

  it('keeps code text wrapping behavior unchanged', () => {
    expect(VIEW_TOOL).toContain('<span className="min-w-0 flex-1 whitespace-pre-wrap break-all">');
  });
});

describe('ConversationFilePreview line number gutter', () => {
  it('marks the gutter column and each number as nowrap', () => {
    const columnMatch = FILE_PREVIEW.match(/data-testid="conversation-file-preview-line-numbers"[\s\S]*?<\/div>\s*\)\)/);
    expect(columnMatch).not.toBeNull();
    const column = FILE_PREVIEW.slice(
      FILE_PREVIEW.indexOf('data-testid="conversation-file-preview-line-numbers"') - 400,
      FILE_PREVIEW.indexOf('data-testid="conversation-file-preview-line-numbers"') + 400,
    );
    expect(column).toContain('whitespace-nowrap');
    expect(column).toContain('min-h-[1lh]');
    expect(FILE_PREVIEW).toContain('min-h-[1lh] px-2 whitespace-pre');
  });
});
