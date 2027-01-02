# S108 子系统 — SW7 对话界面修复（Conversation fixes）

调研记录：`docs/research/108-sw7-conversation-fixes.md`。登记 slug：`sw7-conversation-fixes`。
范围：只汇总 SW7 的 7 项修复与行号修复的需求、契约、落盘位置与测试，不改 `frontend/`、`backend/`、`shared/`、
`desktop/` 源码。合并基线：master `b3ef3cb..3dc7016`，PR #681 / #683 / #686 / #687 / #688，
issue #682 / #684 / #685 / #689（PR #687 无对应 issue）。

## 1. 职责

- 会话底部状态栏：删除 `Stop` 按钮；错误消息行 / 时间线错误态的 `Retry` 仅在连接异常时显示。
- 工具调用：后端引擎移除工具轮次上限，循环直到模型不再返回 `toolCalls`。
- 会话偏好：模型 / 思考等级 / 上下文长度 / 模式在会话内持久化并在重载后恢复。
- 编辑历史消息：直接替换原消息并截断后续上下文；有代码改动时按文件勾选回退（`RevertCodeFilesDialog` +
  `session_revert_files`）。
- 消息流：保留并规范化用户消息 `attachments`（图片缩略图 / 文件芯片）；修复回复分段与「会话结束」误判。
- 工具卡片 / 文件预览：行号列不换行、不错位。

## 2. 交付边界

| 层 | 主要位置 |
|---|---|
| 状态栏 Stop/Retry（T1） | `frontend/src/features/conversation/ConversationStatusBar.tsx`、`connectionError.ts`（新增）、`ConversationTimeline.tsx`、`ConversationErrorRow.tsx`、`MessageActions.tsx`（Retry 未装配变更）、`frontend/src/pages/ChatDetailPage.tsx` |
| 后端引擎/偏好/回退（T3） | `backend/src/engine/index.ts`、`backend/src/commands/sessions.ts`、`shared/src/domain/sessions.ts` |
| 前端偏好/编辑/回退（T2） | `frontend/src/pages/ChatDetailPage.tsx`、`frontend/src/stores/sessionStore.ts`、`frontend/src/features/conversation/MessageBubble.tsx`、`ConversationTimeline.tsx`、`RevertCodeFilesDialog.tsx`（新增）、`EditMessageDialog.tsx`（页面不再引用） |
| 附件/分段（T4） | `frontend/src/features/chats/chatEvents.ts`、`frontend/src/features/conversation/types.ts`、`MessageBubble.tsx`、`backend/src/engine/index.ts`、`backend/src/commands/sessions.ts` |
| 行号 | `frontend/src/features/conversation/ViewTool.tsx`、`frontend/src/features/conversation/ConversationFilePreview.tsx` |
| 测试 | `tests/sw7-message-attachments.test.ts`、`tests/sw7-line-numbers.test.ts`、`tests/round18-remove-retry.test.ts`、`tests/round18-edit-backend.test.ts`、`tests/round18-edit-ui.test.ts`、`tests/round18-edit-message.test.ts`、`tests/round10-session-prefs.test.ts`、`tests/sw4-swarm-errors.test.ts`、`tests/s18-swarm-mcp-docs.test.ts` |
| 文档登记 | `docs/research/108-sw7-conversation-fixes.md`、`docs/subsystems/108-sw7-conversation-fixes.md`、`docs/subsystems/09-conversation.md`、`54-conv-status.md`、`54-conv-errors.md`、`54-conv-timeline.md`、`54-conv-message-bubble.md`、`docs/PLAN.md`、`docs/SPEC.md`、`docs/ISSUES.md`、`docs/PR.md`、`docs/INDEX.md`、`README.md`、`README-ZH.md`、`CHANGELOG.md`（3.15.0） |

## 3. 关键契约

### 3.1 连接错误判定（`connectionError.ts`）

```ts
export const CONNECTION_ERROR_PATTERN: RegExp;
export function isConnectionError(text: string | null | undefined): boolean;
```

- 空白/非字符串 → `false`；匹配 `ETIMEDOUT`、`ECONNREFUSED`、`ECONNRESET`、`ENOTFOUND`、`EAI_AGAIN`、`ENETUNREACH`、
  `ECONNABORTED`、`EPIPE`、`ECONN`、`timed out`、`error sending request`、`connection (error|closed|refused|reset|lost)`、
  `client error (Connect)`、`WebSocket connection lost`、`WebSocket transport`、`transport unavailable`、
  `Failed to connect to`、`socket hang up`、`network error`、`fetch failed`。
- 配额（`Monthly AI credits exhausted`）、速率限制、工具失败、模型非法响应返回 `false`。

### 3.2 状态栏

- `ConversationStatusBar` 不再渲染 `conversation-status-stop` / `conversation-status-retry`；`onStop?`、`onRetry?`
  仅为调用方兼容保留。失败/停止/中断只显示状态点与标签（`Failed` / `Stopped` / `Interrupted`）。
- 仍保留 `status-context-retry`（上下文用量重载）与 `conversation-status-menu-retry`（模型目录加载失败）。
- `ConversationTimeline`：空态错误行、`conversation-error-banner`、最后一条错误行下的 `conversation-retry-button`
  仅当 `onRetry` 存在且 `isConnectionError(error | lastMessage.content)`。
- `ConversationErrorRow`：`conversation-error-retry-button`（`Try again`）仅当 `category ∈ {network, timeout}` 或
  `isConnectionError(rawText)`。
- `ChatDetailPage`：`chat-send-error` 的 `chat-retry-send` 仅 `isConnectionError(sendError)`；
  供应商配置错误仍显示 `chat-error-open-settings`。

### 3.3 引擎与偏好

- `backend/src/engine/index.ts` 无 `MAX_TOOL_ROUNDS` / `TOOL_ROUND_LIMIT_SUMMARY_INSTRUCTION`；工具循环 `for (;;)`，
  每轮请求携带 `tools`，`toolCalls.length === 0` 时正常完成（`turn_end` + `session.idle` + `completed`），
  取消/失败/销毁退出。
- `SESSION_COMMANDS.setSessionPreferences = 'session_set_preferences'`、`SESSION_COMMANDS.editMessage = 'session_edit_message'`、
  `SESSION_COMMANDS.revertMessageFiles = 'session_revert_files'`。
- `SetSessionPreferencesParams` / `UpdateSessionParams` 支持 `model`/`model_id`、`reasoningEffort`、`contextWindow`、
  `mode`/`currentMode`；保存后广播 `session_updated`，带 `mode` 时额外广播 `session_mode_changed`（`SESSION_EVENTS.modeChanged`）。
- `session_edit_message` 返回 `removed_message_ids`、`revertible_files: RevertibleFile[]`、`reverted_files`、`warnings`、`restarted`；
  默认不传 `revertCode` 时只替换文本并删除后续消息/上下文，可回退目标暂存于 KV `sessions:pending-revert`。
- `session_revert_files`：`{ session_id, message_id?, files }` → `{ session_id, reverted_files, warnings }`；
  省略 `message_id` 覆盖整个会话；trailing 已删除时使用 `sessions:pending-revert` 暂存；按路径精确匹配。

### 3.4 前端编辑与回退

- `sessionStore.setSessionPreferences(sessionId, { modelId?, mode?, reasoningEffort?, contextWindow? })`：
  乐观更新会话记录（`modelId/model`、`currentMode`、`reasoningEffort`、`contextWindow`），失败回滚并抛出。
- `sessionStore.editMessage(sessionId, messageId, text, { modelId?, revertCode?, restart? })`：乐观截断到目标消息，
  成功后更新文本并按 `restarted` 设置状态；返回 `{ ok, revertedFiles, revertibleFiles: string[], warnings, restarted, removedMessageIds, session }`。
- `sessionStore.revertFiles(sessionId, files)` → `{ ok, revertedFiles, warnings }`；空列表返回 `Files are required`。
- `RevertCodeFilesDialog`：`{ open, files, busy?, onOpenChange, onConfirm(selectedFiles) }`；复选框默认未选；
  `revert-code-files-dialog` / `revert-code-files-list` / `revert-code-file-checkbox` / `revert-code-files-cancel` /
  `revert-code-files-confirm`（`Revert selected files`）；未选或 busy 时确认禁用，busy 时不可关闭。
- `MessageBubble` inline 编辑：`user-message-edit-button`（非 pending、有 `messageId`、有 `onEditMessage`）、
  `user-message-edit` / `user-message-edit-input` / `user-message-edit-save`（`Save`）/ `user-message-edit-cancel`（`Cancel`）；
  Enter 或 Ctrl/Cmd+Enter 保存，Esc 取消，文本未变不触发保存；`ChatDetailPage` 不再渲染 `EditMessageDialog`。

### 3.5 附件与分段

- `ConversationAttachment` 字段：`id?`、`name?`、`filename?`、`path?`、`mimeType?`、`mime?`、`dataUrl?`、`size?`、`url?`、
  `thumbnail?`、`kind?`。
- `chatEvents.normalizeStoredMessages` 与 `user_message` 事件规范化附件；后续事件无附件时保留已有附件。
- `MessageBubble`：用户气泡正文下方 `user-message-attachments`（`mt-2 flex flex-wrap items-center gap-2`）；
  图片 `user-message-attachment-image`（`size-16 rounded-small object-cover`），其余 `user-message-attachment-chip`；
  pending/乐观消息同样渲染。
- 分段：同 `messageId` 在工具行 / 非 assistant 文本行后继续写入时拆为 `<messageId>::seg:N`。
- 结束语义：`message_completed` 不设置 `running:false`；仅 `status` 事件的 `turn_end` / `aborted` / `idle` 结算
  流式消息并结束 running（`cancelled`/`error`/`interrupted:true` → `interrupted`，否则 `complete`）。

### 3.6 行号

- `ViewTool`：`style={{ width: \`calc(${gutterWidth} + 12px)\` }}`，行号列 `shrink-0 select-none whitespace-nowrap pr-3 text-right text-muted tabular-nums`，
  行 `flex items-start`，代码列 `min-w-0 flex-1 whitespace-pre-wrap break-all`。
- `ConversationFilePreview`：行号列 `whitespace-nowrap`（`conversation-file-preview-line-numbers`），
  行号 `min-h-[1lh] whitespace-nowrap px-2 tabular-nums`，代码行 `min-h-[1lh] px-2 whitespace-pre`。

## 4. 验证命令

```bash
npx vitest run tests/sw7-message-attachments.test.ts tests/sw7-line-numbers.test.ts
npx vitest run tests/round18-remove-retry.test.ts tests/round18-edit-backend.test.ts tests/round18-edit-ui.test.ts tests/round18-edit-message.test.ts
npx vitest run tests/round10-session-prefs.test.ts tests/sw4-swarm-errors.test.ts tests/s18-swarm-mcp-docs.test.ts
npx tsc --noEmit -p frontend/tsconfig.json
npm run typecheck -w shared && npm run typecheck -w backend
```

## 5. 状态

已合并 master（commit 范围 `b3ef3cb..3dc7016`）；PR #681 / #683 / #686 / #687 / #688 均为 `merged`（2027-01-02）。
`tools/audit-coverage.mjs` 未登记 S108（非本任务 files_owned），`docs/COVERAGE.md` 未含 R108；`docs/INDEX.md` 手工追加
S108 行，后续由该工具所有者补 `DOMAINS` 后重新生成。
