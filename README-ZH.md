# Copilot 桌面端还原工程

本工程基于 `github-app-no-soure/files/github-exe-extracted/` 中提取的压缩前端产物（GitHub Copilot 桌面端，
Tauri WebView，共 1567 个 JS 分块、22 个 CSS 文件），进行**重命名后的完整还原**：界面、功能、前端、后端与共享协议。

## 目标产物

- `frontend/` — React 18 + Vite 单页应用，还原全部路由、视图、组件、状态仓库与 CSS 设计令牌。
- `backend/` — Node.js WebSocket 命令服务 + SQLite 持久化，实现前端实际调用的 RPC 命令面。
- `shared/` — 前后端共享的协议、Schema 与领域类型。

## 界面截图

![首页](docs/screenshots/home.png)

<!-- TRAFFIC:START -->
## 访问统计

👁 **查看** 103（33 独立）  ·  ⬇ **克隆** 601（195 独立）

![访问趋势](docs/stats/traffic.svg)

_最近 14 天 · 更新于 2026-12-31_
<!-- TRAFFIC:END -->

所有变量、函数、类型、文件、Store、路由、RPC 命令、CSS 类名均重新设计为清晰可读的领域命名，不复用压缩混淆名。


## 目录结构

| 路径 | 说明 |
|---|---|
| `github-app-no-soure/` | 原始提取产物与探测脚本（只读素材，不入库） |
| `frontend/` | 还原后的前端（`frontend/src/{shell,router,protocol,lib,stores,features,pages,components,styles}`） |
| `backend/` | 还原后的 Node.js WebSocket 命令服务、LLM/GitHub/Agent 引擎与 SQLite 持久化 |
| `shared/` | 前后端共享的协议、命令与领域契约 |
| `tests/` | Vitest 套件（协议、视觉对比、假 GitHub/LLM 服务） |
| `desktop/` | Electron 桌面壳（主进程、preload、README）——默认运行方式 |
| `scripts/` | 开发启动、桌面启动/构建、原版 bundle 服务、截图/视觉对比、冒烟与假服务脚本 |
| `tools/` | 资产覆盖审计（`audit-coverage.mjs`）与 CSS 校验（`css-verify.mjs`） |
| `docs/` | 子系统登记处、调研笔记、PLAN、SPEC、ISSUES、PR 记录 |

## 运行方式

**默认使用桌面端（Electron）**：启动本地后端、加载构建后的前端、单实例锁并处理 `myapp://` 深链。

```bash
npm install          # 安装 workspace 依赖（electron 为 devDependency）
npm start            # 桌面端：必要时先构建前端，再启动后端 + Electron 窗口
npm run desktop      # 同 npm start（desktop/main.cjs）
npm run desktop:dev  # 桌面端开发模式：后端 (7801) + Vite (5173) + Electron 窗口
npm run build        # 前端生产构建（桌面壳加载用）
```

网页模式需显式指定：

```bash
npm run dev -- --web   # 后端 (7801) + Vite 开发服务器 (5173)，浏览器打开 http://localhost:5173
npm run dev:frontend   # 仅 Vite 开发服务器
npm run dev:backend    # 仅后端
npm run start:backend  # 仅后端（网页/服务模式，不启动 Electron）
```

桌面构建与壳层说明：

- `scripts/desktop-build.mjs`（或带 `BUILD_TARGET=desktop` 的 Vite 构建）产出使用相对资源路径的
  `frontend/dist`，供 Electron 通过 `file://` 加载；并检查 `dist/index.html` 与 CSS `url()` 是否残留绝对
  `/assets/` 引用。
- Electron 壳位于 `desktop/`（`main.cjs`、`preload.cjs`）；`preload` 在 `contextIsolation` 下只通过
  `contextBridge` 暴露最小 `window.copilotDesktop` API（`isDesktop`、`platform`、深链事件）。
- `FRONTEND_URL` 指定桌面壳连接的开发服务器（`desktop:dev` 使用，默认 `http://localhost:5173`）；未设置时
  加载构建产物 `frontend/dist/index.html`。
- 未安装 Electron 时，`npm run desktop` 会打印安装提示（`npm install --save-dev electron`）。
- 详见 `docs/subsystems/57-desktop-shell.md`。

质量检查：

```bash
npm run typecheck  # shared + backend + frontend
npm test           # vitest 套件
```

## 数据：仅真实数据

- 所有页面与功能都使用真实数据：已登录账户的 GitHub REST、用户自己配置的模型提供商与 LLM、本地 SQLite 记录
  （`kv` / `records`）；产品中**没有 mock / demo / sample / 硬编码占位数据**（见 `docs/RUNTIME-SPEC.md` §6 与
  `docs/CLEANUP.md`）。
- 首次启动数据库为空：页面显示真实空态与可执行入口（登录 GitHub、添加模型提供商、打开工作区），不伪造记录。
- `shared/src/mock/**` 只剩空模块，`backend/src/seed.ts` 为空操作，`backend/src/github/demo-data.ts` 已删除；
  现状见 `docs/subsystems/38-mock-data.md`。
- 离线宣传片录制脚本（`scripts/promo/`，见 `docs/PLAN.md` 历史）只在 `os.tmpdir()` 下生成自己的临时数据库，
  不触碰用户数据，也不是任何页面的数据来源。

## 登录、路由与云端访问

- 独立页面路由：`/sign-in`（GitHub 设备码登录 + 浏览器云端登录）、`/onboarding`（welcome / enterprise /
  authorize / repositories / health-check）、`/get-started`（原版 Get Started 清单）。
- 云端页面：`/cloud-projects`、`/cloud/:workflowId/:runId?`、`/takeoff`、`/takeoff/:projectId`、
  `/projects/:projectId`、`/software-factories`、`/dreaming/:accountId/:scope/:runId`；未登录时由
  `CloudConnectionGate` 引导到 `/sign-in`。
- 浏览器云端登录对接 kcool.work 兼容 API（明文 HTTP）：App 打开 `${CLOUD_API_BASE}/index.php?return=myapp://auth`，
  经 `myapp://auth` 重定向拿一次性 `ticket`，POST `/api/token.php` 换取 session token，之后带
  `Authorization: Bearer <token>` 调 `/api/me.php`。默认 `http://kcool.work`，可用环境变量 `CLOUD_API_BASE`
  覆盖（后端 `cloud.*` 命令与开发期假服务 `scripts/dev-cloud-fake.mjs` 均读取该变量）。
- 登录门禁：除 `/sign-in` 与 `/onboarding` 外的所有路由均由 `RequireAuth` 包裹，未登录用户重定向到
  `/sign-in`；已登录用户访问 `/sign-in` 会回到登录前的来源页。

## GitHub OAuth 登录配置

浏览器 OAuth 登录与设备码流程共用同一套凭据解析（`backend/src/github/oauthConfig.ts`）。

按项目所有者要求，仓库**内置默认 GitHub OAuth App**（Client ID / Client Secret 作为后端兜底凭据），克隆后无需
任何配置即可登录。也可以用自己的 OAuth App 覆盖：

1. 在 GitHub 创建 OAuth App（Settings → Developer settings → OAuth Apps），Authorization callback URL 填本地
   回环地址 `http://127.0.0.1:<端口>/oauth/github/callback`；需固定端口时设置 `GITHUB_OAUTH_CALLBACK_PORT`，
   否则使用随机端口。
2. 将 `.env.example` 复制为 `.env`（已在 `.gitignore` 中），填写 `GITHUB_OAUTH_CLIENT_ID` 与
   `GITHUB_OAUTH_CLIENT_SECRET`。`.env.example` 中两项均为空，禁止提交真实凭据。
3. 启动后端。优先级为环境变量（`.env` / `.env.local` / 进程环境）> 设置页写入的 `github.oauthClientId` /
   `github.oauthClientSecret` > 内置默认凭据；`github_oauth_config` 只返回是否已配置及来源
   （`env` / `settings` / `builtin`），不返回值本身。

**安全提示**：内置 Client Secret 随源码公开，任何拿到仓库的人都可以使用该 OAuth App 的配额与回调。正式部署
或需要自己的身份与权限时，请务必通过 `.env` / 环境变量覆盖为自己的 OAuth App。

详见 `docs/subsystems/49-oauth-login.md`。

## 对话区组件

对话时间线（`frontend/src/features/conversation/`）按原版 bundle 还原以下消息部件：

- 思考过程（`ThoughtRow`）与助手消息 Markdown 流式渲染。
- 工具卡片：读写/编辑/删除文件、Bash、搜索与 Web、MCP 工具与 MCP elicitation。
- Diff / 文件变更视图、计划与待办、审批与权限请求、提问交互。
- 附件与资源芯片、消息操作（复制/重试/分支等）、错误行、状态栏与 usage、文件预览、加载行、空态轮播。
- 后端 `session_event` 流（delta / tool_call / tool_result / status / error）与上述部件对齐。

## 子代理

- 子代理在每个普通会话中自动可用，无需开启任何模式或输入命令（`/swarm` 与编排工作台/流程图已移除）。主代理的
  LLM 工具始终包含 `spawn_subagent`、`send_agent_message`、`list_agents`、`wait_agent`、`cancel_agent`；主代理根据
  用户消息自行决定是否派生（沿用默认 1–3 个、小任务自己做），并为每个子代理写入详细、自包含的 `prompt`
  （目标、约束、期望输出、相关文件）。
- 代理之间双向直接通话：`send_agent_message` 接受 agent id、子代理名称、`'main'` / `'root'`（主代理）或 `'all'`；
  目标运行中消息排队，空闲时启动新一轮。
- 每个子代理运行在各自会话中（`parentSessionId`、`subagentName`、`subagentRole`），引擎事件实时桥接为子代理更新
  （`swarm_updated` / `swarm_agent_event`）；完成后以 `Agent <name> finished: ...` 回报父会话。子代理入口（时间线
  工具卡片、侧栏嵌套会话行、右键 `Open sub-agent`）点击直达 `/chats/<childSessionId>`。
- 输出顺序：工具调用排在最终文本回复之前——助手文本按段持久化 `text（工具前）→ tool_call(s) → text（工具后）`，
  时间线按该顺序渲染。详见 `docs/research/102-swarm-orchestration.md`。

## SW7 对话修复

- **删除状态栏 Stop；Retry 仅连接异常显示**：`ConversationStatusBar` 不再渲染 `Stop`（`conversation-status-stop`）；
  时间线错误横幅、错误行与 `chat-send-error` 的 `Retry` 只在 `isConnectionError` 命中（超时、拒绝连接、连接重置、
  WebSocket/传输断开等）时显示；配额、速率限制、工具失败与模型错误不显示重试。
- **删除工具调用次数上限**：引擎不再有 `MAX_TOOL_ROUNDS` 与汇总轮，每轮请求都带 `tools`，循环直到模型不再返回
  toolCalls。
- **保存用户选择**：模型、思考等级、上下文长度与模式经 `session_set_preferences` 持久化（并广播
  `session_mode_changed`），重载会话后恢复。
- **编辑历史消息并勾选回退文件**：编辑后直接替换原消息并截断后续上下文；`session_edit_message` 返回
  `revertible_files` 时弹出 `RevertCodeFilesDialog` 勾选文件，`session_revert_files` 只回退选中的文件
  （编辑前的 `EditMessageDialog` 二选一确认已移除）。
- **携带图片的消息**：用户消息 `attachments` 在实时事件与重载后都会保留并规范化；`MessageBubble` 渲染图片缩略图与
  文件芯片（`user-message-attachments`）。
- **分段与会话结束**：被工具调用拆开的回复按顺序保留为 `<messageId>::seg:N` 段；`message_completed` 不再结束会话——
  只有 `turn_end` / `aborted` / `idle` 结算流式文本并停止运行。
- **行号错乱修复**：`ViewTool` 与 `ConversationFilePreview` 行号列不再换行或错位（`calc(gutter + 12px)` +
  `whitespace-nowrap`、行 `flex items-start`）。

详见 `docs/research/108-sw7-conversation-fixes.md` 与 `docs/subsystems/108-sw7-conversation-fixes.md`。

## 第十八轮变更

- **模型供应商自定义请求头**：Provider 记录新增 `headers`（`Custom headers` 区域：`Header name` / `Header value` /
  `Add header` / `Remove header`），校验并持久化，模型目录刷新与对话请求（OpenAI 兼容 / Anthropic）合并自定义头。
- **工作区右键菜单**：每项带 16px 图标，新增 `Delete workspace`（与 `Remove repository` 区分），由 `delete_workspace`
  命令与 `workspaceStore.deleteWorkspace` 持久化，失败回滚。
- **会话右键菜单图标**：每项（含 `Copy ▸` / `Open in… ▸` 子菜单）左侧 16px `aria-hidden` 图标，`Delete` 使用
  danger 色，子菜单箭头保留在右侧。
- **上下文弹层间距**：`Context` 行与明细（`System tools` / `MCP tools` / `Messages` / `Free space` / `Buffer`）不再截断，
  弹层宽度与内边距对齐原版，保留 `Tokens` 区块。
- **Pulse 旁 token 箭头**：仓库头部 `Pulse` 标签旁显示 `↑ 上传 token` 与 `↓ 下载 token`，由只读命令
  `repo_token_usage` 聚合该仓库/工作区下所有会话的 token。
- **用户消息细节**：用户消息气泡下方时间与复制图标右对齐于气泡，时间在前复制在后，间距 4–6px，12px muted，
  hover/focus 显示。
- **编辑消息并回退代码**：用户消息操作行增加 `Edit`，气泡内编辑并弹出 `Edit message` 弹窗（`Cancel` /
  `Edit without reverting` / `Revert code changes & edit`）；`session_edit_message` 截断后续对话并重跑，选择回退
  时按工具执行前文件快照恢复被 Write/Edit/Delete 改动的文件。
- **删除状态栏 Retry**：移除会话底部状态栏的 `Retry` 按钮，错误消息行内的 Retry 保留。

详见 `docs/research/101-round18.md` 与 `docs/INDEX.md`。

## 第十轮变更

- **状态栏菜单（Model / Effort / Context）**：模型按钮一级菜单为 `Model` / `Effort` / `Context` 三行，各自向右展开子菜单；
  `Model` 为 `Search models` 搜索列表（✓ + 图标 + 模型名，`role=menu/menuitemradio/aria-checked` 与键盘导航），
  `Effort` 为 `Low / High / Max`，`Context` 为上下文长度选项（128K / 200K / 1M 等）；上下文用量弹层改为右侧
  右对齐、向上展开，不再遮挡输入栏。
- **上下文 Tokens 与缓存命中率**：用量弹层新增 `Tokens` 区块（`↑ input (cached cached)` / `↓ output (reasoning reasoning)`）
  以及按 `cachedTokens / inputTokens` 计算的缓存命中率；修复 `Context` 标签前留空、标签左对齐。
- **会话偏好**：`reasoningEffort`（`low | high | max`）与 `contextWindow` 按会话持久化（`session_set_preferences` /
  `session_updated`），透传到 LLM 请求选项，`sessionStore` 保存并在重载后恢复。
- **`@` 不再预置**：点击输入栏 `@` 按钮直接打开 Library 文件选择，不把 `@` 写入输入框；手动输入 `@` 仍触发 mention
  并带 query 过滤。
- **GitHub OAuth 自定义区块**：设置页 `Use a custom GitHub OAuth App` 默认展开、移除折叠开关并统一间距。

详见 `docs/research/98-round10.md` 与 `docs/INDEX.md`。

## 第九轮变更

- **登录页默认设备码 + GitHub 品牌**：`/sign-in` 使用 `AuthBrandShell` 品牌卡片（`AuthWaveBackdrop` 仅用
  `--true-color-*` 变量、`OctocatMark`），主 CTA 默认启动设备码登录；设备码视图改为 `Copy code / Open GitHub /
  Authorize` 三步视觉。浏览器 OAuth、企业版与云端登录收进 `Other sign-in options`；浏览器 OAuth 遇到
  `redirect_uri` 错误时给出提示与 `Use device code instead` 回退。
- **后端设备码与 OAuth redirect 配置**：设备码 start/poll 不再发送 `redirect_uri`、不依赖 client secret；
  新增 `GITHUB_OAUTH_REDIRECT_URI` / `GITHUB_OAUTH_CALLBACK_PORT`，`redirect_uri` 失败映射为
  `github_oauth_redirect_uri_invalid`。
- **模型提供商**：Add model provider 表单的 Display name 与 provider 同行对齐（同高、间距 ≥12px，描述移出
  网格）；Refresh catalog 改为打开 `ModelCatalogDialog`（搜索、Select all / Clear all、默认全选、按原顺序
  Add selected models、Cancel 不改）。
- **设置侧栏**：所有标签行统一节奏（`h-8`、`gap-2`、固定 `size-4` 图标槽、分组 `mt-2 first:mt-0`）。
- **会话状态栏**：上下文圆环可点击打开用量弹层，模型按钮打开模型切换菜单（含 Open Settings → Model
  providers），不再显示原始 session UUID 与 `/No model`；模型 hook 监听模型/提供商事件刷新。
- **对话行保真**：每条助手消息只有一个复制按钮与时间戳；MarkdownLite 折叠多余空行；思考完成态为
  `Thought for Ns`；图标尺寸 ≥14px。
- **目录树与工具卡片**：List dir/文件列表渲染为可折叠 `DirectoryTree`（18 行截断）；Create 卡片显示
  `Create <文件名>` 与 `+N` DiffStat；工具卡片与分组展开/收起使用 `grid-template-rows` 过渡动画。
- **输入栏与 Library**：`@` 弹出 Library 文件选择器（读取工作区目录、按语言显示文件类型图标）；输入栏还原
  Background / Artifacts 胶囊、`+` 与 `@` 按钮、麦克风、黑色圆形发送按钮、仅空值时显示的 placeholder 与
  `Steer this session…` 状态。
- **会话滚动**：消息列表仅在底部（48px 阈值）自动跟随，滚轮不再跳回顶部，新增回到最新按钮；对话详情页底栏
  改用新状态栏。
- **Pull requests 列表**：Open / Closed / Merged / All 分段页签与搜索框/顶部按钮分区布局不再重叠，页签过滤生效。
- **桌面标题栏**：Windows 自定义标题栏拖拽区双击通过 IPC 切换最大化/还原，不吞按钮点击；macOS 保持系统
  默认行为。默认运行时仍为 Electron 桌面端。

详见 `docs/research/97-round9-summary.md` 与 `docs/INDEX.md`。

## 第八轮变更

- **写入/编辑文件逐行实时 diff**：写/编辑文件工具卡片在参数流式到达时逐行渲染 diff，不再等工具调用结束才展示。
- **流式工具参数增量**：后端逐步推送工具调用参数增量，前端累积并驱动工具卡片实时更新。
- **SSE 逐 token 平滑输出**：SSE 端点关闭缓冲并逐事件 flush，前端按帧（rAF）平滑消费 token，文字不再整段突现。
- **工具分组、时间线连接线与 Thought for 行**：连续工具调用归入可折叠的分组头；对话时间线显示左侧连接线与节点；思考过程显示为 `Thought for …` 行。
- **工具卡片**：Bash/PowerShell 与 View 卡片带语法高亮、行号、footer meta（耗时/退出码/路径）与复制按钮；共用 `ToolCodeView` 与行级 diff 算法 `lineDiff`，统一 `ToolCardShell` 外壳（标题、状态、chevron）。
- **流式消息平滑渲染**：助手消息在流式文本与工具参数到达时平滑渲染。
- **i18n 与 QA**：第八轮文案与视觉 QA 文档登记为 S85 / S89（见 `docs/INDEX.md`）。

## 第七轮变更

- **登录持久化**：登录态通过 cookie、Electron 持久分区与本地 SQLite 保存，重启桌面端后无需重新登录即可恢复会话。
- **账户菜单向上展开**：侧栏底部账户菜单向上弹出，不再被窗口底部裁剪。
- **移除 Projects 分区**：侧栏删除 Projects 分区与 Project 入口，保留 Sessions 与工作区选择。
- **思考过程与工具结果修复**：思考过程折叠行（Expand / Collapse thinking）显示恢复正常；工具卡片下方不再重复显示同一结果行。
- **Composer 底栏控件**：底栏的工作区、模型、模式与上下文用量均为可点击控件并向上弹出菜单，接入 `MessageComposer` 与 `NewSessionPage`（`?workspace=` 指定工作区新建会话）。
- **系统提示词**：从原版 bundle 提取系统提示词并随 LLM 会话请求发送；设置页提供 Show / Copy system prompt。
- **默认桌面端启动**：`npm start` 与 `npm run dev` 默认启动 Electron 桌面端；网页版仅在显式传入 `--web` 时启用。
- **worktree 清理脚本**：`node scripts/cleanup-worktrees.mjs` 默认 dry-run 列出 linked worktree；加 `--apply`（以及 `--merged-only`、`--branches-only`、`--yes`）执行清理。脚本仅以 `git worktree list --porcelain` 为输入，永不触碰主工作树。

```bash
node scripts/cleanup-worktrees.mjs            # dry-run：只打印将删除的 worktree
node scripts/cleanup-worktrees.mjs --apply --merged-only --yes
```

详见 `docs/research/73-worktree-cleanup.md`。

## 第六轮变更

- **工具卡片去冗余**：写/创建/编辑/删除文件卡片只显示 diff；通用工具卡片只显示原版输出，不再输出原始 JSON 与参数。
- **SSE 事件流**：后端新增 `/events` SSE 端点，前端 `sseClient` 与 WebSocket 传输合并，会话事件可经任一通道流式接收。
- **侧栏按工作区分组**：侧栏 Sessions 按工作区分组展示，支持工作区切换。
- **指定工作区新建会话与模式切换**：New session 可选择目标工作区/文件夹；会话内可切换模式（Autopilot / Interactive 等）。
- **上下文用量移到输入栏**：上下文用量从侧栏移到输入栏底栏并带弹层，配套新增上下文命令与 UI。
- **审计与 QA**：第六轮全量审计与视觉 QA 文档登记为 S63 / S64（见 `docs/INDEX.md`）。

## 流程

1. 只读 `[planner]` 编排查看 `github-app-no-soure/` 的全部文件，输出 `docs/research/NN-<领域>.md` 与计划任务。
2. 主代理汇总 `docs/PLAN.md` 与 `docs/SPEC.md`，`[qa]` 成员质检打分。
3. 通过后派遣编码编排按模块实现；S01–S40 对应原 40 个领域，S41（LLM Providers）与 S42（Get Started）作为后续领域登记。

## 许可

见 [LICENSE](LICENSE)（1Titan Open Source License 1.0）。
