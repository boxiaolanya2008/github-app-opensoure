# S09 子系统 — 会话详情与对话时间线（Conversation）

实现目录：`frontend/src/features/conversation/`、页面 `frontend/src/pages/ChatDetailPage.tsx`。
调研记录：`docs/research/09-conversation.md`。

## 1. 职责

- 渲染单个会话的消息时间线：用户气泡、助手 markdown 正文、思考行、工具调用折叠行、模型变更/系统行。
- 通过 `sessionStore`（`sessionActions.loadSessionMessages` 等，内部调用 `loadSessionDetail` 与 `session_event` 归约）读取会话元数据与消息，实时流式更新由 `sessionStore` 承接。
- 保持加载、空、错误三态与「Show N earlier tool calls」折叠、滚动到底部交互。
- 页面壳层：顶部标题栏（标题 + `Run` 播放按钮 + `Toggle panel` 右侧面板开关）与底部覆盖式 composer 区
  （`conversation-composer-area`、`conversation-status-area`，接入 `features/composer` 的 `MessageComposer`，
  `Steer this session…` 占位、底部 `${sessionId}/${modelLabel}` + 模式 + 状态圆点）。

仅前端；不修改后端命令与共享协议。

## 2. 文件与导出

| 文件 | 导出 | 说明 |
|---|---|---|
| `ConversationTimeline.tsx` | `ConversationTimeline`, `ConversationTimelineProps`（默认+具名） | 时间线列表、三态、工具调用折叠 |
| `MessageBubble.tsx` | `MessageBubble`, `MessageBubbleProps` | `role: 'user' \| 'assistant' \| 'system'` 消息气泡与操作行 |
| `ToolCallRow.tsx` | `ToolCallRow`, `ToolCallRowProps` | 工具调用折叠行 + 输出面板 |
| `ThoughtRow.tsx` | `ThoughtRow`, `ThoughtRowProps` | 思考行（`Thinking` / `Thought for Ns`） |
| `ModelChangeRow.tsx` | `ModelChangeRow`, `ModelChangeRowProps` | 系统/模型变更行 |
| `MarkdownLite.tsx` | `MarkdownLite`, `MarkdownLiteProps` | 安全 markdown 渲染（段落/标题/列表/引用/代码块/行内样式/安全链接） |
| `conversationApi.ts` | `loadSessionDetail`, `applySessionEvent`, `normalizeConversationMessage(s)`, `sortMessages`, `SessionDetail`, `AppliedSessionEvent` | RPC 容错加载与事件归约 |
| `connectionError.ts` | `CONNECTION_ERROR_PATTERN`, `isConnectionError` | 连接类错误判定（SW7：`Retry` 仅连接异常显示） |
| `RevertCodeFilesDialog.tsx` | `RevertCodeFilesDialog`, `RevertCodeFilesDialogProps` | 编辑消息后按文件勾选回退（SW7，`revert-code-files-dialog`） |
| `format.ts` | `formatTimestamp`, `formatFullTimestamp`, `formatThoughtDuration`, `formatDurationMs`, `truncateCommand`, `capitalizeFirst`, `formatModelName` | 时间/思考时长/工具标签格式化 |
| `icons.tsx` | `ThoughtBalloonIcon`, `TerminalIcon`, `FileIcon`, `SearchIcon`, `ToolIcon`, `ChevronRightIcon`, `CopyIcon`, `ArrowDownIcon`, `ModelIcon` | 内联 SVG 图标（`currentColor`） |
| `types.ts` | `ConversationMessage`, `ConversationRole`, `ConversationMessageKind`, `ConversationSessionSummary`, `ConversationSessionEvent` | 前端领域类型 |
| `index.ts` | 上述全部再导出 | 统一入口 |

页面 `ChatDetailPage.tsx` 默认导出组件：

- `useParams<{ chatId: string }>()` 取 `chatId` 作为 `session_id`。
- 状态来自 `sessionStore`：`session`、`messages`（`messagesBySession`）、`running`（`runningSessions`）、`messagesLoaded`、`messagesLoading`、`messagesError`、`sendErrors`、`models`、`activeModelId`；组件本地状态为 `showScrollToBottom` 与 `mode`。
- 挂载/切换 `sessionId` 时调用 `sessionActions.setActiveSession`、`loadSession`、`loadSessionMessages`、`loadModels`；`session_event` 订阅与归一化在 `frontend/src/stores/sessionStore.ts` 与 `frontend/src/features/chats/chatEvents.ts`。
- 滚动：接近底部（<48px）时新消息自动吸底；离开底部显示 `aria-label="Scroll to bottom"` 按钮；滚动容器带 `data-testid="conversation-body"` 与 `data-viewport-at-bottom`，末尾含 `conversation-bottom-spacer`（height 184）为覆盖式 composer 预留高度。
- 顶部标题栏（`data-testid="conversation-header"`）：左侧会话标题（`text-body-medium font-medium text-default`）；右侧 `conversation-header-actions` 含
  `Run` 按钮（原版 `DEFAULT_SMALL_BUTTON_CLASS` + `PlayIcon`）与 `Toggle panel` 按钮（`GHOST_ICON_BUTTON_CLASS` + `SidebarPanelIcon`，读写 `uiStore.rightPanel`）。
- 底部 composer 区（`data-testid="conversation-composer-area"`）：`MessageComposer`（`surface="chat"`、`showFooter={false}`、`placeholder="Steer this session…"`（U+2026）、`mode` 受控、`models={composerModels}`、`busy={running}`、`onStop` 调 `abortRun`、`onSend` 调 `sendMessage`）；无模型时输入框上方显示 `chat-no-provider-notice`（`Open Settings → Model providers`）；发送失败显示 `chat-send-error`（仅 `isConnectionError(sendError)` 时显示 `Retry`/`chat-retry-send`，模型配置错误时附 `chat-error-open-settings`）；输入框下方是 `ConversationStatusBar`（SW7 起不再渲染 `Stop`/`Retry` 按钮，见 `54-conv-status.md`），传入 `selectedModelId`、`reasoningEffort`、`contextWindow`、`running`、`onSelectModel`/`onSelectEffort`/`onSelectContextWindow`/`onModeChange`；选择通过 `sessionActions.setSessionPreferences` 持久化（模型、思考等级、上下文长度、模式），加载后从会话记录恢复；编辑消息产生的回退警告显示在 `edit-message-revert-warnings`，可回退文件列表打开 `RevertCodeFilesDialog` 并通过 `sessionActions.revertFiles`（`session_revert_files`）按文件回退。
- 顶部 `Run` 按钮当前绑定 `scrollToBottom('smooth')`；右侧 `RightPanelToggle` 打开 changes 面板。

## 3. 组件契约

### ConversationTimeline

```ts
interface ConversationTimelineProps {
  messages: ConversationMessage[];
  streaming?: boolean;
  sessionId?: string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onEditMessage?: (messageId: string, nextText: string) => void;
  emptyMessage?: string;          // 覆盖空态提示文案
  hints?: readonly ReactNode[];   // 默认 DEFAULT_EMPTY_HINTS（10 条原版池畔提示）
  maxVisibleToolCalls?: number;   // 默认 50
  className?: string;
}
```

- `ConversationMessage` 必填 `{ id, role, content }`，可选 `kind/toolName/toolCallId/arguments/result/success/status/modelId/createdAt/durationMs/thoughtMs/startedAt/completedAt/sessionId/attachments`；与 `{id, role, content, kind?, toolName?, createdAt}[]` 兼容。
- 工具调用超过 `maxVisibleToolCalls` 时隐藏最早的多余工具行，顶部显示 `Show N earlier tool calls`（`data-testid="tool-call-list-show-earlier"`）；点击展开全部并写入 `aria-live="polite"` 公告 `Showing N earlier tool calls`。
- 三态：
  - `loading && messages.length === 0` → `data-conversation-loading-surface`，spinner + `Resuming session`（`data-testid="conversation-loading-row"`）。
  - `error && messages.length === 0` → `data-conversation-empty-state` + `role="alert"` + 可选 `Retry` 按钮（`onRetry` 存在且 `isConnectionError(error)`）。
  - 非加载且无消息 → `data-conversation-empty-state`：`CopilotMarkIcon`（48，`text-muted opacity-15`）+ `p[data-testid="session-hint-text"]`（`DEFAULT_EMPTY_HINTS` 10 条池畔提示，按下标 `sessionId` 字符码求和选取，不轮播，含 `<code>/</code>` 与 `<code>@</code>`）；有 `error` 时在下方追加 `role="alert"` 重试行（同样仅连接异常显示 `Retry`）。
- 行路由规则：`role === 'tool'` 或 `kind` 为 `tool_call`/`tool_result` → `ToolCallRow`；`role === 'assistant'` 且 `kind` 为 `thought`/`reasoning`/`thinking` → `ThoughtRow`；`role === 'system'` 或 `kind` 为 `model_change`/`error` → `ModelChangeRow`（传 `kind`）；其余 → `MessageBubble`。
- 时间线根容器：`w-full pt-[10px] pb-6`、`data-selection-boundary="conversation-transcript"`、`data-transcript-session-id`；行容器 `pr-6 pb-4 pl-5[data-conversation-row-layout]`；消息列 `data-conversation-recent-activity` + `data-testid="conversation-recent-activity"` + `data-streaming-recent`。

### MessageBubble

```ts
interface MessageBubbleProps {
  role: 'user' | 'assistant' | 'system';
  content: string;
  messageId?: string;
  createdAt?: string;
  streaming?: boolean;
  status?: string;
  className?: string;
  attachments?: ConversationAttachment[];
  onEditMessage?: (messageId: string, nextText: string) => void;
}
```

- 用户消息附件（SW7）：正文下方 `user-message-attachments`；图片 `user-message-attachment-image`（`size-16` 缩略图），其余 `user-message-attachment-chip`；pending 消息也渲染。详见 `54-conv-message-bubble.md`。
- 用户消息编辑（SW7）：操作行 `user-message-edit-button` 进入气泡内 textarea（`user-message-edit-input` / `user-message-edit-save` / `user-message-edit-cancel`），Enter 或 Ctrl/Cmd+Enter 保存，Esc 取消；保存触发 `onEditMessage(messageId, nextText)`，由页面调用 `session_edit_message` 并直接替换原消息、截断后续上下文。
- 用户：`group/message my-2 flex w-full justify-end` 行，内层 `w-fit min-w-0 max-w-full`，气泡 class 逐字来自原版 `vO`：
  `w-fit max-w-full text-body-medium font-normal rounded-large ml-auto bg-muted text-default [--inline-code-background:var(--background-color-neutral-muted)] px-3 py-2.5`，
  属性 `data-user-message-bubble=""`、`data-markdown-compact=""`、`data-selectable="true"`；`data-testid="user-message-actions"` 按原版 `Hhe` 在悬停/聚焦行时淡入（`group-hover/message` + `group-focus-within/message`，`pointer-events-none opacity-0`），内含 `span.relative.inline-flex.items-center.gap-1`，等待中（`status="pending"`）在 `right-full mr-2` 显示 `Pending`，否则显示 `Sent` 上下文时间戳；复制按钮 `aria-label="Copy user message"`、`description="Copy"`、复制后 `title="Copied"`。
- 助手：`group/reasoning-activity` 内 `div.py-2[data-assistant-message-id][data-entities="text"][data-markdown-compact][data-markdown-breakout][data-selectable][data-a11y-chat-announcement="conversation"]`，markdown 根带 `prose` 与原版 `pe` 排版类；流式时末尾显示 `animate-pulse` 光标；流式且无内容时显示 `Working`（`assistant-message-pending`）；`interrupted`/`cancelled` 且已有内容时显示 `Incomplete response`（`assistant-message-interrupted`，`text-body-small text-muted`）；`error`/`failed` 时正文红色；`data-testid="assistant-message-actions"` 悬停淡入，显示 `Response sent` 上下文时间戳与 `Copy assistant message`（`description="Copy response"`）。

### ThoughtRow

```ts
interface ThoughtRowProps {
  content: string;
  isActive?: boolean;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  thoughtMs?: number;
  defaultCollapsed?: boolean; // 默认 true
  announcementId?: string;
  createdAt?: string;
}
```

- 外层 `group-has-[[data-grouped-leading-reasoning]]/reasoning-activity:hidden[data-standalone-reasoning][data-entities="reasoning"]`，内层 `data-testid="assistant-reasoning-progress"`（`data-a11y-chat-announcement="reasoning"`、`data-a11y-announcement-id`、`data-streaming`）→ 按钮 `data-disclosure-row-button` + `data-testid="assistant-reasoning-toggle"`（图标 + `Thinking` 或 `Thought for Ns`；进行中且折叠时追加 `·` + 首行摘要 `text-disabled`；结束后显示时间；`aria-expanded`）→ 展开体 `data-testid="assistant-reasoning-body"` > `ml-[6.5px] border-l border-muted pl-4` > markdown。
- 时长优先取 `durationMs`/`thoughtMs`，否则由 `startedAt`/`completedAt` 按原版规则计算（缺失或 `end <= start` 记 1s）。

### ToolCallRow

```ts
interface ToolCallRowProps {
  id?: string;
  toolName?: string;
  content?: string;
  arguments?: unknown;
  result?: unknown;
  success?: boolean;
  status?: string;
  createdAt?: string;
  label?: string;
  defaultOpen?: boolean; // 默认 false
}
```

- 外层 `data-testid="tool-call-row"`，项 `data-testid="tool-call-list-item"` + `data-tool-call-list-item-key` + `data-a11y-announcement-id`，内层按工具类型渲染原版 testid：`bash-tool-call` / `view-tool-call` / `edit-tool-call` / `search-tool-call` / `generic-tool-call`，并带 `data-a11y-chat-announcement`（`cli-command`、`file-read`、`file-create`/`file-edit`、`code-search`/`tool-call`、`tool-call`）；触发按钮带 `data-disclosure-row-button` 与 `aria-expanded`，运行中尾部 `…`。
- 参数解析顺序：`arguments` 对象 → `arguments`/`content` JSON 字符串。
- 标签规则（对齐原版）：bash/shell/terminal/command/run_command 等 → 有 `description` 时首字母大写描述，否则 `Bash`，折叠时附 `truncateCommand(command)`（60 字符）等宽预览；view/read/read_file/list_dir 等 → `View ${basename(path)}`；edit/write/write_file/create_file 等 → `Create ${basename}`（create/write/write_file）或 `Edit ${basename}`；grep/search/search_files/find → `Searched` + 截断 pattern（缺失 `pattern missing`）；其余为人类可读工具名（`_`/`-` 转空格并首字母大写）或 `label` 覆盖。
- 展开面板：`data-testid="tool-call-output"`，`mt-1 w-full overflow-hidden rounded-medium border border-muted bg-default`；头部显示工具名（`font-mono`）与状态（`Running`/`Failed`/`Cancelled`/`Completed`）；bash 显示 `$ ` 前缀命令（`(no command provided)` 兜底），其余显示参数 JSON（`tool-call-arguments`）；输出区（`tool-call-result`，标题 `Output`）空态为 `Running...` / `No error details`（失败）/ `No content`（view）/ `No output`；错误文本 `tool-call-error` 红色；失败时自动展开并在折叠态显示 `tool-call-error-preview`。结果形状兼容字符串、`{ output | content | text | result }` 与 `{ ok, output, error }`。

### ModelChangeRow

```ts
interface ModelChangeRowProps {
  text?: string;
  modelName?: string;
  previousModelName?: string;
  createdAt?: string;
  kind?: string; // 'model_change' | 'error' | 'system'
}
```

- 文本优先取 `text`；否则 `previousModelName` 存在时为 `Model changed from ${prev} to ${next}`，否则 `Model changed to ${next}`（`next` 缺省 `Auto`）。
- 结构对齐原版 `l5`：`conversation-message-row[data-role="system"]` 内 `flex items-start gap-2 text-body-ui leading-body-ui`（错误 `text-danger`，其余 `text-muted`），图标容器 `relative flex h-(--leading-body-ui) w-3.5 shrink-0 items-center justify-center`，正文 `div.min-w-0[data-selectable="true"]` + 可选时间。
- `kind === 'model_change'` → `data-testid="model-change-notice"` + `data-a11y-chat-announcement="model-change"`；`kind === 'error'` → `data-testid="system-error-row"`；其余 → `data-testid="system-notice-row"`。

## 4. 数据加载与事件归约

`loadSessionDetail(sessionId, options)`：

1. 并行执行会话元数据与消息读取（均带 10s 超时，透传 `signal`；Abort 立即抛出）。
2. 会话元数据命令顺序：`get_session_state` → `get_session`；从 `session` 字段或顶层归一化 `{ id, title, cwd, workspaceId, repositoryId, model, status, createdAt, updatedAt }`。
3. 消息命令顺序：`list_session_messages` → `get_session_messages` → `get_session_history` → `list_messages`，参数 `{ session_id }`；
   响应支持数组或 `{ messages | items | records | history | data.messages | data.items | result.messages }`；
   若返回的是原版事件历史（数组或 `{ events | history.events | data.events | result.events }`），则通过 `applySessionEvent` 折叠为消息。
4. 消息归一化兼容 camelCase 与 snake_case（`sessionId/session_id`、`toolName/tool_name`、`toolCallId/tool_call_id`、`createdAt/created_at/timestamp`、`durationMs/duration_ms/thoughtMs/thought_ms`），role 缺失时按 kind 推断。
5. 若会话与消息均未取到且存在错误，抛出首个错误供页面进入错误态；若会话成功但没有任何消息命令可用，返回 `{ messages: [], messagesAvailable: false }`（页面展示空态）。

`applySessionEvent(messages, sessionId, event)` 支持的事件：

| `event.type` | 归约行为 | `streaming` 返回 |
|---|---|---|
| `user.message` | upsert `role='user'`，`id = data.messageId` | 不变 |
| `assistant.turn_start` | 无消息变更 | `true` |
| `tool.execution_start` | upsert `tool:<toolCallId>`，`kind='tool_call'`，`status='running'`，`content = JSON(args)` | `true` |
| `tool.execution_complete` | 按 `toolCallId` 更新 `success/status/result` | 不变 |
| `assistant.message_delta` | upsert 流式助手消息并拼接 `deltaContent`（已 complete 的消息忽略 delta） | `true` |
| `assistant.message` | upsert 助手消息并置 `status='complete'` | 不变 |
| `assistant.turn_end` | 无消息变更 | `false` |
| `session.model_change` | 追加 `role='system', kind='model_change'`，文本按原版 `tCe` 分支：`Model changed [from X] to Y` / `Model will change ...` / `Changing model ...` / `Queued: Model will change ...` / `Limit reached. Model changed ...`（`cause=rate_limit_auto_switch`）/ `Content policy refusal. Model changed ...`（`cause=refusal_fallback`）/ `Auto switched ...`（`observedUnderAuto`）；有 `selectionReason` 时为 `${reason} · From X` | 不变 |
| `session.error` | 追加 `role='system', kind='error'`（`Something went wrong` 兜底） | `false` |
| `session.idle` / `session.abort` | 将仍为 `streaming` 的消息置为 `interrupted` | `false` |

消息归一化时，`role='system'` 且内容匹配 `Model changed` / `Model will change` / `Changing model` / `Queued: Model` / `Limit reached. Model changed` / `Content policy refusal. Model changed` / `Auto switched` 的消息会被标为 `kind='model_change'`，由 `ModelChangeRow` 渲染。

## 5. 样式与结构保真

- 所有 class 均取自原版压缩产物或原版 CSS（Tailwind v4 产物 `App-qt0aIhk0.css` / `main-DsiH8pLb.css`），未新增设计令牌或自写 CSS 文件。
- 使用原版布局属性 `[data-conversation-row-layout]`、`data-selection-boundary="conversation-transcript"`、`data-transcript-session-id`、`data-conversation-empty-state`、`data-conversation-loading-surface`、`data-conversation-session-id`。
- 关键 `data-testid`：`conversation-body`、`conversation-message-row`、`user-message-bubble`、`user-message-actions`、`assistant-message-actions`、`assistant-reasoning-progress`、`assistant-reasoning-toggle`、`assistant-reasoning-body`、`tool-call-list-show-earlier`、`tool-call-list-item`、`tool-call-row`、`tool-call-output`、`tool-call-arguments`、`tool-call-result`、`tool-call-error`、`bash-tool-call`、`view-tool-call`、`edit-tool-call`、`search-tool-call`、`generic-tool-call`、`model-change-notice`、`system-error-row`、`system-notice-row`、`session-hint-text`、`conversation-recent-activity`、`conversation-loading-row`。
- 文案全部为原版英文（`Resuming session`、`Thinking`、`Thought for Ns`、`Show N earlier tool calls`、`Copy user message`、`Copy assistant message`、`Pending`、`Incomplete response`、`Working`、`Scroll to bottom`、`Model changed to ...`、`No output`、`No content`、`No error details` 等）。

## 6. 与其它子系统的接口

- 路由：redo-02 的 `frontend/src/router/routes.tsx` 将 `/chats/:chatId` 映射到 `ChatDetailPage` 默认导出。
- 传输：`@/protocol/client` 的 `wsInvoke`、`onServerEvent`；错误类型来自 `@shared/protocol`。
- Composer：`@/features/composer` 的 `MessageComposer`、`MODE_LABELS`、`ComposerMode`/`ComposerAttachment`/`ComposerModelOption` 类型；发送/停止分别调用 `send_message` / `abort_session`（缺命令时在 composer 下方 `role="alert"` 显示错误）。
- 壳层/状态：`@/shell/classes`（`DEFAULT_SMALL_BUTTON_CLASS`、`GHOST_ICON_BUTTON_CLASS`）、`@/shell/icons`（`PlayIcon`、`SidebarPanelIcon`）、`@/stores/uiStore`（`rightPanel.isOpen` / `toggleRightPanel`）。
- 后端会话命令：`backend/src/commands/sessions.ts` 提供 `get_session_state` / `get_session`，并已注册 `list_session_messages`（别名 `get_session_messages`），参数 `{ session_id }`，返回 `{ session_id, messages }`，读取 records collection `messages`（engine 的 `StoredMessage`）与 `session_messages`（seed 消息），按 `sessionId` 过滤、`createdAt` 升序 + id 排序并去重；前端 `loadSessionDetail` 优先调用该命令，并继续兼容 `get_session_history` / `list_messages` 候选与 `session_event` 实时流。
- 引擎：`backend/src/engine/index.ts` 的 `session_event` 事件名与 `StoredMessage` 字段与 `applySessionEvent` / `normalizeConversationMessage` 对齐。

## 7. 验证

- `npx tsc --noEmit -p frontend/tsconfig.json`：0 错误。
- 未运行其它前端测试（仓库当前无该 feature 的单元测试）。

## 8. 限制

- 无虚拟化：长会话全量渲染；无原版 framer-motion 过渡动画。
- 未还原工具调用分组面板（`tool-call-group`、`view-group`、`office-file-group`、`image-group`）、`tool-call-meta` 元信息表、任务卡、排队消息区、侧聊天与 fork 历史。
- 工具调用输出为通用折叠卡片，不是原版按工具类型的专用结果查看器（文件 diff 查看器、终端 shell 卡片、图片网格等）。
- 消息读取依赖 `list_session_messages`；若运行环境未注册任何消息命令，首次加载显示空态，之后仅能通过实时 `session_event` 看到新回合消息。

## 9. v3 功能补全与 T13 对齐

- 工具调用卡片（`ToolCallRow.tsx`）：头部显示工具图标、原版词汇标签、`data-testid="tool-call-status"` 状态（Running 带 spinner / Completed / Failed / Cancelled）、时间与展开箭头；按原版分派 `bash-tool-call` / `view-tool-call` / `edit-tool-call` / `search-tool-call` / `generic-tool-call`；展开后显示工具名（`font-mono`）、bash `$ ` 命令或参数 JSON（`tool-call-arguments`）、输出/错误（`tool-call-result` / `tool-call-error`，红色）；失败时自动展开并显示 `tool-call-error-preview`；结果形状兼容字符串、`{ output | content | text | result }` 与 `{ ok, output, error }`（`backend/src/agent/tools.ts` 的 `ToolExecutionResult`）。
- 空态（`ConversationTimeline`）：`CopilotMarkIcon` + `session-hint-text`（`DEFAULT_EMPTY_HINTS` 10 条池畔提示，按下标 `sessionId` 字符码求和选取，不轮播）；`emptyMessage` 可覆盖提示文本，`hints` 可替换提示列表。
- 错误与重试：有消息时 `error` 渲染为 `conversation-error-banner`（连接异常时带 `conversation-retry-button`）；最后一条为错误行时也在其下显示 `Retry`（仅 `isConnectionError`）；空态错误同样仅连接异常保留 `Retry`（SW7 / PR #681）。状态栏不再渲染 `Stop`/`Retry`（`54-conv-status.md`）。
- `MessageBubble`：助手流式且内容为空显示 `Working`（`assistant-message-pending`）；`status` 为 `error`/`failed` 时正文红色；`interrupted`/`cancelled` 且已有内容时显示 `Incomplete response`（`assistant-message-interrupted`）；用户 `status="pending"` 显示 `Pending`；用户/助手时间戳与复制按钮悬停淡入。
- `ThoughtRow`：进行中折叠显示 `·` + 首行摘要；触发按钮带 `data-disclosure-row-button`。
- `ModelChangeRow`：`model-change-notice` / `system-error-row` / `system-notice-row`；`applySessionEvent` 的 `session.model_change` 覆盖原版 `tCe` 全部分支。
- `applySessionEvent` 兼容两套事件名与平铺/`data` 包裹负载：`message_delta` ≡ `assistant.message_delta`、`message_completed` ≡ `assistant.message`、`tool_call` ≡ `tool.execution_start`、`tool_result` ≡ `tool.execution_complete`（支持 `ok`/`success`/`error` 推断状态）、`status`（working/running/streaming → streaming；idle/completed/done/error/interrupted/cancelled → 结算并停止流式）、`error` ≡ `session.error`；`turn_end` 结算 running 工具为 complete。
- 无假消息/演示数据：本 feature 不内置任何会话或工具结果；消息与工具事件全部来自 `list_session_messages` / `get_session_messages` 与 `session_event`。
- 页面集成（`ChatDetailPage`）：`ConversationTimeline` 传入 `messages`、`streaming={running}`、`sessionId`、`loading`、`error={messagesError}`、`onRetry={handleRetryLoad}`、`onEditMessage={handleEditMessage}`。

## 10. SW7 对话界面修复（2026-01-02，已合并）

详见 [108-sw7-conversation-fixes.md](108-sw7-conversation-fixes.md) 与 `docs/research/108-sw7-conversation-fixes.md`。本章只列与 S09 直接相关的变化：

- 状态栏删除 `Stop` 按钮；时间线错误横幅 / 最后一条错误行 / 空态错误行的 `Retry` 仅在 `isConnectionError` 时显示（`connectionError.ts`，PR #681 / issue #682）。
- 消息流（`frontend/src/features/chats/chatEvents.ts`）：`normalizeStoredMessages` 与 `user_message` 事件规范化 `attachments`（旧字段 `filename`/`mime_type`/`data_url`/`images`/`files` 兼容）；同一 `messageId` 在工具行或非助手文本行后续写拆为 `<messageId>::seg:N`；`message_completed` 不再结束会话，仅 `turn_end`/`aborted`/`idle` 结算流式消息并结束 running（PR #686 / issue #685）。
- 用户消息附件在 `MessageBubble` 渲染（`user-message-attachments` / `user-message-attachment-image` / `user-message-attachment-chip`），`ConversationTimeline` 透传 `attachments`。
- 编辑历史消息：`MessageBubble` inline 编辑 → `sessionStore.editMessage` 调 `session_edit_message`；响应 `revertible_files` 非空时页面打开 `RevertCodeFilesDialog`，用户勾选后 `sessionStore.revertFiles` 调 `session_revert_files` 按文件回退；页面不再渲染 `EditMessageDialog`（PR #683 / #687 / #688，issue #684 / #689）。
- 模型 / 思考等级 / 上下文长度 / 模式通过 `sessionActions.setSessionPreferences` 写入 `session_set_preferences` 并在重载后从会话记录恢复。
- 行号错乱：`ViewTool` 行号列 `calc(gutter + 12px)` + `whitespace-nowrap`、行 `flex items-start`；`ConversationFilePreview` 行号列 `whitespace-nowrap`（commit 5fc2f88 / 3dc7016，`tests/sw7-line-numbers.test.ts`）。
