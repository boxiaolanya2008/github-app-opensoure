# SPEC — SW7 对话界面修复（2027-01-02，已批准并合并）＋宣传片制作子系统（Promo Video）

> **当前生效的规格是下面的「SW7 对话界面修复」段落**（2027-01-02 批准并合并到 master，commit `b3ef3cb..3dc7016`）。
> 其后的「§1–§8 宣传片制作子系统（Promo Video）」是更早的规格，原文保留作为历史记录。
> 对应计划见 [PLAN.md](PLAN.md)；上一版规格归档于 [SPEC-v3-archive.md](SPEC-v3-archive.md)。
> SW7 子系统登记：[docs/subsystems/108-sw7-conversation-fixes.md](subsystems/108-sw7-conversation-fixes.md)；
> 调研：[docs/research/108-sw7-conversation-fixes.md](research/108-sw7-conversation-fixes.md)。
>
> **真实数据契约（2027-01-02 看板 #61）**：见 `docs/RUNTIME-SPEC.md` §6「无虚拟数据」与 `docs/PLAN.md` 顶部
> 「真实数据约束」。产品页面与功能一律使用真实 GitHub / 真实 LLM / 本地 SQLite 持久化的真实数据，无数据时显示真实
> 空态与可执行入口；不得使用 mock / demo / sample / 硬编码占位数据填充或回退。PLAN v2 中「演示数据」表述作废，
> 统一改为真实数据 + 真实空态。下方 §1–§8 的「演示 SQLite / mock LLM / 示例工作区文件」仅属于离线录屏脚本的
> 临时目录，不是产品数据来源。

## SW7 对话界面修复（2027-01-02）

### §A 需求（7 项 + 行号）

1. 状态栏不渲染 `Stop`（`conversation-status-stop` 移除）；`onStop` 仅为兼容 prop。
2. `Retry` 仅在连接异常时显示：时间线空态/错误横幅/最后错误行、`ConversationErrorRow`、`chat-send-error`；
   判定函数 `isConnectionError(text)`。
3. 模型 / 思考等级 / 上下文 / 模式选择写入 `session_set_preferences`，重载后从会话记录恢复。
4. 工具循环无轮次上限：引擎每轮请求带 `tools`，直到 `toolCalls.length === 0`（或取消/失败/销毁）。
5. 编辑历史消息直接替换原消息并截断后续上下文；`revertible_files` 非空时弹 `RevertCodeFilesDialog` 勾选文件，
   `session_revert_files` 按 `files` 回退。
6. 附件：`ConversationAttachment`（`dataUrl`/`mime`/`thumbnail` 新增）；`MessageBubble` 渲染图片缩略图与文件芯片；
   `chatEvents` 规范化旧字段 `filename`/`mime_type`/`data_url`/`images`/`files`。
7. 分段与结束语义：同 `messageId` 在工具行/非助手文本行后续写拆 `<messageId>::seg:N`；`message_completed` 不设
   `running:false`；仅 `status` 事件 `turn_end`/`aborted`/`idle` 结算（`cancelled`/`error`/`interrupted:true` → `interrupted`）。
8. 行号：`ViewTool` 行号列 `calc(gutter + 12px)` + `whitespace-nowrap`、行 `flex items-start`；
   `ConversationFilePreview` 行号列与行号 `whitespace-nowrap`。

### §B 接口契约

- `frontend/src/features/conversation/connectionError.ts`
  - `CONNECTION_ERROR_PATTERN`：`ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONNABORTED|EPIPE|ECONN|timed out|error sending request|connection (?:error|closed|refused|reset|lost)|client error (\(Connect\))|WebSocket connection lost|WebSocket transport|transport unavailable|Failed to connect to|socket hang up|network error|fetch failed`（不区分大小写）。
  - `isConnectionError(text: string | null | undefined): boolean`：非字符串或空白 → `false`。
- `ConversationStatusBarProps`：新增 `selectedModelId`、`sessionId`、`sessionTitle`、`mode`、`modeLabel`、`running`、
  `models`、`reasoningEffort`、`effortOptions`、`contextWindow`、`contextWindowOptions`、`onSelectModel`、
  `onSelectEffort`、`onSelectContextWindow`、`onModeChange`、`modes`、`persistMode`、`onOpenToolPermissions`、
  `onOpenModelSettings`；`onStop`、`onRetry` 仅兼容保留，不渲染按钮。
- `ConversationTimelineProps` 新增 `onEditMessage?: (messageId, nextText) => void`；`MessageBubbleProps` 新增
  `attachments?: ConversationAttachment[]` 与 `onEditMessage`。
- `SESSION_COMMANDS`：`setSessionPreferences = 'session_set_preferences'`、`editMessage = 'session_edit_message'`、
  `revertMessageFiles = 'session_revert_files'`；`SESSION_PENDING_REVERT_KV_KEY = 'sessions:pending-revert'`；
  `SESSION_EVENTS.modeChanged = 'session_mode_changed'`。
- `SetSessionPreferencesParams` / `UpdateSessionParams`：`model|model_id|modelId`、`reasoningEffort|reasoning_effort`、
  `contextWindow|context_window`、`mode|currentMode|current_mode|session_mode`；响应 `{ session_id, session }`；
  广播 `session_updated`，带 `mode` 时额外广播 `session_mode_changed`。
- `session_edit_message` 参数 `{ session_id, message_id, text|content, revertCode?, restart?, model_id|model }`；
  响应 `EditSessionMessageResponse`：`{ session_id, message_id, text, session, removed_message_ids, reverted_files,
  revertible_files: RevertibleFile[], warnings, restarted, run_id?, user_message_id?, assistant_message_id? }`。
  默认 `revertCode` 不传时不改文件，`revertible_files` 列出 trailing 文件工具操作目标并把完整目标暂存 `sessions:pending-revert`。
- `session_revert_files` 参数 `{ session_id, message_id?, files: string[] }`；响应 `{ session_id, reverted_files, warnings }`；
  目标来自 `message_id` 之后 trailing 消息，省略 `message_id` 覆盖整个会话；trailing 已删除时使用暂存；
  未匹配路径警告 `<path>: no file operation recorded`。
- `frontend/src/stores/sessionStore.ts`：`setSessionPreferences(sessionId, { modelId?, mode?, reasoningEffort?, contextWindow? })`
  （乐观更新，失败回滚并抛出）；`editMessage(...)` 返回 `{ ok, revertedFiles, revertibleFiles, warnings, restarted, removedMessageIds, session }`
  或 `{ ok: false, error }`；`revertFiles(sessionId, files)` 返回 `{ ok, revertedFiles, warnings }` 或 `{ ok:false, error }`。
- `RevertCodeFilesDialog`：`{ open, files: string[], busy?, onOpenChange, onConfirm(selectedFiles: string[]) }`；
  testid `revert-code-files-dialog` / `-list` / `revert-code-file-checkbox` / `-cancel` / `-confirm`；
  默认全不选，`selected.length === 0 || busy` 时确认禁用；`busy` 时禁止关闭。
- `MessageBubble` 附件：`user-message-attachments` / `user-message-attachment-image` / `user-message-attachment-chip`；
  图片 src 依次取 `thumbnail`、`dataUrl`、`url`、或 data/http/blob 路径；其余渲染为名称芯片。
- `MessageBubble` inline 编辑 testid：`user-message-edit-button`、`user-message-edit`、`user-message-edit-input`、
  `user-message-edit-save`、`user-message-edit-cancel`；Enter / Ctrl/Cmd+Enter 保存，Esc 取消；双击气泡进入编辑。
- 引擎：`backend/src/engine/index.ts` 无 `MAX_TOOL_ROUNDS` / `TOOL_ROUND_LIMIT_SUMMARY_INSTRUCTION`，循环 `for (;;)`；
  引擎事件 `user_message` 携带 `attachments ?? []`，用户消息记录持久化 `attachments`；模型输入用 `collectModelAttachments`。

### §C 验收

- 相关测试通过：`tests/sw7-message-attachments.test.ts`（15）、`tests/sw7-line-numbers.test.ts`（4）、
  `tests/round18-remove-retry.test.ts`、`tests/round18-edit-backend.test.ts`、`tests/round18-edit-ui.test.ts`、
  `tests/round18-edit-message.test.ts`、`tests/round10-session-prefs.test.ts`、`tests/sw4-swarm-errors.test.ts`、
  `tests/s18-swarm-mcp-docs.test.ts`。
- 非连接错误（配额 `Monthly AI credits exhausted`、`Rate limit reached`、工具失败、模型非法响应）不显示任何 Retry。
- 编辑消息后：原消息被替换、其后消息与上下文被删除、会话重新运行；`revertible_files` 非空时弹窗只回退勾选文件。
- 携带 `attachments` 的用户消息在发送后与重载后均显示图片缩略图 / 文件芯片。
- 工具调用多轮结束后文本按 `text → tool → text → tool → text` 顺序完整显示且不误判会话结束。
- 文档无残留旧描述；`docs/INDEX.md` 含 S108 行；CHANGELOG 顶部为 `## [3.15.0] - 2027-01-02`。
- 真实数据：页面与功能不得含 mock / demo / sample / 硬编码占位数据；无数据时只显示真实空态与可执行入口（见 `docs/RUNTIME-SPEC.md` §6）。

---

# SPEC（历史）— 宣传片制作子系统（Promo Video）

> 对应 [PLAN.md](PLAN.md)；上一版规格归档于 [SPEC-v3-archive.md](SPEC-v3-archive.md)。以下 §1–§8 为 2026-12-30 原文，当前不再作为生效规格。
> 注意：§2「演示环境」/ §3「Mock LLM」中的账号、provider、示例工作区文件只写入 `os.tmpdir()/copilot-promo-<ts>/`
> 临时目录，仅供离线录屏脚本使用，不写入也不影响用户数据库，产品页面不读取；按顶部「真实数据契约」，产品页面不得
> 以其作为数据来源或回退。

## §1 入口与参数

`package.json` 增加脚本：`"promo": "node scripts/promo/index.mjs"`。

CLI 参数（`scripts/promo/index.mjs` 解析，全部可选）：
- `--out <dir>`：输出目录，默认 `<repo>/promo-output`。产物：`promo.mp4`（最终成片）、`promo-frames/`（可选保留）、`promo.json`（元数据：分辨率、fps、时长、分镜列表、生成时间、commit）。
- `--fps <n>`：输出帧率，默认 15（范围 5–30）。录帧后按时间戳重采样到该帧率。
- `--keep-temp`：保留临时目录（演示 DB、帧缓存、日志）便于排查；默认结束后清理。
- `--no-audio`：不生成旁白音轨（默认尝试生成，失败则自动降级为无声并记录警告）。
- `--no-download`：禁止联网下载 ffmpeg；只使用已有 ffmpeg。
- `--headed`：Electron 窗口可见（默认也可见；`--headless` 不在本计划内，Electron 需要真实窗口渲染）。
- `--port <n>`：后端端口，默认 7801；被占用时自动改用 7811+ 并在日志提示。

退出码：成功 0；任何阶段失败非 0，并打印失败阶段与日志路径。无论成功/失败都尝试清理子进程（Electron、后端、mock LLM）。

## §2 演示环境（`scripts/promo/demo-env.mjs`）

- 临时根目录 `os.tmpdir()/copilot-promo-<ts>/`：`app.db`（演示 SQLite）、`workspace/`（示例项目文件）、`userdata/`（Electron `--user-data-dir`，隔离单实例锁/缓存）、`logs/`、`frames/`、`raw/`（screencast 原始帧）。
- 演示 SQLite 复用后端 `db.ts` 的 `kv(key,value)` 与 `records(collection,id,data,updated_at)` 表；写入（形状匹配 `backend/src/github/auth.ts` 的 `StoredAccount`，缺 `id` 会被丢弃）：
  - `accounts`（id=`acct_promo`）：`{ id, kind:'github', login:'promo-demo', name:'Promo Demo', avatarUrl:'', host:'github.com', token:'promo-demo-token', isDefault:true, createdAt, updatedAt }`；并写 `kv['auth.last_account_id']='acct_promo'`。
  - `model_providers`（id=`prov_promo`）：`{ id, name:'Promo Local', kind:'openai', baseUrl:'http://127.0.0.1:<mockPort>/v1', apiKey:'sk-promo-demo', models:['promo-model'], enabled:true, createdAt, updatedAt }`；`kv['active_model']='prov_promo::promo-model'`。
  - `workspaces`（id=`ws_promo`）：`{ id, name:'promo-workspace', path:<临时 workspace/>, isGit:false, branch:null, baseBranch:null, remoteUrl:null, repositoryFullName:null, createdAt, updatedAt }`（与 `seed-round9.mjs` 同形）。
  - `sessions` 预置 2 条（`sess_promo_1` 标题「重构 API 层」、`sess_promo_2` 标题「修复登录页样式」），`workspaceId:'ws_promo'`、`model:'promo-model'`、`status:'idle'`，供侧栏高亮与切换。
  - 不复制、不修改用户真实 DB（`backend/data/app.db`、`%APPDATA%/copilot-rebuild/data/app.db`）；启动前后记录两文件 mtime/size 并断言不变。
- 示例工作区文件：`README.md`、`package.json`、`src/app.ts`、`src/utils.ts`、`src/styles.css`（内容固定，供工具调用读取/写入 diff 用）。
- 占位 token 不能访问真实 GitHub API：分镜 **不依赖** Pulls/Issues 远程数据；用本地会话 diff 卡片（工具调用 `write_file` 产生）替代展示，或跳过该段。

## §3 Mock LLM（`scripts/promo/mock-llm.mjs`）

- HTTP 服务绑定 `127.0.0.1`，端口 0（系统分配），导出 `startMockLlm(script)` 返回 `{ port, baseUrl, close }`。
- 兼容 OpenAI（对照 `backend/src/engine/llmClient.ts` 的 `streamOpenAiCompatible`）：
  - `GET /v1/models` → `{object:'list', data:[{id:'promo-model'}]}`；`POST /v1/chat/completions`：
  - `stream:true` 返回 `Content-Type: text/event-stream`；每片 `data: {"id":"chatcmpl-promo","object":"chat.completion.chunk","created":<ts>,"model":"promo-model","choices":[{"index":0,"delta":{"content":"…"},"finish_reason":null}]}`；结尾 `data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":12,"completion_tokens":90,"total_tokens":102}}` 与 `data: [DONE]`。每片间隔 25–60ms（可配置）。
  - 工具回合：请求含 `tools` 且消息列表中没有 `role:'tool'` 的结果时，第一回合只发 `delta.tool_calls` 分片：`[{index:0,id:'call_promo_1',type:'function',function:{name:'list_dir',arguments:'{"pa'+'th":…'}}]`（`arguments` 为 JSON 字符串分 3–5 片），最后发 `finish_reason:'tool_calls'`；引擎回传 `role:'tool'` 结果后，第二回合输出最终中文回答（markdown 小标题 + 3–5 要点 + 一个代码块，约 150–250 字）。工具名固定用后端 `backend/src/agent/tools.ts` 的 `list_dir` / `read_file` / `write_file`，参数 `{ path }` / `{ path, content }` 指向演示 workspace 内文件。
  - 非流式（`stream:false`）返回普通 JSON completion。
- 调试：mock 记录每个请求的 `messages` 角色与 `tools` 名称到临时日志，便于核对引擎实际协议。

## §4 桌面启动与 CDP（`launch-desktop.mjs`、`cdp.mjs`）

- 隔离：Electron 有单实例锁与固定 `userData`（`desktop/main.cjs` 用 `app.getPath('userData')`）。启动时通过 Electron 参数 `--user-data-dir=<temp>/userdata` 覆盖 userData（Electron 启动参数优先于 `app.getPath`），并在启动前 `taskkill` 同名 Electron 实例不存在时继续；`DB_PATH=<temp>/app.db` 覆盖后端库路径。若 `--user-data-dir` 未生效（单实例锁拦截导致第二个实例立即退出），脚本报错并提示先关闭正在运行的桌面端，不自动杀用户进程。
- 启动命令：`npm start -- --no-build -- --remote-debugging-port=<cdpPort> --user-data-dir=<temp>/userdata`（等价于 `node scripts/desktop.mjs --no-build -- --remote-debugging-port=<cdpPort> --user-data-dir=<temp>/userdata`）；`--remote-debugging-port` 与 `--user-data-dir` 都必须位于 `--` 之后透传给 Electron。环境变量：
  - `DB_PATH=<temp>/app.db`
  - `COPILOT_DESKTOP_PORT=<backendPort>`
  - `WS_TOKEN=dev-token`
  - `FRONTEND_URL` 不设置（使用 `frontend/dist` 静态构建；若缺失则先 `npm run build` 一次，默认不加 `--no-build`，由 desktop.mjs 自动构建）
  - `ELECTRON_ENABLE_LOGGING=1`
- 窗口尺寸：`desktop/main.cjs` 固定 `1280×800`；录制不使用 `Emulation.setDeviceMetricsOverride` 覆盖真实窗口（会改变布局），成片分辨率按窗口实际内容区（约 1280×760 减去标题栏）取首帧尺寸，统一偶数 `-vf pad`；若需 1920×1080，在 `compose` 用 `scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:black`（画面保持真实比例）。SPEC 统一口径：**录制 1280×800 窗口内容区，成片 ≥1280×720**（时长 30–40s）。
- 等待 CDP：轮询 `http://127.0.0.1:<cdpPort>/json/list`，取 `type==='page'` 且 `url` 包含 `127.0.0.1`（静态服务）的目标，连接 `webSocketDebuggerUrl`（Node 24 全局 `WebSocket`）。
- 等待应用就绪：CDP `Runtime.evaluate` 轮询 `document.readyState==='complete'` 且存在 `[data-testid="sidebar-header-bar"]`（或 `[data-testid="session-workspace-tree"]`）；超时 90s 报错并输出日志尾部。
- 端口探测：启动前 `net.connect` 检查 `<repo>` 上的后端端口（默认 7801）；占用时说明「检测到已有后端在监听，若其复用则可能连到用户真实数据」——改为**顺延 +10** 选空闲端口（最多 5 次），并设置 `COPILOT_DESKTOP_PORT`。
- 清理：`taskkill /PID <pid> /T /F`（Windows）或 `kill(-pid)`；关闭 mock LLM；删除临时目录（除非 `--keep-temp`）。

## §5 分镜与录制（`storyboard.mjs`、`record.mjs`）

- 分镜为数组，每项 `{ id, at, caption?, voice?, action }`；`action` 为函数 `async ({ cdp, env, timeline }) => void` 或声明式对象（`click`/`type`/`key`/`scroll`/`wait`/`goto`/`eval`/`screenshot`）。
- 录制采用「动作 + 等待」与「独立帧采集」并行：`Page.startScreencast({format:'jpeg', quality: 80, maxWidth: 1280, maxHeight: 800, everyNthFrame: 1})`；每个 `Page.screencastFrame` 事件**先** `Page.screencastFrameAck({sessionId})`（必须逐帧 ack，否则 Chromium 停止推送），再把 `data`（base64 JPEG）异步落盘 `raw/frame-<idx>.jpg` 并记录 `{ t: Date.now()-t0, file }`（写盘用队列解耦，避免阻塞 CDP 消息处理）；动作结束后 `Page.stopScreencast`。若 screencast 帧数 < 5，回退 `Page.captureScreenshot({format:'jpeg', quality:80})` 每 100ms 定时采样。
- 固定 fps 重采样：以录制开始时间为 0，对 `i=0..N-1`（`N=ceil(duration*fps)`）取时间 ≤ `i/fps+0.5/fps` 的最近一帧（重复上一帧填补空档），序列写入 `frames/frame-%05d.jpg`；每段分镜记录 `[startSec,endSec]` 用于字幕窗口。
- 鼠标与键盘：通过 CDP `Input.dispatchMouseEvent`（先 `mouseMoved`，再 `mousePressed`/`mouseReleased`，`button:'left'`，`clickCount:1`）点击元素中心；`Input.insertText` 输入文本（支持中文，逐字分片 35ms/字）；`Input.dispatchKeyEvent`（`keyDown`/`keyUp`，`key:'Enter'`）发送。点击前 `Runtime.evaluate` 取 `getBoundingClientRect()` 并 `scrollIntoView({block:'center'})`。
- 光标提示：注入临时光标圆点/涟漪 DOM（`position:fixed; z-index:2147483647; pointer-events:none`），点击前移到元素中心，录制结束移除。
- 高亮：分镜可声明 `highlight: selector | selector[]`，注入 `outline: 3px solid #0969da; outline-offset: 4px; border-radius: 8px; box-shadow: 0 0 0 6px rgba(9,105,218,.18)`，下一步自动移除；不修改应用源码。
- 选择器（已核对代码，作为候选列表按序尝试；失败再按可见文本匹配，最后 `.click()` 回退，找不到仅记警告继续）：
  - 侧栏/会话区：`[data-testid="session-workspace-tree"]`、`[data-sidebar-session-list]`；新建会话入口 `[data-testid="sidebar-new-session"]`。
  - 侧栏会话行：`[data-testid="quick-chat-session-row"]`（点击其内 `button[data-sidebar-row]`）；按标题文本「重构 API 层」/「修复登录页样式」定位。
  - Composer：`textarea`（`aria-label` 为占位文案，`[data-prompt-composer-trailing-actions]` 内发送按钮 `button[aria-label="Send"]`/`Send message` 候选，可回退 Enter 键）。
  - 工具卡片：`[data-testid="tool-call-group"]`、`[data-testid="tool-call-row"]`、`[data-testid="view-tool-call"]`、`[data-testid$="-tool-call"]`、`[data-disclosure-row-button]`；diff 卡片文本含 `Create`/`index.html`/`write_file`。
  - 设置：侧栏底部 `button[aria-label="User profile and settings"]`（或 `[data-command="app.settings.open"]`）→ 设置页 `nav[aria-label="Settings"] ul button[role="option"]`（按文本 `Model providers` 点击）；面板 `[data-testid="model-providers-settings"]` / `[data-testid="model-provider-form"]`。
  - 会话详情/流式：`[data-testid="conversation-body"]`、`[data-testid="conversation-timeline"]`、`[data-testid="conversation-message-row"]`。
- 分镜内容（初版，共 38s，`at` 顺序累加；录制窗口 1280×800）：
  1. `intro`（0s，2.5s）：等待首页稳定；无操作。字幕由合成层叠加（画面淡入）。
  2. `home`（2.5s，4s）：高亮 `[data-testid="session-workspace-tree"]` 与侧栏；轻移鼠标；字幕「工作区 · 会话 · 仓库，一屏掌握」。
  3. `new-session`（6.5s，4s）：点击 `[data-testid="sidebar-new-session"]`；等 composer `textarea`；点击聚焦；字幕「新建会话，即刻开始」。
  4. `prompt`（10.5s，4.5s）：逐字输入提示词「请帮我重构 src/app.ts 的 API 层，并说明改动要点」；按 Enter 发送。
  5. `stream`（15s，10s）：等待流式回复与工具卡片出现（`list_dir`/`read_file`/`write_file`），滚动跟随回复；高亮工具卡片与 diff；字幕「流式输出 · 工具调用 · 实时 diff」。
  6. `sidebar`（25s，4s）：点击侧栏已有会话行（`sess_promo_1`）；等待会话详情；高亮侧栏；字幕「会话与工作区，随时切换」。
  7. `settings`（29s，5s）：点击侧栏头像/设置按钮 → 设置页 → 点击 `Model providers` → 高亮 `[data-testid="model-provider-form"]`；字幕「任意 OpenAI / Anthropic 兼容模型」。
  8. `outro`（34s，4s）：返回首页或保持设置；无操作，合成层叠加片尾。
  - 不设 Pulls 段（占位 token 无法访问真实 GitHub API）；如需 PR 展示，由故事板开关 `includePulls:false` 显式关闭，未来接入 mock GitHub 再启用。

## §6 合成（`compose.mjs`、`assets/`）

- ffmpeg 定位顺序：`process.env.FFMPEG_PATH` → `PATH` 中 `ffmpeg`/`ffmpeg.exe` → `scripts/promo/.cache/ffmpeg.exe`（或 `ffmpeg`）；都没有且未 `--no-download` 时，从 `https://github.com/eugeneware/ffmpeg-static/releases/download/b6.0/ffmpeg-<platform>-<arch>.gz` 下载（Windows: `ffmpeg-win32-x64.gz`，`curl -L` 或 Node `fetch` 到 `.cache/ffmpeg.exe.gz`，gunzip 后校验 `-version` 输出含 `ffmpeg version`），缓存到 `.cache/`（gitignore）；下载/解压/校验任一失败则抛错并提示 `FFMPEG_PATH` 或 `--no-download` 的用法（不静默产出半成品）。
- 视频编码：`-framerate <fps> -i frames/frame-%05d.jpg -c:v libx264 -pix_fmt yuv420p -crf 18 -preset medium -movflags +faststart`；成片统一 `1280×800` 或保持首帧偶数尺寸（首帧奇数宽高时 `pad=ceil(iw/2)*2:ceil(ih/2)*2`）。
- 叠加层（用 ffmpeg `filter_complex` 的 `drawtext`/`drawbox`）：
  - 片头：0–2.5s，黑色/深色底（`drawbox=...:color=0x0d1117:t=fill`）+ 产品名「GitHub Copilot Desktop · 重建版」+ 副标题「本地优先的 AI 编程工作台」，`drawtext` 配 `fade`（或用 `alpha` 表达式），0.5s 淡入、2.0s 淡出。
  - 字幕条：底部居中，先 `drawbox` 半透明黑底（`color=black@0.65`, `enable='between(t,start,end)'`），再 `drawtext` 白字；字体 `C:/Windows/Fonts/msyh.ttc`（存在则用；否则 `segoeui.ttf` 并改用英文文案表），`textfile=<utf8 文本>` 避免转义；`fontsize=30`、`fontcolor=white`、`x=(w-text_w)/2`、`y=h-90`。`enable='between(t,at,at+duration)'`。
  - 片尾：最后 4s，深色底 + 「npm start 即刻体验」+ `boxiaolanya2008/github-app-opensoure` + 许可（读取 `package.json` 的 name/version 与 `LICENSE` 首行，必要时截断）。
  - 高亮框：由录制层 DOM outline 已在画面内，合成层不重复绘制。
- 音频：默认尝试 TTS 旁白：PowerShell `System.Speech.Synthesis.SpeechSynthesizer`（`Microsoft Huihui Desktop` zh-CN；按分镜 `voice` 逐段合成 `tts/seg-<id>.wav`，脚本生成 `.ps1` 用 `SetOutputToWaveFile`），然后与视频按 `at` 混音（`adelay=<at*1000>|...` + `amix=inputs=N:normalize=0`，音轨不足时长时 `apad` 补静音，`-shortest` 对齐视频）；TTS 不可用/合成失败/无中文 voice 时静默降级为无音轨并写警告到 `promo.json.warnings`；`--no-audio` 跳过。
- 输出：`promo-output/promo.mp4`；同时写 `promo-output/promo.json`（`{ generatedAt, commit, fps, width, height, durationSec, frames, captions, steps: [{id, at, duration, caption, ok, warnings}], warnings: [] }`）。

## §7 文档与测试

- `docs/subsystems/99-promo-video.md`：子系统登记（职责、文件清单、命令、分镜修改方法、ffmpeg 缓存、已知限制）；`docs/INDEX.md` 增加一行（在「跨领域文档」表中登记 S99，或由 `node tools/audit-coverage.mjs --write-index` 重新生成前确认不被覆盖；若该工具会覆盖手写行，则同时更新 `tools/audit-coverage.mjs` 的索引表数据或改在 README 链接）。
- `scripts/promo/README.md`：用法、参数、自定义分镜（改 `storyboard.mjs`）、故障排查（端口占用、Electron 单实例、ffmpeg 下载失败、无 TTS）。
- 根 `README.md`、`README-ZH.md`：在 Running the app 附近加一行「Promo video: `npm run promo` → `promo-output/promo.mp4`（见 docs/subsystems/99-promo-video.md）」；`CHANGELOG.md` 顶部加一条 Unreleased/2026-12-30 记录。
- `.gitignore`：加 `promo-output/`、`scripts/promo/.cache/`、`.promo/`。
- `tests/promo-script.test.ts`：纯函数单测——`parseArgs`（默认值/覆盖/非法值）、`resampleFrames`（时间戳重采样到固定 fps、重复帧、空输入）、`buildFfmpegArgs`（含 drawtext 字幕/片头片尾/编码参数）、`buildStoryboardTimeline`（at 排序、总时长、字幕窗口）、`escapeDrawtext`（冒号/引号/反斜杠/中文路径）。不启动 Electron、不联网、不依赖 ffmpeg。

## §8 验收命令

```bash
npm run promo                 # 全流程；产出 promo-output/promo.mp4
npx vitest run tests/promo-script.test.ts
npm run typecheck
```

验收检查：`promo-output/promo.mp4` 存在且大小 > 500KB；`promo.json` 中 `durationSec` 在 30–40s；分辨率 ≥ 1280×720（默认 1280×800）；日志显示 Electron 与后端由 `npm start` 启动、screencast 帧数 > 0；真实用户 DB 的 mtime/大小未变（脚本启动前后各记录一次校验）；`promo.json.steps` 中 `stream` 段 `ok:true` 且记录到 ≥1 个工具卡片选择器命中。
