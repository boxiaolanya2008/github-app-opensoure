# PLAN — SW7 对话界面修复（2027-01-02，已批准并合并）＋桌面端应用宣传片制作（Promo Video，2026-12-30）

> **当前生效的计划是下面的「SW7 对话界面修复」段落**（2027-01-02 批准并合并到 master，commit `b3ef3cb..3dc7016`）。
> 其后的「桌面端应用宣传片制作（Promo Video，2026-12-30）」是更早的计划，原文保留作为历史记录。
> 上一版计划归档于 [PLAN-v3-archive.md](PLAN-v3-archive.md)；对应规格归档于 [SPEC-v3-archive.md](SPEC-v3-archive.md)。
> SW7 子系统登记：[docs/subsystems/108-sw7-conversation-fixes.md](subsystems/108-sw7-conversation-fixes.md)；
> 调研：[docs/research/108-sw7-conversation-fixes.md](research/108-sw7-conversation-fixes.md)。
>
> **真实数据约束（2027-01-02 看板 #61，对全部 worker 生效）**：PLAN v2 中「空态改为真实引导/演示数据/完整交互」的
> 「演示数据」表述作废，统一改为**真实数据 + 真实空态**。禁止任何虚拟/假造数据（mock / demo / sample / 硬编码占位）
> 填入页面或补齐功能：前端接真实后端命令与真实 store 状态，后端缺失的命令/持久化/事件要真正补上；确实无数据时只
> 显示真实空态与可执行入口，不得伪造记录。下方 2026-12-30 宣传片计划里的「演示用 LLM / 演示 SQLite」只服务于离线
> 录屏脚本的临时目录（`os.tmpdir()`），不是产品页面数据来源，也不得被任何页面读取或回退。

## SW7 对话界面修复（2027-01-02，已批准并合并）

### 目标

修复 Canvas / 对话界面的 7 项问题，并顺带修复工具卡片 / 文件预览的行号错乱：

1. 删除会话底部状态栏的 `Stop` 按钮（`conversation-status-stop`）。
2. `Retry` 仅在连接异常时显示（配额、速率限制、工具失败、模型错误不显示重试）。
3. 用户修改模型 / 思考等级 / 上下文长度 / 模式后保存用户选择，重载会话后恢复。
4. 删除工具调用次数上限（引擎不再有 `MAX_TOOL_ROUNDS` 与超限汇总轮）。
5. 编辑历史消息直接替换原消息并截断后续上下文；有代码改动时弹出自定义勾选回退对话框，按文件回退。
6. 修复模型正常消息被误判为会话结束，以及回复被拆成「开始 / 中间 / 结束」多段或合并的问题。
7. 携带图片的消息发送后图片不可见（保留并渲染用户消息附件）。
8. （额外）工具卡片 / 文件预览行号错乱（换行、错位）。

### 架构与分工

| 任务 | 负责 | 交付 | 对应 PR / issue |
|---|---|---|---|
| T1 | ui-status-retry | `frontend/src/features/conversation/connectionError.ts`（`isConnectionError`）；`ConversationStatusBar` 移除 Stop；`ConversationTimeline` / `ConversationErrorRow` / `ChatDetailPage` 仅连接异常显示 Retry；测试 | PR #681 / issue #682 |
| T3 | backend-contract | `backend/src/engine/index.ts` 移除 `MAX_TOOL_ROUNDS` 与汇总轮（`for (;;)` 直到无 toolCalls）；`session_set_preferences` / `update_session` 保存 model/reasoningEffort/contextWindow/mode 并广播；`session_edit_message` 返回 `revertible_files` 并在 trailing 删除后以 KV `sessions:pending-revert` 暂存；新增 `session_revert_files` 按 `files` 回退 | PR #683 / issue #684 |
| T2 | frontend-page-prefs | `ChatDetailPage` 持久化并恢复模型/思考等级/上下文/模式；inline 编辑直接替换并截断上下文；新增 `RevertCodeFilesDialog`（`sessionActions.revertFiles`）；`ChatDetailPage` 不再渲染 `EditMessageDialog` | PR #688 / issue #689 |
| T4 | message-stream-attachments | `chatEvents.ts` 保留并规范化 `user_message` / 历史消息 `attachments`；`MessageBubble` 渲染 `user-message-attachments` 图片缩略图 / 文件 chip；分段边界含工具行；`message_completed` 不驱动结束，仅 `turn_end`/`idle`/`aborted` 结算 | PR #686 / issue #685 |
| 行号 | line-number-fix | `ViewTool.tsx` 行号列 `width: calc(gutter + 12px)` + `whitespace-nowrap`、行 `flex items-start`；`ConversationFilePreview` 行号列 `whitespace-nowrap`；`tests/sw7-line-numbers.test.ts` | commit 5fc2f88 / 3dc7016 |
| 测试对齐 | backend-contract-edit-flow | `tests/round18-edit-message.test.ts` 对齐新流程（inline 编辑 + `RevertCodeFilesDialog`） | PR #687（无对应 issue） |
| 文档 | docs-finalize | `docs/subsystems/108-*`、`docs/research/108-*`、更新 09 / 54-conv-* 文档、PLAN/SPEC/ISSUES/PR/INDEX/README/CHANGELOG | 本分支 `feat/docs-finalize` |

### 验收标准

- 7 项需求与行号修复均落盘并在 master；相关测试通过：`tests/sw7-message-attachments.test.ts`（15）、`tests/sw7-line-numbers.test.ts`（4）、
  `tests/round18-remove-retry.test.ts`、`tests/round18-edit-backend.test.ts`、`tests/round18-edit-ui.test.ts`、
  `tests/round18-edit-message.test.ts`、`tests/round10-session-prefs.test.ts`、`tests/sw4-swarm-errors.test.ts`、`tests/s18-swarm-mcp-docs.test.ts`。
- 文档无残留旧描述：状态栏 `Stop`/`Retry`、`MAX_TOOL_ROUNDS` / 12 轮上限、编辑前 `EditMessageDialog` 二选一、`message_completed` 驱动会话结束。
- `npx vitest run tests/round18-conventions.test.ts tests/s18-swarm-mcp-docs.test.ts` 不回归。
- issue #682 / #684 / #685 / #689 与 PR #681 / #683 / #686 / #687 / #688 在 `docs/ISSUES.md` / `docs/PR.md` 登记；CHANGELOG 新增 `## [3.15.0] - 2027-01-02`。
- PLAN v2（2027-01-02，20 个 worker）的验收中「页面与功能无占位空壳，空态改为真实引导/演示数据/完整交互」以本文件顶部
  「真实数据约束」为准：只允许真实数据 + 真实空态；「演示数据」表述作废。

---

# PLAN（历史）— 桌面端应用宣传片制作（Promo Video，2026-12-30）

> 以下为 2026-12-30 的宣传片计划原文，当前不再作为生效计划；SW7 段落见上方。
> 注意：其中「演示用 LLM」「演示用 SQLite」「mock LLM」等描述只属于离线录屏脚本（`scripts/promo/`），
> 在系统临时目录内自行生成、不触碰用户真实数据库、也不被任何产品页面读取；按顶部「真实数据约束」，产品页面不得
> 以其作为数据来源或回退。

## 目标

为用户重建的桌面端应用（Electron + 本地 Node 后端 + React 前端）制作一支可直接发布的宣传短片：

1. 通过 `npm start` 启动真实的桌面端程序（Electron 窗口 + 自动启动的本地后端），不另起一套网页替身。
2. 在真实应用内完成一段有说服力的操作演示：登录后首页 → 新建会话 → 输入提示词 → 模型流式回复（含工具调用卡片/思考块）→ 侧栏会话/工作区 → 设置与模型 Provider → PR/Issue 视图等。
3. 全程录屏并合成为成片：真实操作画面 + 片头/片尾 + 字幕（功能标注、中文旁白可选）+ 平滑镜头感（缓慢推拉/高亮框/光标提示）。
4. 输出到固定目录（默认 `promo-output/`），提供一键复现命令与说明文档。

## 约束与事实基础

- 桌面壳 `desktop/main.cjs` 支持 `--remote-debugging-port` 透传（`scripts/desktop.mjs ... -- <electron args>`），因此可用 CDP 附着到真实 Electron 窗口做输入/截图/录帧，无需 puppeteer/playwright。
- 系统无 ffmpeg；`npm view ffmpeg-static` 可达，ffmpeg 二进制可从 GitHub Release 下载（ffmpeg-win32-x64.gz，约 29 MB）。合成与音频（系统 TTS `Microsoft Huihui Desktop` zh-CN）可用 ffmpeg 完成。
- 演示用 LLM：不依赖外部真实模型/网络/账号。脚本在本地起一个 OpenAI 兼容的 mock LLM（SSE 流式，按脚本返回中文文案 + 可选的 `read_file`/`write_file` 工具调用，制造工具卡片与 diff 卡片），并把演示用 SQLite 数据库（含 GitHub 账号、workspace、mock provider）指向该 mock，避免污染用户真实数据库。
- 录帧方式：CDP `Page.startScreencast` 逐帧 JPEG 或按时间采样 `Page.captureScreenshot`；以 1600×1000（或 1920×1080）窗口、固定帧率（15–30 fps）落盘，再由 ffmpeg 编码为 H.264 MP4（兼容浏览器/剪辑软件）。
- 现有 `docs/qa/round9-final/capture-round9-final.mjs` 提供可复用的 CDP + mock 栈模式，但新脚本面向录宣传片，独立放在 `scripts/promo/`。

## 架构与分工

新增子系统 `scripts/promo/`（登记为 `docs/subsystems/99-promo-video.md`）：

| 模块 | 文件 | 职责 |
|---|---|---|
| 编排入口 | `scripts/promo/index.mjs` | CLI：`--out`、`--fps`、`--keep-temp`、`--no-audio` 等；顺序执行准备 → 启动 → 录制 → 合成 → 清理 |
| 演示环境 | `scripts/promo/demo-env.mjs` | 创建临时目录、生成/复制演示 SQLite（账号、workspace、provider 指向 mock）、写示例工作区文件；不触碰用户真实 DB |
| Mock LLM | `scripts/promo/mock-llm.mjs` | 本地 OpenAI 兼容 SSE 服务：按预设脚本逐字输出中文回复，支持工具调用（list_dir/read_file/write_file），带可配置延迟以贴合字幕节奏 |
| 桌面启动 | `scripts/promo/launch-desktop.mjs` | 以 `npm start -- --remote-debugging-port=<p>` 启动真实桌面端（`scripts/desktop.mjs` → Electron），通过 `/json/list` 取得 CDP 目标；就绪等待与退出清理 |
| CDP 客户端 | `scripts/promo/cdp.mjs` | 连接 Electron 调试目标，封装 `send`/`evaluate`/`click`/`type`/`scroll`/`screenshot`/`startScreencast` |
| 录制/操控 | `scripts/promo/record.mjs` | 按分镜时间轴执行动作并落帧（`Page.startScreencast` 或截图序列）、记录每帧时间戳 |
| 分镜脚本 | `scripts/promo/storyboard.mjs` | 声明式分镜数组：`{ at, action, caption, highlight, zoom }`；便于用户改文案/顺序/节奏 |
| 合成 | `scripts/promo/compose.mjs` | 定位或下载 ffmpeg（缓存到 `scripts/promo/.cache/`，gitignore）；帧序列 → 视频；叠加片头/片尾/字幕/高亮；可选 TTS 旁白与背景音乐 |
| 叠加层资源 | `scripts/promo/assets/` | 片头/片尾 SVG、字幕样式、字体路径（Windows 微软雅黑回退）、可选 bgm |
| 文档与测试 | `docs/subsystems/99-promo-video.md`、`scripts/promo/README.md`、`tests/promo-script.test.ts` | 子系统登记、使用说明、对分镜/帧/命令构造的纯函数单测 |

分工（单 worker 可顺序完成，文件互不重叠）：
- T1 基础设施：`demo-env.mjs`、`mock-llm.mjs`、`launch-desktop.mjs`、`cdp.mjs`、`index.mjs` 骨架（含端口探测、`--user-data-dir` 隔离、真实 DB 不变断言）。
- T2 分镜与录制：`storyboard.mjs`、`record.mjs`，覆盖片头/首页/新建会话/输入/流式回复/工具卡片/侧栏切换/模型设置/片尾（不依赖远程 GitHub API，无 Pulls 段）。
- T3 合成：`compose.mjs`、`assets/`、ffmpeg 获取与缓存、片头片尾与字幕、TTS 旁白（可选）。
- T4 文档/测试/验证：`docs/subsystems/99-promo-video.md`、`scripts/promo/README.md`、根 README/README-ZH/CHANGELOG 更新、`tests/promo-script.test.ts`、实际跑一次 `npm run promo` 产出 MP4 并校验时长/分辨率/帧数。

## 分镜（初版，共 38s，录制 1280×800 窗口；细则见 SPEC §5）

1. 片头（0–2.5s）：应用名 + 标语（合成层叠加，画面淡入）。
2. 首页/侧栏（2.5–6.5s）：真实 Electron 窗口，登录态首页；高亮侧栏会话/工作区；字幕「工作区 · 会话 · 仓库，一屏掌握」。
3. 新建会话（6.5–10.5s）：点击 New session，聚焦 composer；字幕「新建会话，即刻开始」。
4. 输入提示词（10.5–15s）：逐字输入中文提示词，Enter 发送。
5. 流式回复（15–25s）：mock LLM 流式输出中文 + 工具调用卡片（list_dir / read_file / write_file diff）+ 完成态；字幕「流式输出 · 工具调用 · 实时 diff」。
6. 侧栏切换（25–29s）：点击预置会话，切到会话详情；字幕「会话与工作区，随时切换」。
7. 模型设置（29–34s）：头像/设置 → Model providers → 高亮 provider 表单；字幕「任意 OpenAI / Anthropic 兼容模型」。
8. 片尾（34–38s）：合成层叠加片尾 + 「npm start 即刻体验」+ 仓库/许可。
   - 不设 Pulls 段（占位 token 无法访问真实 GitHub API）。

## 验收标准

- `npm run promo`（或 `node scripts/promo/index.mjs`）一条命令完成：启动真实桌面端（Electron 进程可见）、操控并录制、输出 `promo-output/promo.mp4`（H.264 + yuv420p，≥1280×720，时长 30–40s，有音轨或明确 `--no-audio` 说明）。
- 录制画面来自真实 Electron 窗口（不是 mock 页面/静态截图拼接），包含真实的流式回复与至少一个工具调用卡片。
- 不修改/不污染 `backend/data/app.db` 与 `%APPDATA%/copilot-rebuild/data/app.db`；演示库/Electron userData 只写临时目录；脚本可重复运行（幂等清理临时目录、结束 Electron/后端进程）。
- 文档：`docs/subsystems/99-promo-video.md` 登记并在 `docs/INDEX.md` 可查；`scripts/promo/README.md` 说明用法/参数/自定义分镜；根 README/README-ZH/CHANGELOG 有入口说明。
- 单测：`tests/promo-script.test.ts` 覆盖分镜解析/时间轴/ffmpeg 参数构造等纯函数，`npm test` 相关用例通过；`npm run typecheck` 不受影响。

## 风险与对策

- CDP 帧率不稳：优先 `Page.startScreencast`（逐帧 ack、写盘异步解耦）+ 时间戳重采样到固定 fps（重复帧填补空档），帧数不足时回退 `Page.captureScreenshot` 定时采样。
- 中文字体渲染：使用系统 `C:/Windows/Fonts/msyh.ttc`（微软雅黑）并在 ffmpeg drawtext 中指定 `fontfile`；缺失时回退 `segoeui.ttf` + 英文文案。
- ffmpeg 下载失败：`compose.mjs` 先查 `PATH`/`FFMPEG_PATH`/`scripts/promo/.cache/ffmpeg.exe`，再下载；下载/校验失败报错并提示 `FFMPEG_PATH`，不静默产出半成品。
- 真实后端端口冲突（7801 已被占用）：启动前探测并顺延 +10 选空闲端口（`COPILOT_DESKTOP_PORT`），不连用户已有后端。
- Electron 单实例锁：以 `--user-data-dir=<temp>/userdata` 隔离 userData 与单实例锁；若仍被拦截导致实例退出，报错提示先关闭正在运行的桌面端，不自动杀用户进程。
