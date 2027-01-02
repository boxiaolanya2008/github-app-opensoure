# Subsystem 54 — 对话错误行与重试状态（R4-23）

Owner: w4-conv-errors (R4-23)
Scope: `frontend/src/features/conversation/ConversationErrorRow.tsx`（新建）、`docs/research/54-conv-errors.md`（新建）、`docs/subsystems/54-conv-errors.md`（新建）。未修改 `docs/ISSUES.md`、`docs/PR.md`、`docs/INDEX.md` 或其他 worker 文件。

## 文件与导出

- `frontend/src/features/conversation/ConversationErrorRow.tsx`
  - `export interface ConversationErrorRowProps { message?: ConversationMessage; error?: string; onRetry?: () => void; onDismiss?: () => void; className?: string }`
  - `export function ConversationErrorRow({ message, error, onRetry, onDismiss, className }: ConversationErrorRowProps)`
  - `export default ConversationErrorRow`
  - 仅依赖 `./types`（`ConversationMessage`）、`./connectionError`（`isConnectionError`）与 React，不依赖其他 worker 新文件；未改 `index.ts`（非本任务 files_owned），调用方直接从文件导入。

## 行为

- 输入：`message?.content` 优先，其次 `error`；空白输入回退为 `No error details are available.`。
- 解析（对照原版 `HLn` / `gRn` / `Mge` / `n_e`）：
  - 剥离 `Error: ` 前缀与末尾 `(Request ID: …)`，`Request ID` 单独显示在 `data-coordinator-event-ancillary` 附注行。
  - JSON 载荷中提取 `error.code` / `code` 与 `error.message` / `message`；去 `^\d{3}\s+` 状态码前缀。
  - 分类 `data-error-category`：`quota` / `rate-limit` / `network` / `timeout` / `tool` / `error`。
  - 原版逐字标题：错误码映射（`Monthly AI credits exhausted`、`Session spending cap reached`、`Billing setup required`、`Additional usage limit reached`）、`Limit reached`、`Usage limits reached`、`Failed to connect to GitHub Copilot. Check your network connection and try again.`、`GitHub Copilot didn't respond after several attempts. Try again in a moment.`、`Your model provider didn't respond after several attempts. Try again in a moment.`、`Failed`；未知错误显示解析后的消息或 `No error details are available.`。
  - 速率限制/配额时从 `/reset in ([^.]+?)(?:\s+or\s|\.|$)/i` 提取 `Resets in …`，折叠时显示于 `text-disabled`。
- 渲染：
  - 外层 `data-testid`：`quota` 为 `quota-error-row`，其余为 `system-error-row`（沿用原版 testid），带 `data-conversation-error-row` 与 `data-error-category`；`className` 透传外层。
  - 图标：警告（quota / rate-limit）`text-attention` 三角；其余 `text-danger` 圆形感叹号；尺寸 12，容器 `size-3.5`。
  - 摘要行 `role="alert"`、`text-body-ui leading-body-ui text-muted`；摘要与原始详情不同时图标为折叠按钮（`aria-expanded`、`aria-label` 为 `Expand error details` / `Collapse error details`、展开时 `data-panel-open=""`），整行可点击切换（点击 `a, button` 除外）。
  - 详情面板：`Error details` 标签 + 复制按钮（`aria-label="Copy error details"`，写剪贴板后图标短暂变为对勾，失败不抛错）+ 可选中 `pre`（`max-h-96 overflow-auto p-4 pt-2`，`whitespace-pre-wrap break-all font-mono`）。
  - 操作区：`onRetry` 存在且为连接类失败时渲染 `Try again` 按钮（`data-testid="conversation-error-retry-button"`），进行中 `disabled` + `aria-busy` + 旋转指示；`onRetry` 返回 Promise 时等其 settle；拒绝/抛错显示 `Couldn't retry this response. Try again.`（`role="alert"`、`text-danger`）。连接类失败判定：`category` 为 `network`/`timeout`，或 `isConnectionError(rawText)`（`./connectionError.ts`）。`onDismiss` 存在时渲染关闭按钮（`aria-label="Dismiss"`、`data-testid="conversation-error-dismiss-button"`）。
- CSS 变量类（`text-attention` / `text-danger` / `text-success` / `text-disabled` / `text-muted` / `bg-muted` / `bg-default` / `border-muted` / `rounded-medium` / `text-body-ui` / `text-caption` / `text-body-small` / `text-code-block` 等）沿用现有会话组件与原版 bundle 同名 token。

## 原版依据

详见 `docs/research/54-conv-errors.md`：`useConversationTaskOpener-Bff7rtj7.js` 的 `b_e` / `Mge` / `n_e` / `U8` / `W8` / `jge` / `VCe`，`useWebSocketTransport-B_zITPWP.js` 的 `HLn` / `KLn` / `gRn` / `AMt` / `DMt` / `xMt`，`Conversation-DTjFx5aJ.js` 的 `Cu` / `mi` 分发与 `ModelChangeRow` testid。

## 验证

```
npx tsc --noEmit -p frontend/tsconfig.json
npx vitest run tests/round18-remove-retry.test.ts
```

## SW7 更新（2026-01-02）

- `Try again`（`conversation-error-retry-button`）只在连接类错误时显示：`category` 为 `network` / `timeout`，或
  `isConnectionError(rawText)` 命中（`frontend/src/features/conversation/connectionError.ts`）。配额、速率限制、工具失败、
  模型非法响应不再显示重试按钮。
- 错误重试入口现在只有错误行内这一处；会话底部状态栏的 `conversation-status-retry` 与 `conversation-status-stop`
  均已移除（见 `54-conv-status.md` 与 `108-sw7-conversation-fixes.md`）。
