import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const wsInvokeMock = vi.hoisted(() =>
  vi.fn(async (_command: string, _params: Record<string, unknown>) => ({}) as unknown),
);

vi.mock('@/protocol/client', () => ({
  wsInvoke: wsInvokeMock,
  onServerEvent: () => () => undefined,
  onSocketStatus: () => () => undefined,
}));

const { SESSION_COMMANDS } = await import('../shared/src/domain/sessions');
const { MessageBubble } = await import('../frontend/src/features/conversation/MessageBubble');
const { ConversationTimeline } = await import('../frontend/src/features/conversation/ConversationTimeline');
const { sessionActions, sessionStore } = await import('../frontend/src/stores/sessionStore');

const CONVERSATION_DIR = resolve(process.cwd(), 'frontend/src/features/conversation');

function readConversation(name: string): string {
  return readFileSync(resolve(CONVERSATION_DIR, name), 'utf8').replace(/\r\n/g, '\n');
}

function readRepo(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n');
}

function userMessage(overrides: Record<string, unknown> = {}) {
  return {
    id: 'm-user',
    role: 'user',
    content: 'first prompt',
    kind: 'text',
    createdAt: '2026-12-30T10:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  wsInvokeMock.mockReset();
  sessionStore.setState({
    messagesBySession: new Map(),
    runningSessions: {},
    sendErrors: {},
    lastUserMessage: {},
    sessions: new Map(),
  });
});

describe('R18-19 user message edit entry (MessageBubble)', () => {
  it('adds an Edit button beside copy and timestamp only when editing is wired', () => {
    const optimistic = renderToStaticMarkup(
      createElement(MessageBubble, {
        role: 'user',
        content: 'Hello',
        messageId: 'm-user',
        createdAt: '2026-12-30T10:00:00.000Z',
        onEditMessage: () => undefined,
      }),
    );
    expect(optimistic).toContain('data-testid="user-message-edit-button"');
    expect(optimistic).toContain('data-edit-message-button=""');
    expect(optimistic).toContain('aria-label="Edit message"');
    expect(optimistic).toContain('title="Edit"');
    expect(optimistic).toContain('aria-label="Copy user message"');
    expect(optimistic).toContain('<time');
    expect(optimistic.indexOf('aria-label="Edit message"')).toBeLessThan(
      optimistic.indexOf('aria-label="Copy user message"'),
    );
    expect(optimistic).toContain('data-testid="user-message-actions"');

    const withoutHandler = renderToStaticMarkup(
      createElement(MessageBubble, { role: 'user', content: 'Hello', messageId: 'm-user' }),
    );
    expect(withoutHandler).not.toContain('user-message-edit-button');
    expect(withoutHandler).toContain('aria-label="Copy user message"');
  });

  it('draws the Edit entry with the shared pencil icon at the conversation action size', () => {
    const source = readConversation('MessageBubble.tsx');
    expect(source).toMatch(/import\s*\{[^}]*\bEditIcon\b[^}]*\}\s*from\s*'\.\/icons'/);
    expect(source).toContain('<EditIcon size={CONVERSATION_ICON_SIZE.action}');
    const icons = readConversation('icons.tsx');
    expect(icons).toContain('export const EditIcon = EditFileIcon');
  });

  it('keeps the assistant action row untouched by edit support', () => {
    const html = renderToStaticMarkup(
      createElement(MessageBubble, {
        role: 'assistant',
        content: 'Answer',
        messageId: 'm-assistant',
        createdAt: '2026-12-30T10:00:00.000Z',
        onEditMessage: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="assistant-message-actions"');
    expect(html).toContain('aria-label="Copy assistant message"');
    expect(html).not.toContain('user-message-edit-button');
  });
});

describe('R18-19 inline edit state contract', () => {
  it('replaces the bubble with a prefilled textarea and Save/Cancel controls', () => {
    const source = readConversation('MessageBubble.tsx');
    expect(source).toContain('const [editing, setEditing] = useState(false)');
    expect(source).toContain('const [draft, setDraft] = useState(content)');
    expect(source).toContain('setDraft(content);\n    setEditing(true);');
    expect(source).toContain('data-testid="user-message-edit"');
    expect(source).toContain('data-editing="true"');
    expect(source).toContain('<textarea');
    expect(source).toContain('data-testid="user-message-edit-input"');
    expect(source).toContain('value={draft}');
    expect(source).toContain('data-testid="user-message-edit-save"');
    expect(source).toContain('data-testid="user-message-edit-cancel"');
    expect(source).toMatch(/data-testid="user-message-edit-save"[\s\S]*?>\s*Save\s*</);
    expect(source).toMatch(/data-testid="user-message-edit-cancel"[\s\S]*?>\s*Cancel\s*</);
    expect(source).toContain('onChange={(event) => setDraft(event.target.value)}');
    expect(source).toContain('textareaRef.current?.focus()');
  });

  it('saves with Enter or Ctrl/Cmd+Enter and cancels with Escape', () => {
    const source = readConversation('MessageBubble.tsx');
    expect(source).toContain("event.key === 'Enter' && (event.ctrlKey || event.metaKey)");
    expect(source).toContain("event.key === 'Enter' && !event.shiftKey");
    expect(source).toContain("event.key === 'Escape'");
    expect(source).toContain('commitEditing();');
    expect(source).toContain('cancelEditing();');
    expect(source).toContain('onDoubleClick={editable && !editing ? startEditing : undefined}');
    expect(source).toContain('const editable = !pending && Boolean(messageId) && typeof onEditMessage === \'function\'');
  });
});

describe('R18-19 inline edit without pre-confirmation dialog', () => {
  it('does not ask for revert choice before saving; the inline Save edits immediately', () => {
    const page = readRepo('frontend/src/pages/ChatDetailPage.tsx');
    expect(page).not.toContain('<EditMessageDialog');
    expect(page).not.toContain('pendingEdit');
    expect(page).not.toContain('editSubmitting');
    expect(page).not.toContain('revertCode');
    expect(page).toContain('onEditMessage={handleEditMessage}');
    expect(page).toContain('sessionActions.editMessage(sessionId, messageId, nextText, {');
    expect(page).toContain('modelId: selectedModelId,');
  });

  it('opens the revert code files dialog only when revertible files are returned', () => {
    const page = readRepo('frontend/src/pages/ChatDetailPage.tsx');
    expect(page).toContain("import { RevertCodeFilesDialog } from '@/features/conversation/RevertCodeFilesDialog';");
    expect(page).toContain('const [revertibleFiles, setRevertibleFiles] = useState<string[]>([]);');
    expect(page).toContain('const files = result.revertibleFiles ?? [];');
    expect(page).toContain('if (files.length > 0) setRevertibleFiles(files);');
    expect(page).toContain('<RevertCodeFilesDialog');
    expect(page).toContain('open={revertibleFiles.length > 0}');
    expect(page).toContain('files={revertibleFiles}');
    expect(page).toContain('sessionActions.revertFiles(sessionId, selectedFiles)');
  });

  it('lists revert warnings after editing and after reverting files', () => {
    const page = readRepo('frontend/src/pages/ChatDetailPage.tsx');
    expect(page).toContain('setRevertWarnings(result.warnings ?? []);');
    expect(page).toContain('data-testid="edit-message-revert-warnings"');
    expect(page).toContain('Some files could not be reverted:');
  });

  it('renders the RevertCodeFilesDialog with checkboxes defaulting to unselected', () => {
    const dialog = readConversation('RevertCodeFilesDialog.tsx');
    expect(dialog).toContain('data-testid="revert-code-files-dialog"');
    expect(dialog).toContain('data-testid="revert-code-files-list"');
    expect(dialog).toContain('data-testid="revert-code-file-checkbox"');
    expect(dialog).toContain('type="checkbox"');
    expect(dialog).toContain('checked={selected.includes(path)}');
    expect(dialog).toContain('disabled={busy || selected.length === 0}');
    expect(dialog).toContain('data-testid="revert-code-files-confirm"');
    expect(dialog).toContain('Revert selected files');
    expect(dialog).toContain('data-testid="revert-code-files-cancel"');
    expect(dialog).toContain('onClick={() => onConfirm(selected)}');
    expect(dialog).toContain('DialogShell');
  });

  it('reverts only selected files through sessionActions.revertFiles', async () => {
    sessionStore.setState({
      messagesBySession: new Map(),
      runningSessions: {},
      sendErrors: {},
      lastUserMessage: {},
      sessions: new Map(),
    });
    wsInvokeMock.mockResolvedValueOnce({
      session_id: 'sess-1',
      reverted_files: [{ path: 'src/app.ts', action: 'restored' }],
      warnings: [],
    });
    const result = await sessionActions.revertFiles('sess-1', [' src/app.ts ', '']);
    expect(wsInvokeMock).toHaveBeenCalledWith('session_revert_files', {
      session_id: 'sess-1',
      files: ['src/app.ts'],
    });
    expect(result).toEqual({
      ok: true,
      revertedFiles: [{ path: 'src/app.ts', action: 'restored' }],
      warnings: [],
    });
    await expect(sessionActions.revertFiles('sess-1', [])).resolves.toEqual({
      ok: false,
      error: 'Files are required',
      revertedFiles: [],
      warnings: [],
    });
  });
});

describe('R18-19 store editMessage call', () => {
  it('sends session_edit_message with session_id, message_id, text and revertCode', async () => {
    expect(SESSION_COMMANDS.editMessage).toBe('session_edit_message');
    sessionStore.setState({
      messagesBySession: new Map([
        ['sess-1', [userMessage(), userMessage({ id: 'm-assistant', role: 'assistant', content: 'old answer' })]],
      ]),
    });
    wsInvokeMock.mockResolvedValueOnce({
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited prompt',
      session: { id: 'sess-1', status: 'working', isRunning: true },
      removed_message_ids: ['m-assistant'],
      reverted_files: [{ path: 'src/app.ts', action: 'restored' }],
      warnings: ['notes.md: skipped'],
      restarted: true,
    });

    const result = await sessionActions.editMessage('sess-1', 'm-user', ' edited prompt ', { revertCode: true });

    expect(wsInvokeMock).toHaveBeenCalledTimes(1);
    const [command, params] = wsInvokeMock.mock.calls[0];
    expect(command).toBe('session_edit_message');
    expect(params).toMatchObject({
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited prompt',
      revertCode: true,
    });
    expect(result).toMatchObject({
      ok: true,
      restarted: true,
      warnings: ['notes.md: skipped'],
      removedMessageIds: ['m-assistant'],
    });
    const stored = sessionStore.getState().messagesBySession.get('sess-1') ?? [];
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ id: 'm-user', content: 'edited prompt' });
  });

  it('exposes revertible_files paths from the edit response for the revert dialog', async () => {
    sessionStore.setState({
      messagesBySession: new Map([['sess-1', [userMessage(), userMessage({ id: 'm-assistant', role: 'assistant', content: 'old' })]]]),
    });
    wsInvokeMock.mockResolvedValueOnce({
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited',
      session: { id: 'sess-1', status: 'working', isRunning: true },
      removed_message_ids: ['m-assistant'],
      reverted_files: [],
      revertible_files: [{ path: 'src/app.ts', action: 'restored' }, { path: 'src/util.ts' }, { path: 'src/app.ts' }],
      warnings: [],
      restarted: true,
    });

    const result = await sessionActions.editMessage('sess-1', 'm-user', 'edited', { modelId: 'm1' });

    expect(result.ok).toBe(true);
    expect(result.revertibleFiles).toEqual(['src/app.ts', 'src/util.ts']);
  });

  it('sends revertCode:false when the user keeps the code changes', async () => {
    sessionStore.setState({
      messagesBySession: new Map([['sess-1', [userMessage(), userMessage({ id: 'm-assistant', role: 'assistant', content: 'old' })]]]),
    });
    wsInvokeMock.mockResolvedValueOnce({
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited',
      session: { id: 'sess-1', status: 'working', isRunning: true },
      removed_message_ids: ['m-assistant'],
      reverted_files: [],
      warnings: [],
      restarted: true,
    });

    await sessionActions.editMessage('sess-1', 'm-user', 'edited', { revertCode: false });

    expect(wsInvokeMock.mock.calls[0][1]).toMatchObject({ revertCode: false });
  });

  it('rolls back local messages and reports the error when the backend rejects the edit', async () => {
    const original = [userMessage(), userMessage({ id: 'm-assistant', role: 'assistant', content: 'old answer' })];
    sessionStore.setState({
      messagesBySession: new Map([['sess-1', original]]),
      runningSessions: { 'sess-1': false },
    });
    wsInvokeMock.mockRejectedValueOnce(new Error('Only user messages can be edited'));

    const result = await sessionActions.editMessage('sess-1', 'm-assistant', 'nope', { revertCode: true });

    expect(result).toEqual({ ok: false, error: 'Only user messages can be edited' });
    const state = sessionStore.getState();
    expect(state.messagesBySession.get('sess-1')).toEqual(original);
    expect(state.sendErrors['sess-1']).toBe('Only user messages can be edited');
    expect(state.runningSessions['sess-1']).toBe(false);
  });
});

describe('R18-19 backwards compatibility', () => {
  it('keeps copy and timestamp on user messages while the timeline still renders MessageBubble once', () => {
    const source = readConversation('MessageBubble.tsx');
    expect(source).toContain('label="Copy user message"');
    expect(source).toContain('label="Copy assistant message"');
    expect(source).toContain('<MessageTimestamp');
    expect(source).toContain('data-testid="user-message-actions"');
    expect(source).toContain('data-testid="assistant-message-actions"');

    const timeline = readConversation('ConversationTimeline.tsx');
    expect((timeline.match(/<MessageBubble\b/g) ?? []).length).toBe(1);
    const timelineHtml = renderToStaticMarkup(
      createElement(ConversationTimeline, {
        sessionId: 'sess-1',
        messages: [
          userMessage(),
          userMessage({ id: 'm-assistant', role: 'assistant', content: 'Hello' }),
        ],
      }),
    );
    expect(timelineHtml).toContain('data-testid="user-message-bubble"');
    expect(timelineHtml).toContain('aria-label="Copy user message"');
    expect(timelineHtml).toContain('aria-label="Copy assistant message"');
  });
});
