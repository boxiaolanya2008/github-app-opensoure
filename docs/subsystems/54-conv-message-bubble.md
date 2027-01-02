# 54 — 消息气泡（用户 / 助手呈现与悬停操作行）

对应任务：R4-04。实现文件：`frontend/src/features/conversation/MessageBubble.tsx`；
调研记录：`docs/research/54-conv-message-bubble.md`。

## 1. 职责

`MessageBubble` 渲染会话时间线中的单条消息行（`role: user | assistant | system`），对外导出
`MessageBubble`、`MessageBubbleProps`（默认导出同名组件），调用方为
`ConversationTimeline.tsx`，props 保持兼容：`role`、`content`、`messageId?`、`createdAt?`、
`streaming?`、`status?`、`className?`；SW7 新增 `attachments?: ConversationAttachment[]` 与
`onEditMessage?: (messageId: string, nextText: string) => void`（见 `108-sw7-conversation-fixes.md`）。

## 2. 用户消息

- 行：`group/message my-2 flex w-full justify-end`，
  `data-testid="conversation-message-row"`、`data-role="user"`、`data-status`、`data-entities="row"`。
- 气泡：`data-testid="user-message-bubble"`、`data-user-message-bubble`、`data-markdown-compact`、
  `data-selectable="true"`；class 为
  `w-fit max-w-full text-body-medium font-normal rounded-large px-3 py-2.5`，
  默认变体 `ml-auto bg-muted text-default [--inline-code-background:var(--background-color-neutral-muted)]`，
  等待中（`status` 为 `pending`/`optimistic`）变体
  `ml-auto border-overlay border-overlay-dashed bg-default text-default opacity-75`。
- 正文由 `MarkdownLite` 渲染（内层 `[data-markdown-root]`），长文本 `wrap-anywhere` 换行，不做折叠。
- 操作行：`data-testid="user-message-actions"` 悬停/聚焦淡入（`group-hover/message`、
  `group-focus-within/message`、150ms）；左侧绝对定位区显示 `Pending` 或时间戳；
  复制按钮 `aria-label="Copy user message"`、`title` 为 `Copy`/`Copied`。
- 附件（SW7）：气泡正文下方 `data-testid="user-message-attachments"`（`mt-2 flex flex-wrap items-center gap-2`）；
  图片缩略图 `data-testid="user-message-attachment-image"`（`size-16 rounded-small object-cover`，src 取 `thumbnail` / `dataUrl` / `url` / data·http·blob 路径），
  其余文件芯片 `data-testid="user-message-attachment-chip"`（`max-w-[200px] truncate`）；pending/乐观消息同样渲染。
- inline 编辑（SW7）：非 pending、有 `messageId` 且传入 `onEditMessage` 时，操作行显示 `user-message-edit-button`
  （`Edit`）；点击或双击气泡进入编辑态，气泡替换为 `user-message-edit` 内含 `user-message-edit-input` textarea 与
  `user-message-edit-cancel`（`Cancel`）/ `user-message-edit-save`（`Save`）；Enter 或 Ctrl/Cmd+Enter 保存，Esc 取消；
  文本未变不触发 `onEditMessage`。编辑态不渲染附件容器。

## 3. 助手消息

- 行：`group/message flex w-full justify-start`，`data-role="assistant"`，
  `data-status` 为 `status ?? (streaming ? 'streaming' : 'complete')`。
- 正文容器：`py-2`（失败状态追加 `text-danger`），带
  `data-assistant-message-id`、`data-entities="text"`、`data-markdown-compact`、
  `data-markdown-breakout`、`data-selectable="true"`、`data-a11y-chat-announcement="conversation"`，
  非流式且有 `messageId` 时 `data-a11y-announcement-id={messageId}`。
- 状态：
  - `streaming && content.length === 0`：渲染 `p.text-body-ui.leading-body-ui.text-muted[data-testid="assistant-message-pending"]`，文案 `Working`。
  - `status` 为 `interrupted`/`cancelled`、非流式且有正文：在正文后渲染
    `p.text-body-small.text-muted[data-a11y-chat-announcement="conversation"]`，文案 `Incomplete response`，
    `data-a11y-announcement-id="${messageId}::incomplete"`。
- 操作行：有正文或 `createdAt` 时渲染，外层 `-mt-1 flex items-center gap-2`，
  内层 `flex min-w-0 items-center gap-1`，工具条 `data-testid="assistant-message-actions"`
  含 `has-[[aria-expanded=true]]` / `has-[[aria-pressed=true]]` 保持可见规则；
  复制按钮 `aria-label="Copy assistant message"`、`title` 为 `Copy response`/`Copied`；
  时间戳包裹在 `span.ml-1.flex.min-w-0.items-center.pl-1`，class
  `max-w-72 shrink truncate rounded-tiny! text-body-small text-muted`。
- 复制反馈：复制成功切换为内联对勾图标并保持 1500ms，与 `Copied` 提示一致。

## 4. 系统消息

保留原有简化分支：`data-role="system"`，正文 `text-body-ui leading-body-ui text-muted` + 可选时间戳。
时间线与 `ModelChangeRow` 继续承担模型变更/错误/系统通知的专用渲染。

## 5. 验证

- `npx tsc --noEmit -p frontend/tsconfig.json` 通过。
- 未改动 `MarkdownLite.tsx`、`icons.tsx`、`format.ts`；SW7 在 `types.ts` 的 `ConversationAttachment` 增加 `dataUrl` / `mime` / `thumbnail`，并同步 `ConversationTimeline.tsx` 透传 `attachments` 与 `onEditMessage`。
- SW7 测试：`npx vitest run tests/sw7-message-attachments.test.ts tests/round18-edit-ui.test.ts tests/round18-edit-message.test.ts`。

## 6. 已知限制

见 `docs/research/54-conv-message-bubble.md` §4–§5：未还原书签/更多操作菜单（gist、fork、费用）、
排队消息编辑/移除、相对时间 tooltip，以及富 markdown（KaTeX/mermaid/代码高亮）。SW7 已渲染用户消息的图片缩略图与
文件芯片，但 `MessageBubble` 不直接使用 `Attachments.tsx` 的 `MessageAttachments`（图片预览对话框、复制路径/链接、
`+N more` 折叠仍只在 `MessageAttachments` 中）；助手消息不渲染附件。
