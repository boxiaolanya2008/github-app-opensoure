import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolve } from 'node:path';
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
const { sessionActions, sessionStore } = await import('../frontend/src/stores/sessionStore');

function read(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

function countMatches(source: string, pattern: RegExp): number {
  return source.match(pattern)?.length ?? 0;
}

function message(overrides: Record<string, unknown> = {}) {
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

describe('sessionStore.editMessage contract (R18-15 backend)', () => {
  it('exposes sessionActions.editMessage calling session_edit_message with the R18-15 payload', async () => {
    expect(SESSION_COMMANDS.editMessage).toBe('session_edit_message');
    expect(typeof sessionActions.editMessage).toBe('function');

    const messages = [
      message(),
      message({ id: 'm-assistant', role: 'assistant', content: 'old answer' }),
    ];
    sessionStore.setState({
      messagesBySession: new Map([['sess-1', messages]]),
      sessions: new Map([
        ['sess-1', { id: 'sess-1', cwd: '', createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z', sessionType: 'general_chat', hasUnread: false, status: 'completed', isRunning: false } as never],
      ]),
    });
    wsInvokeMock.mockResolvedValueOnce({
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited prompt',
      session: { id: 'sess-1', cwd: '', createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:05.000Z', sessionType: 'general_chat', status: 'working', isRunning: true, lastMessagePreview: 'edited prompt' },
      removed_message_ids: ['m-assistant'],
      reverted_files: [{ path: 'src/app.ts', action: 'restored' }],
      warnings: ['notes.md: no file operation recorded'],
      restarted: true,
      run_id: 'run-1',
    });

    const result = await sessionActions.editMessage('sess-1', 'm-user', ' edited prompt ', { revertCode: true, modelId: 'model-1' });

    expect(wsInvokeMock).toHaveBeenCalledTimes(1);
    const [command, params] = wsInvokeMock.mock.calls[0];
    expect(command).toBe('session_edit_message');
    expect(params).toMatchObject({
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited prompt',
      revertCode: true,
      model_id: 'model-1',
    });

    expect(result).toMatchObject({
      ok: true,
      restarted: true,
      revertedFiles: [{ path: 'src/app.ts', action: 'restored' }],
      warnings: ['notes.md: no file operation recorded'],
      removedMessageIds: ['m-assistant'],
    });

    const state = sessionStore.getState();
    const stored = state.messagesBySession.get('sess-1') ?? [];
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ id: 'm-user', content: 'edited prompt' });
    expect(state.runningSessions['sess-1']).toBe(true);
    expect(state.sessions.get('sess-1')?.status).toBe('working');
  });

  it('keeps the session idle when the backend reports restarted:false', async () => {
    sessionStore.setState({
      messagesBySession: new Map([['sess-1', [message(), message({ id: 'm-assistant', role: 'assistant', content: 'old' })]]]),
    });
    wsInvokeMock.mockResolvedValueOnce({
      session_id: 'sess-1',
      message_id: 'm-user',
      text: 'edited',
      session: { id: 'sess-1', cwd: '', createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:05.000Z', sessionType: 'general_chat', status: 'idle', isRunning: false },
      removed_message_ids: ['m-assistant'],
      reverted_files: [],
      warnings: [],
      restarted: false,
    });

    const result = await sessionActions.editMessage('sess-1', 'm-user', 'edited', { revertCode: false });

    expect(result.ok).toBe(true);
    expect(result.restarted).toBe(false);
    const state = sessionStore.getState();
    expect(state.runningSessions['sess-1']).toBe(false);
    expect(state.sessions.get('sess-1')?.status).toBe('idle');
  });

  it('rolls back the optimistic message truncation and running state when the command fails', async () => {
    const original = [
      message(),
      message({ id: 'm-assistant', role: 'assistant', content: 'old answer' }),
    ];
    sessionStore.setState({
      messagesBySession: new Map([['sess-1', original]]),
      runningSessions: { 'sess-1': false },
      sessions: new Map([
        ['sess-1', { id: 'sess-1', cwd: '', createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z', sessionType: 'general_chat', hasUnread: false, status: 'completed', isRunning: false } as never],
      ]),
    });
    wsInvokeMock.mockRejectedValueOnce(new Error('Only user messages can be edited'));

    const result = await sessionActions.editMessage('sess-1', 'm-assistant', 'nope');

    expect(result).toEqual({ ok: false, error: 'Only user messages can be edited' });
    const state = sessionStore.getState();
    expect(state.messagesBySession.get('sess-1')).toEqual(original);
    expect(state.runningSessions['sess-1']).toBe(false);
    expect(state.sessions.get('sess-1')?.status).toBe('completed');
    expect(state.sendErrors['sess-1']).toBe('Only user messages can be edited');
  });

  it('rejects empty input without calling the backend', async () => {
    await expect(sessionActions.editMessage('sess-1', 'm-user', '   ')).resolves.toEqual({
      ok: false,
      error: 'Message text is required',
    });
    expect(wsInvokeMock).not.toHaveBeenCalled();
  });
});

describe('MessageBubble edit entry', () => {
  it('renders the Edit button on user messages only when onEditMessage is wired and the bubble is not pending', () => {
    const withHandler = renderToStaticMarkup(
      createElement(MessageBubble, {
        role: 'user',
        content: 'Hello there',
        messageId: 'user-1',
        createdAt: '2026-01-01T12:34:00.000Z',
        onEditMessage: () => undefined,
      }),
    );
    expect(withHandler).toContain('data-testid="user-message-edit-button"');
    expect(withHandler).toContain('data-edit-message-button=""');
    expect(withHandler).toContain('aria-label="Edit message"');
    expect(countMatches(withHandler, /aria-label="Copy user message"/g)).toBe(1);
    expect(withHandler).toContain('<time');

    const withoutHandler = renderToStaticMarkup(
      createElement(MessageBubble, {
        role: 'user',
        content: 'Hello there',
        messageId: 'user-1',
        createdAt: '2026-01-01T12:34:00.000Z',
      }),
    );
    expect(withoutHandler).not.toContain('user-message-edit-button');

    const pending = renderToStaticMarkup(
      createElement(MessageBubble, {
        role: 'user',
        content: 'Pending text',
        messageId: 'user-2',
        status: 'pending',
        onEditMessage: () => undefined,
      }),
    );
    expect(pending).not.toContain('user-message-edit-button');

    const assistant = renderToStaticMarkup(
      createElement(MessageBubble, {
        role: 'assistant',
        content: 'Response',
        messageId: 'assistant-1',
        createdAt: '2026-01-01T12:34:00.000Z',
        onEditMessage: () => undefined,
      }),
    );
    expect(assistant).not.toContain('user-message-edit-button');
  });

  it('keeps the inline edit textarea contract with Enter to save and Escape to cancel', () => {
    const bubble = read('frontend/src/features/conversation/MessageBubble.tsx');
    expect(bubble).toContain('data-testid="user-message-edit"');
    expect(bubble).toContain('data-testid="user-message-edit-input"');
    expect(bubble).toContain('data-testid="user-message-edit-save"');
    expect(bubble).toContain('data-testid="user-message-edit-cancel"');
    expect(bubble).toContain('aria-label="Edit message"');
    expect(bubble).toContain("event.key === 'Enter' && !event.shiftKey");
    expect(bubble).toContain("event.key === 'Escape'");
    expect(bubble).toContain('onDoubleClick={editable && !editing ? startEditing : undefined}');
    expect(bubble).toContain('onEditMessage?: (messageId: string, nextText: string) => void;');
  });
});

describe('ConversationTimeline and ChatDetailPage edit flow', () => {
  it('forwards onEditMessage through the timeline into MessageBubble', () => {
    const timeline = read('frontend/src/features/conversation/ConversationTimeline.tsx');
    expect(timeline).toContain('onEditMessage?: (messageId: string, nextText: string) => void;');
    expect(timeline).toContain('onEditMessage={onEditMessage}');
  });

  it('edits inline without a pre-confirm dialog and offers a revert-files dialog afterwards', () => {
    const dialog = read('frontend/src/features/conversation/RevertCodeFilesDialog.tsx');
    expect(dialog).toContain('data-testid="revert-code-files-dialog"');
    expect(dialog).toContain('Revert code changes');
    expect(dialog).toContain('Select the files to revert.');
    expect(dialog).toContain('data-testid="revert-code-files-list"');
    expect(dialog).toContain('data-testid="revert-code-file-checkbox"');
    expect(dialog).toContain('data-testid="revert-code-files-cancel"');
    expect(dialog).toContain('data-testid="revert-code-files-confirm"');
    expect(dialog).toContain('disabled={busy || selected.length === 0}');
    expect(dialog).toContain('if (busy && !next) return;');

    const page = read('frontend/src/pages/ChatDetailPage.tsx');
    expect(page).not.toContain('<EditMessageDialog');
    expect(page).not.toContain('pendingEdit');
    expect(page).toContain('sessionActions.editMessage(sessionId, messageId, nextText, {');
    expect(page).not.toContain('revertCode,');
    expect(page).toContain('const files = result.revertibleFiles ?? [];');
    expect(page).toContain('if (files.length > 0) setRevertibleFiles(files);');
    expect(page).toContain('<RevertCodeFilesDialog');
    expect(page).toContain('open={revertibleFiles.length > 0}');
    expect(page).toContain('files={revertibleFiles}');
    expect(page).toContain('onConfirm={(selectedFiles) => void handleConfirmRevert(selectedFiles)}');
    expect(page).toContain('sessionActions.revertFiles(sessionId, selectedFiles)');
    expect(page).toContain('setRevertWarnings(result.warnings ?? []);');
    expect(page).toContain('data-testid="edit-message-revert-warnings"');
    expect(page).toContain('Some files could not be reverted:');
  });
});

describe('backend contract is owned by R18-15 (no duplicate implementation)', () => {
  it('keeps a single session_edit_message handler and no duplicate shared types', () => {
    const shared = read('shared/src/domain/sessions.ts');
    expect(shared).toContain("editMessage: 'session_edit_message'");
    expect(shared).toContain('EditSessionMessageResponse');
    expect(shared).not.toContain('EditMessageResponse');
    expect(shared).not.toContain('RevertedFileChange');
    expect(shared).not.toContain('unrevertable_files');

    const commands = read('backend/src/commands/sessions.ts');
    expect(countMatches(commands, /register\(SESSION_COMMANDS\.editMessage/g)).toBe(1);
    expect(commands).toContain('revertCode');
    expect(commands).not.toContain('unrevertable_files');

    const engine = read('backend/src/engine/index.ts');
    expect(engine).toContain('fileSnapshots');
    expect(engine).not.toContain('reuseUserMessageId');
    expect(engine).not.toContain('FILE_SNAPSHOT_COLLECTION');
  });

  it('store calls the R18-15 response fields', () => {
    const store = read('frontend/src/stores/sessionStore.ts');
    expect(store).toContain('SESSION_COMMANDS.editMessage');
    expect(store).toContain('EditSessionMessageResponse');
    expect(store).toContain('Array.isArray(response?.reverted_files) ? response.reverted_files : []');
    expect(store).toContain("Array.isArray(response?.warnings) ? response.warnings : []");
    expect(store).toContain('const restarted = response?.restarted === true;');
    expect(store).not.toContain('unrevertable_files');
  });
});
