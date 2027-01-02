# 54 — 对话时间线主容器（ConversationTimeline / LoadingRow / LoadingIndicator）

R4-03 交付：会话详情时间线主容器、加载行与加载指示三件套，对照原版
`Conversation-DTjFx5aJ.js`、`ConversationLoadingRow-DKNSjd_p.js`、`ConversationLoadingIndicator-DrloV1An.js`、
`streamingMarkdownBlocks-CjjtlgRy.js`、`ChatSessionShell-DQaf0MOT.js`、`sessionDisclosure-CTf4nkfc.js`。
详细对照见 `docs/research/54-conv-timeline.md`。

## 1. 文件与所有权

| 文件 | 状态 | 说明 |
|---|---|---|
| `frontend/src/features/conversation/ConversationTimeline.tsx` | 修改 | 时间线主容器、工具分组折叠、空态、加载/错误态、流式占位行 |
| `frontend/src/features/conversation/ConversationLoadingRow.tsx` | 新建 | `ConversationLoadingRow` + 文案推导/归一化函数 |
| `frontend/src/features/conversation/ConversationLoadingIndicator.tsx` | 新建 | `ConversationLoadingIndicator` + `formatElapsedSeconds` |

未改动 `MessageBubble.tsx` / `ToolCallRow.tsx` / `ThoughtRow.tsx` / `ModelChangeRow.tsx` / `types.ts` / `icons.tsx` / `index.ts`。

## 2. 组件契约

### ConversationTimeline（兼容既有 props）

```ts
interface ConversationTimelineProps {
  messages: ConversationMessage[];
  streaming?: boolean;
  sessionId?: string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onEditMessage?: (messageId: string, nextText: string) => void;
  emptyMessage?: string;
  hints?: readonly ReactNode[];   // 默认 DEFAULT_EMPTY_HINTS（10 条原版文案）
  maxVisibleToolCalls?: number;   // 默认 50（按连续工具组分别计算）
  className?: string;
}
```

行为：

- 加载态（`loading && messages.length === 0`）：`data-conversation-loading-surface` + `data-loading-active`，
  内部 `ConversationLoadingRow progressLabel="Resuming session"`（`data-testid="conversation-loading-row"`，无计时器）。
- 错误态（`error && messages.length === 0`）：`data-conversation-empty-state` + `role="alert"`；`Retry` 仅当
  `onRetry` 存在且 `isConnectionError(error)`（`./connectionError.ts`）时显示。
- 空态：`data-conversation-empty-state` + `data-testid="conversation-empty-state"`；`CopilotMarkIcon`(48, `text-muted opacity-15`) +
  `p[data-testid="session-hint-text"]`（10 条原版提示，`animate-onboarding-word-reveal`，`animationDelay: 80ms`，动画结束固化样式）；
  提示下标 = `sessionId` 字符码求和（原版 `Hi`，非定时轮播）；`emptyMessage` 覆盖文本；空态同时存在 `error` 时追加重试行，同样仅在连接异常时显示 `Retry`。
- 消息顺序：连续工具消息（`role='tool'` 或 `kind` 为 `tool_call`/`tool_result`）聚合为 `data-testid="tool-call-list"`
  的 `div.flex.flex-col`；组内超过 `maxVisibleToolCalls` 时隐藏最早的多余项，顶部显示
  `button[data-testid="tool-call-list-show-earlier"]`（`Show N earlier tool calls`）。点击后展开该组，
  `useEffect` 聚焦组内第一个可聚焦元素；无焦点目标时通过 `sr-only aria-live="polite"` 播报
  `Showing N earlier tool calls`。
- 行路由：`role='assistant'` 且 `kind` 为 `thought`/`reasoning`/`thinking` → `ThoughtRow`；
  `role='system'` 或 `kind` 为 `model_change`/`error` → `ModelChangeRow`；其余 → `MessageBubble`
  （`streaming` 只传给最后一条助手消息；同时透传 `attachments={message.attachments}` 与 `onEditMessage`）。
- 流式占位：`streaming` 且最后一条消息不是助手行时，在活动列末尾渲染
  `div[data-conversation-loading-surface][data-loading-active][data-conversation-row-layout]` →
  `div.min-h-0.overflow-hidden[data-conversation-row-layout]` → `ConversationLoadingRow`（`Working`，带计时器）。
- 有消息时的 `error` 渲染 `conversation-error-banner`；最后一条为错误且存在 `onRetry` 时显示 `Retry`——两者都仅在
  `isConnectionError(error)` / `isConnectionError(lastMessage.content)` 时渲染。`message_completed` 不驱动会话结束，
  仅 `turn_end` / `idle` / `aborted` 结算流式消息并结束 running（见 `features/chats/chatEvents.ts` 与
  `108-sw7-conversation-fixes.md`）。

### ConversationLoadingRow

```ts
interface ConversationLoadingRowProps {
  presentation?: 'session' | 'agent'; // 默认 session
  isCoordinator?: boolean;
  progressLabel?: string | null;
  currentIntent?: string | null;
  fallbackLabel?: string;
  showThinkingWhenNoIntent?: boolean;
  isResuming?: boolean;
  compacting?: boolean;
  deliveryUncertain?: boolean;
  pluginPreparation?: string | null;
  runningCallLabel?: string | null;
  startedAt?: number | string | null;
  workStartedAt?: number | null;
  showTimer?: boolean;                // 默认 true
  showSpinner?: boolean;              // 默认 true
  hasRunningAgents?: boolean;
  detail?: string;                    // 原版 labelTooltip，重建为 title
  testId?: string;                    // 默认 conversation-loading-row
  className?: string;
  ariaLabel?: string;
}
```

导出纯函数：`normalizeLoadingLabel`（`create session(s)` → `Starting session…`，`create workspace` → `Preparing session`）、
`meaningfulLoadingLabel`、`deriveConversationLoadingLabel`（按原版 `Ar` 优先级：`Delivery unconfirmed` > `pluginPreparation` >
`Resuming project/session` / `Compacting conversation…` > presentation 键顺序 > 兜底 `Working`/`Thinking`/`fallbackLabel`）。

### ConversationLoadingIndicator

```ts
interface ConversationLoadingIndicatorProps {
  as?: ElementType;                  // 默认 'div'
  ariaLabel?: string;
  className?: string;
  label?: string;
  labelTooltip?: string;
  labelClassName?: string;
  wrapLabel?: boolean;
  layout?: 'inline' | 'centered';    // 默认 inline
  testId?: string;
  startedAt?: number | string | null;
  workStartedAt?: number | null;
  clearTimerOnUnmount?: boolean;
  showTimer?: boolean;               // 默认 true
  showSpinner?: boolean;             // 默认 true
  timerClassName?: string;
  timerPosition?: 'leading' | 'trailing'; // 默认 leading
  spinnerSlotClassName?: string;     // 默认 size-[13px]
  inlinePaddingClassName?: string;   // 默认 py-1
}
```

- 根 class：`flex items-center [justify-center] text-body-ui leading-body-ui text-muted` + 内边距 + `gap-2`（有计时器或标签时）+ className。
- 子元素：spinner 槽（`flex shrink-0 items-center justify-center` + `size-[13px]`；svg `size-full animate-spin text-muted motion-reduce:animate-none`）→
  前置计时器 → 标签 `span.min-w-0[labelClassName] > span.truncate|break-words` → 后置（有标签时 `span[aria-hidden] ·`）计时器。
- `formatElapsedSeconds`：`Ns` / `Nm Ms` / `Hh Mm Ss`；计时器每 1s 刷新，起点 `workStartedAt ?? startedAt ?? mountTime`。

## 3. 验收

- `npx tsc --noEmit -p frontend/tsconfig.json`：0 错误。
- 文案逐字核对：`Resuming session`、`Resuming project`、`Preparing session`、`Starting session`、`Compacting conversation…`、
  `Delivery unconfirmed`、`Thinking`、`Working`、`Show N earlier tool calls`、`Showing N earlier tool calls`、`Retry`、
  `Copy user message`、`Copy assistant message`、`Pending`、`Incomplete response`、`Scroll to bottom`、`No output`、
  `No content`、`No error details`、10 条空态提示。
- DOM/testid 核对：`conversation-empty-state`、`session-hint-text`、`conversation-loading-row`、
  `conversation-recent-activity`、`tool-call-list`、`tool-call-list-show-earlier`、`conversation-error-banner`、
  `conversation-retry-button`、`data-conversation-empty-state`、`data-conversation-loading-surface`、`data-loading-active`、
  `data-conversation-row-layout`、`data-selection-boundary="conversation-transcript"`、`data-transcript-session-id`。
- 校正：空态提示不是 6 秒轮播；原版按 `sessionId` 字符码求和在 10 条提示中选择，R4-03 已按原版实现并在 research 54 说明。
- SW7 / R18 校正：`Retry` 仅连接异常；状态栏不再有 `Stop` / `Retry`（`54-conv-status.md`）。

## 4. 限制

- 未重建 3D 点阵 canvas agent loader（原版 `ConversationLoadingIndicator` 的 `Dt` / `loader.worker-*`）。
- 工具调用分组仍为连续工具消息聚合，未重建 `tool-group` / `view-group` / `office-file-group` / `image-group`、任务卡与详情面板。
- 流式 Markdown 渐进块冻结（`markdown-progressive-processing`）未迁移；`MarkdownLite` 为单遍解析，围栏与流式光标已由 `MarkdownLite` 处理。
- 虚拟化、framer-motion 展开/收起动画、bottom spacer、focus frame 未纳入。
- 未修改 `features/conversation/index.ts`（不在 R4-03 所有权内），如需从包入口导出新组件由后续集成步骤处理。
