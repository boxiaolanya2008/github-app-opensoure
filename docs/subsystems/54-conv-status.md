# S54 子系统 — 对话状态栏与用量摘要（Conversation Status & Usage）

实现目录：`frontend/src/features/conversation/`。
调研记录：`docs/research/54-conv-status.md`。

## 1. 职责

- 展示会话进行中/失败/停止状态、当前模型与耗时，以及模型/思考等级/上下文/模式选择入口。
- 展示 token 与 context 用量摘要，支持紧凑展示、展开分段明细与超限配色警告。
- 仅前端纯展示组件；不读取全局 store，不发送 RPC，不修改共享类型。会话切换通过回调交给页面写入
  `session_set_preferences`（见 `108-sw7-conversation-fixes.md`）。

## 2. 文件与导出

| 文件 | 导出 | 说明 |
|---|---|---|
| `ConversationStatusBar.tsx` | `ConversationStatusBar`, `ConversationStatusBarProps`, `ConversationStatus`, `formatElapsedMs`, `STATUS_BAR_SURFACE_STYLE` | 状态栏（状态文案、模型/模式/思考等级/上下文菜单、耗时） |
| `UsageSummary.tsx` | `UsageSummary`, `UsageSummaryProps`, `ConversationUsage`, `formatTokenCount`, `formatContextLimit`, `formatUsagePercent`, `usagePercentToneClass` | token/context 用量摘要 |

## 3. 组件契约

### ConversationStatusBar

```ts
type ConversationStatus =
  | 'idle' | 'starting' | 'creating' | 'working' | 'running' | 'streaming'
  | 'thinking' | 'generating' | 'retrying' | 'stopping'
  | 'error' | 'failed' | 'stopped' | 'cancelled' | 'canceled' | 'interrupted'
  | 'completed' | 'done'
  | (string & {});

interface ConversationStatusBarProps {
  status: ConversationStatus;
  model?: string | null;
  selectedModelId?: string;
  sessionId?: string;
  sessionTitle?: string;
  mode?: ComposerMode | (string & {});
  modeLabel?: string;
  running?: boolean;
  elapsedMs?: number;
  models?: ComposerModelOption[];
  reasoningEffort?: ConversationEffort | (string & {}) | null;
  effortOptions?: ConversationEffort[];
  contextWindow?: number | null;
  contextWindowOptions?: number[];
  onSelectModel?: (modelId: string) => void;
  onSelectEffort?: (effort: ConversationEffort | null) => void;
  onSelectContextWindow?: (contextWindow: number | null) => void;
  onModeChange?: (mode: ComposerMode) => void;
  modes?: ComposerMode[];
  persistMode?: boolean;
  onOpenToolPermissions?: () => void;
  onOpenModelSettings?: () => void;
  onStop?: () => void;   // 兼容保留，不渲染按钮
  onRetry?: () => void;  // 兼容保留，不渲染按钮
  className?: string;
}
```

- 状态文案：进行中 `Working…` / `Generating…` / `Thinking…` / `Retrying…` / `Stopping…` / `Starting…` / `Creating…`；空闲 `Idle`；失败 `Failed`；停止 `Stopped`；中断 `Interrupted`；完成 `Done`。
- 进行中状态（`starting|creating|working|running|streaming|thinking|generating|retrying|stopping`）显示旋转指示器与 `StreamingIndicator`；`busy` 时状态标签 `sr-only`。
- **不再渲染 `Stop` 按钮**（SW7 / PR #681）：`conversation-status-stop`、`StopGlyph`、`showStop`、`handleStop` 已移除；`onStop` 仅为兼容调用方保留，传入也不渲染。
- **不再渲染 `Retry` 按钮**（R18-08 与 SW7）：`conversation-status-retry`、`showRetry` 已移除；`error|failed|stopped|cancelled|canceled|interrupted` 只显示状态点与标签；`onRetry` 仅为兼容保留。错误重试在时间线错误行 / 错误横幅内，且仅在连接异常时显示（`isConnectionError`，见 `connectionError.ts`）。
- 模型名经 `formatModelName` 归一，空值不渲染；耗时按 `formatElapsedMs`（`0s`/`Ns`/`Nm`/`Nh Nm`）显示，非法值不渲染。
- 模型/思考等级/上下文/模式菜单：`conversation-status-model-button` 打开 `conversation-status-menu`（`conversation-status-menu-model` / `-effort` / `-context` 各自展开子菜单 `conversation-status-model-submenu` / `-effort-submenu` / `-context-submenu`；模型搜索 `conversation-status-model-search`，选项 `conversation-status-model-option` / `-effort-option` / `-context-option`，默认项 `-effort-default` / `-context-default`）。选择通过 `onSelectModel` / `onSelectEffort` / `onSelectContextWindow` 交给页面持久化；组件内部保留乐观显示并在 prop 变化时复位。
- 模式按钮 `conversation-status-mode` 打开 `conversation-status-mode-menu`；`onModeChange` 回调页面持久化，`persistMode !== false` 且传入 `sessionId` 时组件自身也调用 `persistSessionMode`，失败回滚乐观模式。
- 模型目录加载失败时菜单内显示 `conversation-status-menu-retry`（重载目录，非会话重试）；上下文用量拉取失败时弹层内显示 `status-context-retry`。
- 根节点 `role="status"`、`aria-live="polite"`、`data-testid="conversation-status-bar"`、`data-status={status}`；菜单打开时根节点加 `z-overlay`。

### UsageSummary

```ts
interface ConversationUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
  reasoningTokens?: number;
  contextTokens?: number;
  contextLimit?: number;
  contextWindow?: number;
  percentage?: number;
  systemTokens?: number;
  toolDefinitionsTokens?: number;
  systemToolsTokens?: number;
  mcpToolsTokens?: number;
  conversationTokens?: number;
  bufferTokens?: number;
  inputTokenLimit?: number;
}

interface UsageSummaryProps {
  usage: ConversationUsage;
  className?: string;
}
```

- 百分比：`percentage` 优先，否则 `contextTokens / (contextLimit ?? contextWindow) * 100`；格式化 `0%`、`<1%`（0–1 之间）或四舍五入整数百分比。
- 超限警告色：`>90` → `text-danger`，`>75` → `text-attention`，其余 → `text-success`。
- 紧凑触发按钮：`data-testid="usage-context-toggle"`，`aria-expanded`，`aria-controls`，`aria-label="${percent} of ${total} context used. Toggle breakdown"`，文案含 `Context`、`${percent} of context` 与可选上限 `(N)`。无上限但存在 token 明细时也可展开查看 Tokens。
- 展开面板（`data-testid="usage-context-breakdown"`）：Context 百分比与上限、分段进度条、`Context usage breakdown` 分组（`System prompt` / `System tools` / `MCP tools` / `Messages` / `Free space` / `Buffer`），以及 `Tokens` 两行（`Sent to model` 含 `(N cached)`，`Received from model` 含 `(N reasoning)`）。
- 无任何有效用量（无 token 明细且无 context 数值）时返回 `null`。
- Token 格式化沿用原版 `Pl` 规则（`K`/`M`/`B` 一位小数，`<1000` 原样）；context 上限沿用原版 `Js` 规则（`950000–999999` → `1M`，`>=1e6` 整数或一位小数 `M`，`>=1000` → 四舍五入 `K`）。

## 4. 验证

- `npx tsc --noEmit -p frontend/tsconfig.json` 通过。
- SW7 / R18 相关测试：`npx vitest run tests/round18-remove-retry.test.ts tests/round10-status-menu.test.ts tests/r9a-status-bar.test.ts`。

## 5. 已知差异

见 `docs/research/54-conv-status.md`「与原版的差异」：进行中文案统一带省略号；未还原套餐/信用点与 Compact conversation 入口；tooltip 使用原生 `title`，未实现键盘方向键遍历分段。SW7 之后不再渲染状态栏的 `Stop` 与 `Retry` 按钮（见 `108-sw7-conversation-fixes.md`），已接入 `ChatDetailPage` 底栏装配。
