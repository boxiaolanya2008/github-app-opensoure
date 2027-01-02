# 108 — SW7 对话界面修复（2027-01-02）

任务：SW7 对话界面 7 项问题修复的调研与登记。范围：只写文档（`docs/research/108-sw7-conversation-fixes.md`、
`docs/subsystems/108-sw7-conversation-fixes.md` 及 SW7 涉及的既有文档），不改 `frontend/`、`backend/`、`shared/`、
`tests/` 源码。登记 slug：`sw7-conversation-fixes`。

合并基线：master 提交范围 `b3ef3cb..3dc7016`，对应 PR #681 / #683 / #686 / #687 / #688，
issue #682 / #684 / #685 / #689（PR #687 无对应 issue）。

## 1. 需求与根因

| # | 用户问题 | 根因（修复前） |
|---|---|---|
| 1 | 底部状态栏 `Stop` 按钮多余 | `ConversationStatusBar` 在 busy 状态渲染 `conversation-status-stop`（R18 已删 `conversation-status-retry`，但 Stop 仍在） |
| 2 | `Retry` 在不该出现时出现（配额/工具/模型错误） | 所有错误统一显示 Retry，未区分连接类失败 |
| 3 | 改模型 / 思考等级 / 上下文 / 模式后刷新页面选择丢失 | 状态栏只做本地乐观状态；`chat-send-error` 等路径未调用 `session_set_preferences`，后端 `SetSessionPreferencesParams` 缺少 `mode` |
| 4 | 工具调用轮数被上限截断 | `backend/src/engine/index.ts` 存在 `MAX_TOOL_ROUNDS`（12 轮）与超限后的汇总轮 |
| 5 | 编辑历史消息流程繁琐且会丢掉后续上下文 / 不能按文件回退 | 编辑前必须弹 `EditMessageDialog` 二选一；后端只返回 `reverted_files`，没有可回退文件清单，也无法在删除 trailing 消息后再回退 |
| 6 | 正常回复被误判为会话结束，文本被拆成「开始/中间/结束」多段或合并 | `chatEvents.ts` 的 `message_completed` 参与结束判定；文本分段边界未覆盖工具行/非 assistant 文本段 |
| 7 | 携带图片的消息发送后图片不可见 | `chatEvents.ts` 丢弃 `attachments`（含 `images`/`files` 旧字段）；`MessageBubble` 不接收/渲染附件 |
| 额外 | 工具卡片 / 文件预览行号错乱（换行、错位） | `ViewTool` 行号列宽度未含 padding 且 `break-all` 会拆数字；行内不是 `items-start`；`ConversationFilePreview` 行号列缺 `whitespace-nowrap` |

## 2. 落盘位置（按需求）

### 2.1 状态栏 Stop 移除 + Retry 仅连接异常（PR #681 / issue #682）

- `frontend/src/features/conversation/ConversationStatusBar.tsx`：删除 `conversation-status-stop` 渲染与
  `StopGlyph`/`showStop`/`handleStop`；`onStop?`、`onRetry?` 作为兼容 prop 保留但不再渲染按钮；
  `error/failed/stopped/cancelled/canceled/interrupted` 只显示状态点与标签（`Failed`/`Stopped`/`Interrupted`）。
- `frontend/src/features/conversation/connectionError.ts`（新增）：`CONNECTION_ERROR_PATTERN` 与 `isConnectionError(text)`；
  非字符串/空白返回 `false`；命中 `ETIMEDOUT`、`ECONNREFUSED`、`ECONNRESET`、`ENOTFOUND`、`EAI_AGAIN`、`ENETUNREACH`、
  `ECONNABORTED`、`EPIPE`、`ECONN`、`timed out`、`error sending request`、`connection (error|closed|refused|reset|lost)`、
  `client error (Connect)`、`WebSocket connection lost`、`WebSocket transport`、`transport unavailable`、
  `Failed to connect to`、`socket hang up`、`network error`、`fetch failed`。
- `frontend/src/features/conversation/ConversationTimeline.tsx`：`canRetry = typeof onRetry === 'function' && isConnectionError(error)`；
  空态错误行、`conversation-error-banner`、最后一条错误行下的 `Retry` 均只在连接异常时渲染；
  最后一条错误行附加判断 `isConnectionError(lastMessage?.content)`。
- `frontend/src/features/conversation/ConversationErrorRow.tsx`：`connectionFailure = category ∈ {network, timeout} || isConnectionError(rawText)`；
  `showRetry = typeof onRetry === 'function' && connectionFailure`；按钮仍是 `conversation-error-retry-button`（`Try again`）。
- `frontend/src/pages/ChatDetailPage.tsx`：`chat-send-error` 内 `Retry`（`chat-retry-send`）仅 `isConnectionError(sendError)`；
  供应商配置错误仍走 `Open Settings → Model providers`（`chat-error-open-settings`）。
- 仍保留的非对话级 Retry（不属于本项）：状态栏上下文用量拉取失败 `status-context-retry`、
  模型目录加载失败菜单项 `conversation-status-menu-retry`、会话加载失败 `chat-session-retry`、
  通用 `MessageActions` 的 `message-retry-button`（`MessageBubble` 未装配）。

### 2.2 工具轮次上限移除 + 偏好保存 + 可回退文件（PR #683 / issue #684）

- `backend/src/engine/index.ts`：删除 `MAX_TOOL_ROUNDS`、`TOOL_ROUND_LIMIT_SUMMARY_INSTRUCTION` 与超限汇总轮；
  主工具循环为 `for (;;)`，每轮请求都带 `tools`，直到模型返回 `toolCalls.length === 0` 或取消/失败/销毁。
- `shared/src/domain/sessions.ts`：
  - `SetSessionPreferencesParams` / `UpdateSessionParams` 接受 `model`/`model_id`/`modelId`、
    `reasoningEffort`/`reasoning_effort`、`contextWindow`/`context_window`、
    `mode`/`currentMode`/`current_mode`/`session_mode`。
  - `SESSION_COMMANDS.editMessage = 'session_edit_message'`、`revertMessageFiles = 'session_revert_files'`、
    `setSessionPreferences = 'session_set_preferences'`；`SESSION_PENDING_REVERT_KV_KEY = 'sessions:pending-revert'`。
  - `EditSessionMessageResponse` 增加 `revertible_files: RevertibleFile[]`；新增 `RevertSessionFilesParams`
    （`session_id`、`message_id?`、`files`/`paths`）与 `RevertSessionFilesResponse`
    （`{ session_id, reverted_files, warnings }`）。
- `backend/src/commands/sessions.ts`：
  - `session_set_preferences` / `update_session` 持久化 model、`reasoningEffort`、`contextWindow`、`mode`（写入
    `currentMode`），返回更新后的会话并广播 `session_updated`；带 `mode` 时额外广播 `session_mode_changed`。
  - `session_edit_message` 默认（未传 `revertCode:true`）替换用户消息文本并删除其后全部消息/上下文（`messages`、
    `session_messages` 集合），不自动改文件；响应带 `removed_message_ids`、`revertible_files`、`restarted`；
    未同时回退时把 trailing 可回退目标写入 KV `sessions:pending-revert`（`stashPendingRevert`）；`revertCode:true`
    保持旧行为（按 engine 工具执行前快照立即回退并返回 `reverted_files`）。
  - `session_revert_files`：按 `files` 只回退选中文件；目标来自 `message_id` 之后的 trailing 消息，省略
    `message_id` 覆盖整个会话；trailing 消息已被删除时回退到 `sessions:pending-revert` 暂存；
    每回退一个文件即从暂存移除；未匹配路径返回 `<path>: no file operation recorded` 警告。
- `backend/src/engine/index.ts`：Write/Edit/Delete 执行前保存 `fileSnapshots` 到工具消息。
- 测试：`tests/sw4-swarm-errors.test.ts`（轮次上限移除）、`tests/s18-swarm-mcp-docs.test.ts`（引擎无
  `MAX_TOOL_ROUNDS` 且含 `for (;;)`）、`tests/round18-edit-backend.test.ts`、`tests/round10-session-prefs.test.ts`。

### 2.3 前端偏好恢复 + inline 编辑 + RevertCodeFilesDialog（PR #688 / issue #689）

- `frontend/src/pages/ChatDetailPage.tsx`：
  - 挂载后从 `session.currentMode` 恢复 `mode`；模型选择由 `derivedModelId`/`selectedModelId` 从会话与模型目录恢复。
  - `handleSelectModel` → `sessionActions.setSessionPreferences(sessionId, { modelId })`；
    `handleSelectMode` → `{ mode: nextMode }`（失败回滚本地 `mode`）；
    `handleSelectEffort` → `{ reasoningEffort }`；`handleSelectContextWindow` → `{ contextWindow }`；
    `sendMessage` 携带 `modelId/mode/reasoningEffort/contextWindow/attachments`；
    `ConversationStatusBar` 接收 `selectedModelId`、`reasoningEffort`、`contextWindow`、`running`、`onSelect*`、`onModeChange`。
  - 编辑：`handleEditMessage` 直接调用 `sessionActions.editMessage(sessionId, messageId, nextText, { modelId })`，
    不再弹 `EditMessageDialog`；若响应 `revertibleFiles` 非空则打开 `RevertCodeFilesDialog`；
    `handleConfirmRevert` 调 `sessionActions.revertFiles(sessionId, selectedFiles)`；两处 `warnings` 统一显示在
    `edit-message-revert-warnings`（`Some files could not be reverted: …`）。
- `frontend/src/stores/sessionStore.ts`：
  - `setSessionPreferences` 支持 `modelId`、`mode`、`reasoningEffort`、`contextWindow`，乐观更新 + 失败回滚；
    请求字段 `model_id`+`model`、`mode`、`reasoningEffort`、`contextWindow`。
  - `editMessage` 乐观截断本地消息到被编辑消息并在成功后更新文本，按 `restarted` 设置 `running/status`，
    失败回滚消息与运行态并写 `sendErrors`；返回 `revertibleFiles`（`normalizeRevertibleFiles` 接受字符串或
    `{ path }`，去重保序）。
  - `revertFiles(sessionId, files)` → `wsInvoke('session_revert_files', { session_id, files })`；
    空文件列表直接返回 `{ ok: false, error: 'Files are required', … }`；返回 `{ ok, revertedFiles, warnings }` 或失败 `{ ok:false, error }`。
- `frontend/src/features/conversation/RevertCodeFilesDialog.tsx`（新增）：props
  `{ open, files, busy?, onOpenChange, onConfirm(selectedFiles) }`；标题 `Revert code changes`，
  data-testid `revert-code-files-dialog` / `revert-code-files-list` / `revert-code-file-checkbox` /
  `revert-code-files-cancel` / `revert-code-files-confirm`（`Revert selected files`）；
  复选框默认全部未选，未选或 busy 时确认禁用；busy 时禁止关闭。
- `frontend/src/features/conversation/EditMessageDialog.tsx`：文件保留但 `ChatDetailPage` 不再引用（`<EditMessageDialog`
  与 `pendingEdit` 已移除）。
- `frontend/src/features/conversation/MessageBubble.tsx`：inline 编辑状态（`editing`/`draft`）；用户气泡非 pending 且
  有 `messageId` 且传入 `onEditMessage` 时显示 `user-message-edit-button`；编辑态 `user-message-edit` /
  `user-message-edit-input` / `user-message-edit-save`(`Save`) / `user-message-edit-cancel`(`Cancel`)；
  Enter 或 Ctrl/Cmd+Enter 保存，Esc 取消，双击气泡也可进入编辑；文本未变不触发保存。
- `frontend/src/features/conversation/ConversationTimeline.tsx`：`onEditMessage` 与 `attachments` 透传给 `MessageBubble`。
- 测试：`tests/round18-edit-ui.test.ts`、`tests/round18-edit-message.test.ts`（PR #687 对齐新流程）、
  `tests/round10-session-prefs.test.ts`。

### 2.4 附件渲染 + 分段/会话结束语义（PR #686 / issue #685）

- `frontend/src/features/chats/chatEvents.ts`：
  - `normalizeAttachmentEntry` / `normalizeAttachmentList`：兼容旧字段
    `name/filename/fileName/file_name/title`、`path/filePath/file_path`、`mimeType/mime_type/mime/contentType/content_type`、
    `dataUrl/data_url/data`、`url/uri`、`thumbnail`、`size/sizeBytes/size_bytes`、`kind/type`；字符串 `data:image` 视为图片；
    从 data URL 推断 `mimeType`，`image/*` 推断 `kind: 'image'`。
  - `normalizeStoredMessages` 读取 `attachments` / `images` / `files`；`user_message` 事件合并 `data.attachments` /
    `images` / `files`，后续事件无附件时保留已有附件。
  - 文本分段：同 `messageId` 在工具行或非 assistant 文本行之后续写时拆为 `<messageId>::seg:N`，保证
    `text(工具前) → tool → text(中间) → tool → text(结束)` 顺序与独立完成态。
  - 结束语义：`message_completed` 只完成该条消息，不设置 `running:false`；`status` 的 `turn_start` 保持
    `running:true`；`turn_end` / `aborted` / `idle` 才结算流式消息（`cancelled`/`error`/`interrupted:true` → `interrupted`，
    否则 `complete`）并 `running:false`。
- `frontend/src/features/conversation/types.ts`：`ConversationAttachment` 增加 `dataUrl`、`mime`、`thumbnail`（原有
  `id/name/filename/path/mimeType/size/url/kind`）。
- `frontend/src/features/conversation/MessageBubble.tsx`：新增 `attachments?: ConversationAttachment[]`；用户气泡正文
  下方渲染 `user-message-attachments`（`mt-2 flex flex-wrap items-center gap-2`）：图片缩略图
  `user-message-attachment-image`（`size-16 rounded-small object-cover`，src 取 `thumbnail`/`dataUrl`/`url` 或 data/http/blob path），
  其余为文件芯片 `user-message-attachment-chip`（`max-w-[200px] truncate`）；pending/乐观用户消息同样渲染。
- 后端：`backend/src/engine/index.ts` 持久化用户消息 `attachments` 并在 `user_message` 事件携带 `attachments ?? []`；
  `backend/src/commands/sessions.ts` 的 `create_session` / `send_message` 透传 `params.attachments`；
  模型输入由 `collectModelAttachments(message.attachments)` 生成 `images`。
- 测试：`tests/sw7-message-attachments.test.ts`（15 用例：规范化、实时事件、渲染、分段顺序、不误判结束）。

### 2.5 行号错乱（commit 5fc2f88 / 3dc7016）

- `frontend/src/features/conversation/ViewTool.tsx`：行号列 `style={{ width: \`calc(${gutterWidth} + 12px)\` }}`，
  class 含 `shrink-0 select-none whitespace-nowrap pr-3 text-right text-muted tabular-nums`；
  行容器 `flex items-start`；代码列保持 `min-w-0 flex-1 whitespace-pre-wrap break-all`。
- `frontend/src/features/conversation/ConversationFilePreview.tsx`：行号列 `sticky left-0 shrink-0 select-none whitespace-nowrap …`，
  每个行号 `min-h-[1lh] whitespace-nowrap px-2 tabular-nums`；代码行 `min-h-[1lh] px-2 whitespace-pre`。
- 测试：`tests/sw7-line-numbers.test.ts`（4 用例）。

## 3. 对照原版的取舍

- 状态栏删 Stop 与 `Retry` 仅连接异常，是用户明确要求，不再严格对齐原版 bundle 的 `Stop` 按钮（`CopilotRefStatusProvider` 的 `ls`）与 `Retry` 按钮（`Conversation` 的 `Ld`）。`tests/r9a-status-bar.test.ts` 与 `tests/round18-remove-retry.test.ts` 固定新行为。
- 编辑消息改为「即时替换 + 事后按文件勾选回退」，不同于 R18 的 `EditMessageDialog` 先确认再回退；后端仍保留 `revertCode:true` 分支与 `reverted_files` 返回以兼容旧调用。
- 附件渲染复用 `ConversationAttachment` 类型，但 `MessageBubble` 内联实现的缩略图/芯片与 `Attachments.tsx` 的 `MessageAttachments` 独立；`Attachments.tsx` 未被删除。

## 4. 限制与未覆盖

- 状态栏 `onStop` / `onRetry` prop 仅为兼容保留，无渲染效果；若后续清理调用方可一并删除。
- `EditMessageDialog.tsx` 成为未被页面引用的遗留组件，未删除（不在 SW7 文件范围）。
- `session_revert_files` 依赖工具执行前快照与 `messages` 集合中的工具记录；旧数据无快照时返回 `keep` 警告，不强行回退。
- 附件图片来自 data URL / URL / 路径；本地绝对路径未做预览代理，仅显示芯片。
- 模型列表加载失败菜单里的 `Retry`（`conversation-status-menu-retry`）与上下文拉取 `status-context-retry` 保留，因为它们是数据重载而非会话重试。
- `docs/INDEX.md` 的 S108 行与 `docs/COVERAGE.md` 的 `R108` 需由 `tools/audit-coverage.mjs` 所有者补充 `DOMAINS` 后重新生成；本任务不改该工具。
