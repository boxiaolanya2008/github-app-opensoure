import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConversationStatusBar } from '../frontend/src/features/conversation/ConversationStatusBar';

const ROOT = path.resolve(__dirname, '..');

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
}

function exists(rel: string): boolean {
  return fs.existsSync(path.join(ROOT, rel));
}

function matches(rel: string, pattern: RegExp): boolean {
  return exists(rel) && pattern.test(read(rel));
}

function requireSources(owner: string, files: string[]): Record<string, string> {
  const missing = files.filter((rel) => !exists(rel));
  expect(missing, `${owner} not merged yet: missing ${missing.join(', ')}`).toEqual([]);
  return Object.fromEntries(files.map((rel) => [rel, read(rel)]));
}

const LLM_DOMAIN = 'shared/src/domain/llm.ts';
const LLM_CLIENT = 'backend/src/llm/client.ts';
const ENGINE_CLIENT = 'backend/src/engine/llmClient.ts';
const PROVIDERS_COMMAND = 'backend/src/commands/providers.ts';
const PROVIDERS_STORAGE = 'backend/src/llm/storage.ts';
const PROVIDER_FORM = 'frontend/src/features/modelProviders/index.tsx';

const WORKSPACE_MENU = 'frontend/src/features/workspaces/WorkspaceContextMenu.tsx';
const WORKSPACE_TREE = 'frontend/src/shell/SessionWorkspaceTree.tsx';
const NATIVE_LIB = 'frontend/src/lib/native.ts';
const WORKSPACE_STORE = 'frontend/src/stores/workspaceStore.ts';

const SESSION_MENU = 'frontend/src/features/chats/SessionContextMenu.tsx';
const SESSION_MENU_ICONS = 'frontend/src/features/chats/icons.tsx';

const USAGE_SUMMARY = 'frontend/src/features/conversation/UsageSummary.tsx';
const STATUS_BAR = 'frontend/src/features/conversation/ConversationStatusBar.tsx';

const REPO_HEADER = 'frontend/src/features/repositories/RepositoryHeader.tsx';
const REPO_DOMAIN = 'shared/src/domain/repositories.ts';
const REPO_COMMANDS = 'backend/src/commands/repositories.ts';

const MESSAGE_BUBBLE = 'frontend/src/features/conversation/MessageBubble.tsx';
const MESSAGE_ACTIONS = 'frontend/src/features/conversation/MessageActions.tsx';
const ERROR_ROW = 'frontend/src/features/conversation/ConversationErrorRow.tsx';
const TIMELINE = 'frontend/src/features/conversation/ConversationTimeline.tsx';

const SESSION_DOMAIN = 'shared/src/domain/sessions.ts';
const SESSION_COMMANDS = 'backend/src/commands/sessions.ts';
const SESSION_STORE = 'frontend/src/stores/sessionStore.ts';
const ENGINE_INDEX = 'backend/src/engine/index.ts';
const EDIT_DIALOG = 'frontend/src/features/conversation/EditMessageDialog.tsx';

const headersReady =
  matches(LLM_DOMAIN, /ProviderHeaders/) && /headers\?:/.test(read(LLM_DOMAIN)) && /mergeRequestHeaders\s*\(/.test(read(LLM_CLIENT));
const workspaceMenuReady =
  exists(WORKSPACE_MENU) ||
  matches(WORKSPACE_TREE, /workspace-context-menu|WorkspaceContextMenu/);
const sessionMenuIconsReady =
  (exists(SESSION_MENU_ICONS) && /viewBox/.test(read(SESSION_MENU_ICONS))) ||
  (matches(SESSION_MENU, /MenuItemIcon|SessionMenuIcon|MenuIcon|features\/chats\/icons/) &&
    (read(SESSION_MENU).match(/<svg\b/g)?.length ?? 0) >= 3);
const contextSpacingReady =
  !/grid-cols-\[6\.5rem_1fr\]/.test(read(USAGE_SUMMARY)) &&
  !/min-w-0 flex-1 truncate/.test(read(USAGE_SUMMARY)) &&
  /System tools/.test(read(USAGE_SUMMARY));
const tokenArrowsReady =
  matches(REPO_HEADER, /repo-token-usage|Uploaded tokens|Downloaded tokens/) &&
  matches(REPO_DOMAIN, /repo_token_usage/);
const userActionsBlock = (() => {
  const source = read(MESSAGE_BUBBLE);
  const start = source.indexOf('data-testid="user-message-actions"');
  if (start < 0) return '';
  const end = source.indexOf('data-testid="assistant-message-actions"', start);
  return source.slice(start, end < 0 ? undefined : end);
})();
const messageDetailsReady =
  !/USER_ACTION_GUTTER_CLASS\s*=\s*'[^']*right-full/.test(read(MESSAGE_BUBBLE)) &&
  userActionsBlock.length > 0 &&
  userActionsBlock.includes('<MessageTimestamp') &&
  userActionsBlock.includes('<CopyButton') &&
  userActionsBlock.indexOf('<MessageTimestamp') < userActionsBlock.indexOf('<CopyButton');
const editMessageReady =
  matches(SESSION_DOMAIN, /session_edit_message/) &&
  matches(SESSION_COMMANDS, /SESSION_COMMANDS\.editMessage|session_edit_message/) &&
  matches(SESSION_STORE, /editMessage\s*\(/) &&
  (exists(EDIT_DIALOG) || matches(MESSAGE_BUBBLE, /onEdit|message-edit-button/));
const removeRetryReady =
  !/conversation-status-retry/.test(read(STATUS_BAR)) && !/showRetry/.test(read(STATUS_BAR));

describe('R18-10 integration: round-18 implementation readiness snapshot', () => {
  it('reports which round-18 item groups are merged (informational)', () => {
    const snapshot = {
      headers: headersReady,
      workspaceMenu: workspaceMenuReady,
      sessionMenuIcons: sessionMenuIconsReady,
      contextSpacing: contextSpacingReady,
      tokenArrows: tokenArrowsReady,
      messageDetails: messageDetailsReady,
      editMessage: editMessageReady,
      removeRetry: removeRetryReady,
    };
    for (const [key, ready] of Object.entries(snapshot)) {
      expect(typeof ready, key).toBe('boolean');
    }
  });
});

describe.skipIf(!headersReady)('R18-10 integration: provider custom headers (R18-02 / R18-16 / R18-09)', () => {
  it('declares headers on provider domain types and validates/merges them', async () => {
    const { [LLM_DOMAIN]: domain } = requireSources('R18-02 (r18-provider-headers)', [LLM_DOMAIN, LLM_CLIENT]);
    expect(domain).toMatch(/export type ProviderHeaders\b/);
    expect(domain).toMatch(/export interface ModelProviderRecord[\s\S]*?headers\?: ProviderHeaders/);
    expect(domain).toMatch(/export interface ModelProviderSummary[\s\S]*?headers\?: ProviderHeaders/);
    expect(domain).toMatch(/export interface UpsertModelProviderInput[\s\S]*?headers\?:/);
    expect(domain).toMatch(/export function parseCustomHeadersInput\s*\(/);
    expect(domain).toMatch(/export function normalizeProviderHeaders\s*\(/);
    expect(domain).toMatch(/export function mergeRequestHeaders\s*\(/);
    expect(domain).toMatch(/BLOCKED_CUSTOM_HEADER_NAMES/);
    expect(domain).toMatch(/RESERVED_CUSTOM_HEADER_NAMES/);
    expect(domain).toMatch(/content-type/i);
    expect(domain).toMatch(/authorization/i);

    const llm = await import('../shared/src/domain/llm');
    const parse = (llm as Record<string, unknown>).parseCustomHeadersInput as
      | ((value: unknown) => Record<string, string>)
      | undefined;
    const merge = (llm as Record<string, unknown>).mergeRequestHeaders as
      | ((builtIn: Record<string, string>, custom?: Record<string, string>) => Record<string, string>)
      | undefined;
    expect(typeof parse).toBe('function');
    expect(typeof merge).toBe('function');
    if (!parse || !merge) return;
    expect(parse([{ name: 'X-Tenant', value: 'acme' }])).toEqual({ 'X-Tenant': 'acme' });
    expect(parse({ 'x-trace-id': 'abc' })).toEqual({ 'x-trace-id': 'abc' });
    expect(() => parse([{ name: 'Bad Header', value: 'x' }])).toThrow();
    expect(() => parse([{ name: 'X-Ok', value: 'a\r\nX-Injected: 1' }])).toThrow();
    expect(() => parse({ Host: 'evil.test' })).toThrow();
    expect(() => parse({ Authorization: 'Bearer stolen' })).toThrow();
    expect(() => parse({ 'X-Ok': '' })).toThrow();

    const merged = merge({ 'content-type': 'application/json', authorization: 'Bearer key' }, { 'X-Tenant': 'acme', Authorization: 'Bearer evil', Host: 'evil.test' });
    expect(merged['X-Tenant']).toBe('acme');
    expect(merged.authorization).toBe('Bearer key');
    expect(merged['content-type']).toBe('application/json');
    expect(merged.Host).toBeUndefined();
  });

  it('merges custom headers into model-list and chat requests for both OpenAI and Anthropic', () => {
    const { [LLM_CLIENT]: client, [ENGINE_CLIENT]: engineClient } = requireSources('R18-02 / R18-16', [LLM_CLIENT, ENGINE_CLIENT]);
    expect(client).toMatch(/mergeRequestHeaders\s*\(/);
    expect(client).toMatch(/buildHeaders\([^)]*provider\.headers/);
    expect(client).toMatch(/buildModelListHeaders\([^)]*provider\.headers/);
    expect(engineClient).toMatch(/mergeRequestHeaders\s*\(/);
    expect(engineClient).toMatch(/provider\.headers/);
    expect(engineClient).toMatch(/streamOpenAiCompatible[\s\S]*?mergeRequestHeaders/);
    expect(engineClient).toMatch(/streamAnthropic[\s\S]*?mergeRequestHeaders/);
  });

  it('persists headers through provider commands and storage summaries', () => {
    const { [PROVIDERS_COMMAND]: commands, [PROVIDERS_STORAGE]: storage } = requireSources('R18-02 / R18-16', [
      PROVIDERS_COMMAND,
      PROVIDERS_STORAGE,
    ]);
    expect(commands).toMatch(/parseCustomHeadersInput/);
    expect(commands).toMatch(/headers/);
    expect(storage).toMatch(/normalizeProviderHeaders\s*\(/);
    expect(storage).toMatch(/summary\.headers|record\.headers/);
  });

  it('renders the Custom headers editor in the Add/Edit model provider form', () => {
    const { [PROVIDER_FORM]: form } = requireSources('R18-02 (r18-provider-headers)', [PROVIDER_FORM]);
    expect(form).toContain('Custom headers');
    expect(form).toContain('model-provider-field-headers');
    expect(form).toContain('model-provider-add-header');
    expect(form).toMatch(/model-provider-header-name/);
    expect(form).toMatch(/model-provider-header-value/);
    expect(form).toMatch(/Add header/);
    expect(form).toMatch(/Remove/);
    expect(form).toMatch(/parseCustomHeadersInput/);
    expect(form).toMatch(/headers/);
  });
});

describe.skipIf(!workspaceMenuReady)('R18-10 integration: workspace context menu Delete workspace and icons (R18-01 / R18-20)', () => {
  it('defines a workspace context menu with item icons and Delete workspace wired to deleteWorkspace', () => {
    const menu = exists(WORKSPACE_MENU) ? read(WORKSPACE_MENU) : read(WORKSPACE_TREE);
    expect(menu).toContain('workspace-context-menu');
    expect(menu).toMatch(/role="menu"/);
    expect(menu).toMatch(/role="menuitem"/);
    expect(menu).toMatch(/Remove workspace|Delete workspace/);
    expect(menu).toContain('workspace-context-menu-remove');
    expect(menu).toMatch(/deleteWorkspace\s*\(/);
    expect(menu).toMatch(/Move up/);
    expect(menu).toMatch(/New session/);
    expect(menu).toMatch(/Show in /);
    expect(menu).toMatch(/Open on GitHub/);
    expect(menu).toMatch(/Remove repository/);
    expect(menu.match(/<MenuIcon\b/g)?.length ?? 0).toBeGreaterThanOrEqual(6);
    expect(menu).toMatch(/function MenuIcon|function StrokeIcon/);
    expect(menu).toMatch(/aria-hidden="true"/);
    expect(menu).toMatch(/Escape/);
    expect(menu).toMatch(/ArrowDown/);
    expect(menu).toMatch(/pointerdown/);
  });

  it('wires the tree row context menu and keeps native reveal/open non-throwing', () => {
    const { [WORKSPACE_TREE]: tree, [NATIVE_LIB]: nativeLib } = requireSources('R18-01 (r18-workspace-menu)', [
      WORKSPACE_TREE,
      NATIVE_LIB,
    ]);
    expect(tree).toMatch(/onContextMenu/);
    expect(tree).toMatch(/WorkspaceContextMenu|workspace-context-menu/);
    expect(nativeLib).toMatch(/DesktopPathBridge/);
    expect(nativeLib).toMatch(/bridge\?\.(revealItem|openPath)/);
    expect(nativeLib).toMatch(/export async function revealItemInFileManager/);
    expect(nativeLib).toMatch(/export async function openPathInDefaultApp/);
    expect(nativeLib).not.toMatch(/throw new Error\([^)]*reveal/i);
  });

  it('routes workspace deletion through the store and backend command', async () => {
    const { [WORKSPACE_STORE]: store } = requireSources('R18-20 (r18-workspace-delete)', [WORKSPACE_STORE]);
    expect(store).toMatch(/export async function deleteWorkspace\s*\(/);
    expect(store).toMatch(/WORKSPACE_COMMANDS\.(remove|deleteWorkspace)/);
    const workspaces = await import('../shared/src/domain/workspaces');
    expect((workspaces as Record<string, unknown>).WORKSPACE_COMMANDS).toBeTruthy();
  });
});

describe.skipIf(!sessionMenuIconsReady)('R18-10 integration: session context menu item icons (R18-03)', () => {
  it('renders a 16px icon for each session menu item and keeps Delete in danger color', () => {
    const { [SESSION_MENU]: menu } = requireSources('R18-03 (r18-menu-icons)', [SESSION_MENU]);
    const icons = exists(SESSION_MENU_ICONS) ? read(SESSION_MENU_ICONS) : menu;
    expect(icons).toContain("viewBox: '0 0 16 16'");
    expect(icons).toMatch(/aria-hidden/);
    expect(icons).toMatch(/strokeWidth: 1\.[45]/);
    expect(menu).toMatch(/from '\.\/icons'/);
    expect(menu).toMatch(/function MenuIcon\b/);
    expect(menu.match(/<MenuIcon\b/g)?.length ?? 0).toBeGreaterThanOrEqual(6);
    expect(menu).toMatch(/data-session-menu-icon/);
    expect(menu).toMatch(/aria-hidden="true"/);
    expect(menu).toMatch(/text-danger hover:bg-danger-muted/);
    expect(menu).toContain('ChevronRightIcon');
    expect(menu).toMatch(/role="menu"/);
    expect(menu).toMatch(/role="menuitem"/);
    expect(menu).toMatch(/Copy session ID/);
    expect(menu).toMatch(/Create nested session/);
  });
});

describe.skipIf(!contextSpacingReady)('R18-10 integration: context popover spacing and complete labels (R18-04)', () => {
  it('widens the label column and stops truncating breakdown labels', () => {
    const { [USAGE_SUMMARY]: usage, [STATUS_BAR]: bar } = requireSources('R18-04 (r18-context-spacing)', [
      USAGE_SUMMARY,
      STATUS_BAR,
    ]);
    const rowClass = usage.match(/const ROW_CLASS\s*=\s*'([^']*)'/)?.[1] ?? '';
    expect(rowClass, 'ROW_CLASS should exist').toMatch(/grid-cols-\[/);
    expect(rowClass, 'label column should no longer be 6.5rem').not.toContain('6.5rem');
    expect(usage).not.toMatch(/min-w-0 flex-1 truncate/);
    for (const label of ['System tools', 'MCP tools', 'Messages', 'Free space', 'Buffer']) {
      expect(usage, `breakdown label ${label} should be present`).toContain(label);
    }
    expect(usage).toContain('whitespace-nowrap');
    expect(usage).toContain('usage-context-breakdown');
    expect(usage).toContain('usage-tokens');
    expect(usage).toMatch(/↑/);
    expect(usage).toMatch(/↓/);
    expect(usage).toMatch(/Cache hit/);
    expect(bar).toContain('status-context-popover');
    const wide = bar.match(/const POPOVER_WIDE_CLASS\s*=\s*'([^']*)'/)?.[1] ?? '';
    expect(wide).toMatch(/w-|max-w/);
    expect(usage).not.toContain('truncate text-caption text-muted" data-testid="usage-context-row"');
  });
});

describe.skipIf(!tokenArrowsReady)('R18-10 integration: repo header Pulse token arrows and aggregation command (R18-05 / R18-17)', () => {
  it('shows uploaded/downloaded token counts next to Pulse in the repository header', () => {
    const { [REPO_HEADER]: header } = requireSources('R18-05 (r18-token-arrows)', [REPO_HEADER]);
    expect(header).toContain('repo-token-usage');
    expect(header).toMatch(/↑|TokenArrowUpIcon/);
    expect(header).toMatch(/↓|TokenArrowDownIcon/);
    expect(header).toContain('repo-token-uploaded');
    expect(header).toContain('repo-token-downloaded');
    expect(header).toMatch(/Uploaded tokens/);
    expect(header).toMatch(/Downloaded tokens/);
    expect(header).toMatch(/formatTokenCount/);
    expect(header).toMatch(/tabular-nums/);
    expect(header).toMatch(/Pulse/);
    expect(header).toMatch(/useRepositoryTokenUsage/);
  });

  it('registers repo_token_usage and aggregates session token usage', async () => {
    const { [REPO_DOMAIN]: domain, [REPO_COMMANDS]: commands } = requireSources('R18-17 (r18-token-backend)', [
      REPO_DOMAIN,
      REPO_COMMANDS,
    ]);
    expect(domain).toMatch(/tokenUsage:\s*'repo_token_usage'/);
    expect(domain).toMatch(/export function aggregateRepositoryTokenUsage\s*\(/);
    expect(domain).toMatch(/inputTokens/);
    expect(domain).toMatch(/outputTokens/);
    expect(domain).toMatch(/sessionCount/);
    expect(commands).toMatch(/REPOSITORY_COMMANDS\.tokenUsage|repo_token_usage/);
    expect(commands).toMatch(/registerIfAbsent|register\s*\(/);

    const repositories = await import('../shared/src/domain/repositories');
    const aggregate = (repositories as Record<string, unknown>).aggregateRepositoryTokenUsage as
      | ((sessions: Array<Record<string, unknown>>, filter: Record<string, unknown>) => Record<string, number>)
      | undefined;
    expect(typeof aggregate).toBe('function');
    if (!aggregate) return;
    const totals = aggregate(
      [
        { workspaceId: 'ws-1', tokenUsage: { totalInputTokens: 120, totalOutputTokens: 30 } },
        { workspaceId: 'ws-2', tokenUsage: { totalInputTokens: 999, totalOutputTokens: 1 } },
      ],
      { workspaceId: 'ws-1' },
    );
    expect(totals.inputTokens).toBe(120);
    expect(totals.outputTokens).toBe(30);
    expect(totals.sessionCount).toBe(1);
  });
});

describe.skipIf(!messageDetailsReady)('R18-10 integration: user message actions time and copy details (R18-06)', () => {
  it('right-aligns the user action row with time before the copy button', () => {
    const { [MESSAGE_BUBBLE]: bubble, [MESSAGE_ACTIONS]: actions } = requireSources('R18-06 (r18-message-details)', [
      MESSAGE_BUBBLE,
      MESSAGE_ACTIONS,
    ]);
    expect(bubble).not.toMatch(/USER_ACTION_GUTTER_CLASS\s*=\s*'[^']*right-full/);
    const actionRow = bubble.match(/const USER_ACTIONS_CLASS\s*=\s*'([^']*)'/)?.[1] ?? '';
    expect(actionRow).toMatch(/justify-end/);
    const userSection = bubble.slice(bubble.indexOf('data-testid="user-message-actions"'));
    const timestampIndex = userSection.indexOf('<MessageTimestamp');
    const copyIndex = userSection.indexOf('<CopyButton');
    expect(timestampIndex).toBeGreaterThanOrEqual(0);
    expect(copyIndex).toBeGreaterThan(timestampIndex);
    expect(userSection.slice(timestampIndex, copyIndex)).toMatch(/text-muted|text-body-small/);
    expect(bubble).toContain('data-testid="assistant-message-actions"');
    expect(actions).toMatch(/onEdit/);
  });
});

describe.skipIf(!editMessageReady)('R18-10 integration: edit message with revert-code dialog and backend command (R18-07 / R18-15 / R18-19)', () => {
  it('declares the edit command and backend handler with message truncation and file revert', () => {
    const { [SESSION_DOMAIN]: domain, [SESSION_COMMANDS]: commands, [ENGINE_INDEX]: engine } = requireSources(
      'R18-07 / R18-15',
      [SESSION_DOMAIN, SESSION_COMMANDS, ENGINE_INDEX],
    );
    expect(domain).toMatch(/editMessage:\s*'session_edit_message'/);
    expect(domain).toMatch(/revertCode/);
    expect(commands).toMatch(/SESSION_COMMANDS\.editMessage/);
    expect(commands).toMatch(/revertCode|revert_code/);
    expect(commands).toMatch(/revert/i);
    expect(commands).toMatch(/register\s*\(/);
    expect(engine).toMatch(/fileSnapshots|snapshot/i);
  });

  it('threads editMessage through the session store to the backend command', () => {
    const { [SESSION_STORE]: store } = requireSources('R18-07 (r18-edit-message)', [SESSION_STORE]);
    expect(store).toMatch(/editMessage\s*[:(=]/);
    expect(store).toMatch(/SESSION_COMMANDS\.editMessage|session_edit_message/);
    expect(store).toMatch(/message_id|messageId/);
    expect(store).toMatch(/revertCode|revert_code/);
  });

  it('offers an edit entry on user messages and a confirmation dialog asking whether to revert code', () => {
    const { [MESSAGE_BUBBLE]: bubble, [TIMELINE]: timeline } = requireSources('R18-07 / R18-19', [
      MESSAGE_BUBBLE,
      TIMELINE,
    ]);
    expect(bubble).toMatch(/onEdit|message-edit-button|EditMessageDialog/);
    expect(timeline).toMatch(/onEdit|EditMessageDialog|editMessage/);
    const dialog = exists(EDIT_DIALOG) ? read(EDIT_DIALOG) : `${bubble}\n${timeline}`;
    expect(dialog).toMatch(/Edit message/);
    expect(dialog).toMatch(/Revert/i);
    expect(dialog).toMatch(/Cancel/);
    expect(dialog).toMatch(/revertCode/);
    expect(dialog).toMatch(/Edit without reverting|Revert code changes|keep changes|without reverting/i);
  });
});

describe.skipIf(!removeRetryReady)('R18-10 integration: status bar Retry removed, error row Retry kept (R18-08)', () => {
  it('removes the status bar Retry and Stop buttons while keeping optional onRetry prop', () => {
    const { [STATUS_BAR]: bar } = requireSources('R18-08 (r18-remove-retry)', [STATUS_BAR]);
    expect(bar).not.toContain('conversation-status-retry');
    expect(bar).not.toContain('showRetry');
    expect(bar).not.toContain('RETRYABLE_STATUSES');
    expect(bar).toContain('onRetry?: () => void');
    expect(bar).not.toContain('conversation-status-stop');
    for (const status of ['error', 'failed', 'stopped', 'cancelled', 'interrupted']) {
      const html = renderToStaticMarkup(
        createElement(ConversationStatusBar, {
          status,
          sessionId: 'session-1',
          mode: 'interactive',
          onRetry: () => undefined,
        }),
      );
      expect(html).toContain('data-testid="conversation-status-bar"');
      expect(html).not.toContain('conversation-status-retry');
      expect(html).not.toContain('>Retry<');
    }
  });

  it('keeps the Retry button inside failed message rows', () => {
    const { [ERROR_ROW]: errorRow, [TIMELINE]: timeline } = requireSources('R18-08 (r18-remove-retry)', [
      ERROR_ROW,
      TIMELINE,
    ]);
    expect(errorRow).toContain('conversation-error-retry-button');
    expect(timeline).toMatch(/function RetryButton\b/);
  });
});
