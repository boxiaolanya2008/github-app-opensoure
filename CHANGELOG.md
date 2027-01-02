# Changelog

All notable changes to the reconstruction workspace are recorded here.

## [Unreleased] - 2027-01-02 — 真实数据约束（PLAN v2 看板 #61）

### Changed
- **禁止虚拟/假造数据**：PLAN v2 的「空态改为真实引导/演示数据/完整交互」表述作废，统一为**真实数据 + 真实空态**。页面与功能只能接真实后端命令/真实 store 状态/真实 SQLite 记录，缺失命令与持久化要真正补齐；无数据时只显示真实空态与可执行入口，不得伪造记录。
- 文档同步：`docs/PLAN.md` 顶部新增「真实数据约束」并把 2026-12-30 宣传片计划标注为仅离线录屏脚本（`os.tmpdir()` 临时库，不是产品数据来源）；`docs/SPEC.md` 顶部新增「真实数据契约」并在 §C 验收补充；`README.md` / `README-ZH.md` 新增 `## Data: real data only` / `## 数据：仅真实数据`；`docs/subsystems/38-mock-data.md` 改写为「已清空」现状（`shared/src/mock/**` 仅空模块、`backend/src/seed.ts` 无操作、`backend/src/github/demo-data.ts` 已删除），`docs/research/38-mock-data.md` 顶部标注为历史证据对照。

## [3.15.0] - 2027-01-02 — SW7 对话界面修复

### Fixed
- **删除状态栏 Stop 按钮 / Retry 仅连接异常显示（SW7 T1，PR #681 / issue #682）**：`ConversationStatusBar` 不再渲染 `conversation-status-stop`（`StopGlyph`/`showStop`/`handleStop` 移除，`onStop` 仅兼容保留）；新增 `frontend/src/features/conversation/connectionError.ts`（`CONNECTION_ERROR_PATTERN` / `isConnectionError`）；`ConversationTimeline` 的空态错误行、`conversation-error-banner`、最后错误行 Retry，`ConversationErrorRow` 的 `Try again`，以及 `ChatDetailPage` 的 `chat-send-error` Retry（`chat-retry-send`）仅在连接异常时显示。配额（`Monthly AI credits exhausted`）、速率限制、工具失败与模型错误不再显示重试。测试：`tests/round18-remove-retry.test.ts`。
- **工具调用次数上限删除 / 偏好保存 / 可回退文件（SW7 T3，PR #683 / issue #684）**：`backend/src/engine/index.ts` 移除 `MAX_TOOL_ROUNDS`、`TOOL_ROUND_LIMIT_SUMMARY_INSTRUCTION` 与超限汇总轮，工具循环 `for (;;)` 每轮携带 `tools`，直到模型返回 `toolCalls.length === 0`；`session_set_preferences` / `update_session` 持久化 `model`、`reasoningEffort`、`contextWindow`、`mode` 并广播 `session_updated`（带 mode 时额外 `session_mode_changed`）；`session_edit_message` 返回 `revertible_files`（trailing 文件工具操作目标）并在未同时回退时暂存到 KV `sessions:pending-revert`；新增 `SESSION_COMMANDS.revertMessageFiles = 'session_revert_files'`（`{ session_id, message_id?, files }` → `{ session_id, reverted_files, warnings }`），按选中文件回退，trailing 已删除时使用暂存。测试：`tests/sw4-swarm-errors.test.ts`、`tests/s18-swarm-mcp-docs.test.ts`、`tests/round18-edit-backend.test.ts`、`tests/round10-session-prefs.test.ts`。
- **前端会话偏好持久化、inline 编辑与按文件回退对话框（SW7 T2，PR #688 / issue #689）**：`ChatDetailPage` 从会话记录恢复 `mode` / 模型 / 思考等级 / 上下文，模型、模式、effort、context 选择经 `sessionActions.setSessionPreferences` 保存（`sessionStore` 支持 `modelId`/`mode`，乐观更新与失败回滚）；编辑消息直接调用 `sessionActions.editMessage` 替换并截断后续上下文，`revertible_files` 非空时打开新增的 `RevertCodeFilesDialog`（复选框默认未选、`revert-code-files-dialog` / `revert-code-file-checkbox` / `revert-code-files-confirm`），确认后 `sessionActions.revertFiles` 调 `session_revert_files`；页面不再渲染 `EditMessageDialog`。测试：`tests/round18-edit-ui.test.ts`、`tests/round10-session-prefs.test.ts`。
- **携带图片的消息附件不可见（SW7 T4，PR #686 / issue #685）**：`frontend/src/features/chats/chatEvents.ts` 的 `normalizeStoredMessages` 与 `user_message` 事件规范化并保留 `attachments`（兼容旧字段 `name/filename/path/mimeType/mime_type/dataUrl/data_url/url/size/kind/type` 与 `images`/`files`，从 `data:image` 推断 mime/kind）；`ConversationAttachment` 增加 `dataUrl` / `mime` / `thumbnail`；`MessageBubble` 在用户气泡正文下方渲染 `user-message-attachments`（图片缩略图 `user-message-attachment-image`，其余文件芯片 `user-message-attachment-chip`，pending/乐观消息同样显示）；引擎持久化用户消息 `attachments` 并在事件中携带。测试：`tests/sw7-message-attachments.test.ts`。
- **回复分段与会话结束误判（SW7 T4，PR #686 / issue #685）**：同一 `messageId` 在工具行或非助手文本行后续写拆为 `<messageId>::seg:N` 独立段，`text(工具前) → tool → text(中间) → tool → text(结束)` 顺序与完成态保持；`message_completed` 只完成该条消息，不再设置 `running:false`；仅 `status` 事件的 `turn_end` / `aborted` / `idle` 结算流式消息（`cancelled`/`error`/`interrupted:true` → `interrupted`）并结束 running。
- **工具卡片 / 文件预览行号错乱（commit 5fc2f88 / 3dc7016）**：`ViewTool.tsx` 行号列宽度改为 `calc(${gutterWidth} + 12px)` 并加 `whitespace-nowrap`，行容器 `flex items-start`；`ConversationFilePreview.tsx` 行号列与每个行号 `whitespace-nowrap`。测试：`tests/sw7-line-numbers.test.ts`。

### Changed
- **测试对齐（PR #687）**：`tests/round18-edit-message.test.ts` 对齐新编辑流程（inline 编辑 + `RevertCodeFilesDialog`，无 `EditMessageDialog`）。
- **文档登记（S108 / `sw7-conversation-fixes`）**：新增 `docs/research/108-sw7-conversation-fixes.md`、`docs/subsystems/108-sw7-conversation-fixes.md`；更新 `docs/subsystems/09-conversation.md`、`54-conv-status.md`、`54-conv-errors.md`、`54-conv-timeline.md`、`54-conv-message-bubble.md`；`docs/PLAN.md` / `docs/SPEC.md` 顶部加入 SW7 生效段落（原宣传片计划/规格保留为历史）；`docs/ISSUES.md` 登记 #682 / #684 / #685 / #689 与 PR #687 占位行，`docs/PR.md` 登记 #681 / #683 / #686 / #687 / #688；`docs/INDEX.md` 追加 S108 行；`README.md` / `README-ZH.md` 增加 `## SW7 conversation fixes` / `## SW7 对话修复`。`tools/audit-coverage.mjs` 未登记 S108，`docs/COVERAGE.md` 待其所有者重新生成。

## [3.14.0] - 2027-01-02 — 去编排模式：普通消息自动子代理、代理互发消息、子代理入口直达、工具调用在文本前

### Changed
- **移除编排模式与流程图（S102 / `swarm-orchestration`）**：删除 `/swarm`、`/swarm-stop` 斜杠命令与 composer `onSwarmCommand` 接入；删除前端工作台/流程图组件 `SwarmWorkbench`、`SwarmDrawer`、`SwarmGraph`、`SwarmPanel`、`SwarmAgentList`、`SwarmAgentStrip`、`SwarmAgentChat`、`SwarmArtifactPreview`、`swarmLayout`；右侧栏移除 Swarm 页签与 Agent graph，会话右键菜单 `View in swarm` 改为 `Open sub-agent`；i18n 删除编排/流程图/工作台/产物预览文案，保留子代理文案。`shared/src/domain/swarm.ts` 的 `SWARM_COMMANDS` / `SwarmGraph` 与后端 `swarm_*` RPC 仅作内部兼容。
- **普通消息自动调用子代理**：普通会话（无 `parentSessionId` 的根会话）由 `swarmScope` 判定为 `swarmRole: 'main'` 并自动注入 `SWARM_MAIN_PROMPT` 与五个子代理工具（`spawn_subagent`、`send_agent_message`、`list_agents`、`wait_agent`、`cancel_agent`），无需 `swarm_start`；`spawn_subagent` 要求详细、自包含的 `prompt`（目标、约束、期望输出、相关文件/路径、注意点），数量口径保持默认 1–3 个、小任务自己做；`SwarmManager` 改为普通会话可用的子代理注册表（保留类名与导出兼容）。
- **代理之间直接通话**：`send_agent_message` 的 `agent_id`（别名 `to`）支持 agent id、子代理名称、`'main'` / `'root'`、`'all'`，主↔子、子↔兄弟双向直达目标会话，运行中排队、空闲唤醒；子代理完成后 bridge 以 `Agent <name> finished: <summary>` 系统消息投递父代理并唤醒父会话，失败原因写入 `lastMessage`。
- **子代理入口点击直达**：`SwarmTools.tsx` 子代理工具卡片（`View sub-agent`）、侧栏嵌套子代理会话行、会话右键 `Open sub-agent` 统一派发 `copilot:open-agent`（`{ agentId, sessionId? }`）；`ChatDetailPage` 解析目标会话后 `navigate('/chats/<childSessionId>')` 打开普通聊天页，不再打开工作台；界面沿用现有主题（只复用既有 CSS tokens/类，不改 `frontend/src/styles/original/**`）。
- **文档与登记**：`README.md` / `README-ZH.md` 的 `## Swarm mode` / `## Swarm 模式` 改为 `## Sub-agents` / `## 子代理`；改写 `docs/research/102-swarm-orchestration.md`、`docs/subsystems/102-swarm-orchestration.md`、`docs/research/103-swarm-tools-mcp.md`、`docs/subsystems/103-swarm-tools-mcp.md`，新增 `docs/research/104-swarm-redesign.md`、`docs/subsystems/104-swarm-redesign.md`（子代理入口与输出顺序设计）；`tools/audit-coverage.mjs` DOMAINS 102 名称更新为「子代理自动调用与通话（无编排模式）」并新增 104 `swarm-redesign`；`frontend/src/features/swarm/README.md` 改写为子代理数据层说明（`api.ts`、`slashSwarm.ts`、`swarmStore`；UI 组件已删除）。

### Fixed
- **输出顺序：工具调用排在文本回复之前**：后端 `backend/src/engine/index.ts` 每轮工具调用前/后的助手文本分段写入并广播（`text(工具前) → tool_call(s) → text(工具后)`），不再把工具前文本合并进最终消息；前端 `chatEvents.ts` / `conversationApi.ts` 把同一 `messageId` 在工具行后的续文拆为 `<messageId>::seg:N` 稳定段并处理累积 `message_completed` 全文，`normalizeStoredMessages` / `normalizeConversationMessages` 重载恢复分段，`sortMessages` 同 `createdAt` 按原始顺序与段序稳定；`ConversationTimeline.tsx` 保持输入顺序、多工具折叠、重复 key 去重、仅最后一段流式。测试：`tests/sw6-order-frontend.test.ts`、`tests/sw6-order-timeline.test.ts`、`tests/sw6-subagent-order-e2e.test.ts`。

## [3.13.0] - 2027-01-01 — Swarm 多子代理编排模式（/swarm）

### Added
- **`/swarm` 编排模式（S102 / `swarm-orchestration`）**：输入 `/swarm [数字] [--name 名称] 任务` 启动多子代理编排，`/swarm-stop` 停止。`shared/src/domain/swarm.ts` 定义 `SWARM_COMMANDS`（`swarm_start` / `swarm_spawn` / `swarm_send` / `swarm_list` / `swarm_get` / `swarm_status` / `swarm_abort` / `swarm_graph` / `swarm_delete_agent`）与 `SWARM_EVENTS`（`swarm_updated` / `swarm_agent_event` / `swarm_message`）。
- **主代理 swarm 工具**：`spawn_subagent`、`send_agent_message`、`list_agents`、`wait_agent`、`cancel_agent` 进入 LLM 工具定义，由 `backend/src/engine/swarmTools.ts` 分发到 `SwarmManager`，主代理可派生并调度多个子代理。
- **后端存储、编排器与事件桥**：`backend/src/swarm/{store,manager,bridge}.ts` 以 SQLite 集合 `swarms` / `swarm_agents` / `swarm_messages` 持久化；子代理运行在各自会话中，引擎事件实时桥接为 swarm 消息并通知父代理。
- **前端界面**：`SwarmPanel`（`SwarmAgentList` + `SwarmAgentChat` 查看每个子代理 chat）、`SwarmGraph`（主代理与子代理关系图）、`SwarmDrawer`、右侧面板 `swarm` 页签、侧栏子代理会话嵌套、`SwarmTools.tsx` 工具卡片点击打开子代理、`swarmStore` 状态与事件合并、i18n `swarm` 分组。
- **文档登记**：`docs/research/102-swarm-orchestration.md`、`docs/subsystems/102-swarm-orchestration.md`、`tools/audit-coverage.mjs`（DOMAINS 新增 S102 `swarm-orchestration`）、`docs/INDEX.md`、`docs/COVERAGE.md`、`tests/s14-swarm-docs.test.ts`。

### Changed
- `README.md` / `README-ZH.md` 增加 Swarm mode 简短说明（原结构不变）。
- **Swarm 主界面重构（SW4）**：swarm 会话在 `ChatDetailPage` 中改为 `SwarmWorkbench` 工作台布局——顶部导航栏 `swarm-navbar` 切 Chat / Flow graph 两个页签（`swarm-nav-chat`、`swarm-nav-graph`），左侧概览 `swarm-overview-sidebar`（agent 列表、状态计数、Stop swarm，不再有 Broadcast 输入/按钮），右侧为对话/选中 agent 结果视图；Flow graph 全宽显示 `SwarmGraph`（`swarm-graph-view`）；不再渲染独立 `SwarmDrawer` 抽屉，页面保留唯一 `MessageComposer` 对主会话说话。新增 `SwarmWorkbench.tsx`（`tests/sw4-workbench.test.ts`）。
- **Swarm HTML 产物预览（SW4）**：新增 `SwarmArtifactPreview.tsx`（`swarm-artifact-preview` / `swarm-artifact-frame` / `swarm-artifact-empty` / `swarm-artifact-reload`），从子代理会话的工具消息里找出写入的 `.html` 并以 iframe `srcDoc` 预览（`tests/sw4-artifact.test.ts`）。
- **Swarm 提示词精简（SW4）**：`SWARM_MAIN_PROMPT` / `SWARM_SUBAGENT_PROMPT` 收紧为默认 1–3 个子代理，并禁止装饰性横幅注释（`<!-- ===== 标题 ===== -->` / `// ===== 标题 =====`）。
- `frontend/src/features/swarm/README.md`、`docs/research/102-swarm-orchestration.md`、`docs/subsystems/102-swarm-orchestration.md` 同步工作台布局、产物预览、引擎汇总与错误写入说明；`docs/qa/round19/capture-swarm.mjs` 新增 `checks.workbench` 并适配新布局。

### Fixed
- **Swarm 引擎轮次耗尽与失败原因**：引擎工具轮次不再有上限（`MAX_TOOL_ROUNDS` 已移除），每轮请求都带 tools，直到模型不再返回 toolCalls；swarm bridge/manager 在 agent failed 时把可读错误（`change.error` / `data.message`）写入 `agent.lastMessage`，前端 agent 列表与结果视图显示错误原因（`swarm-agent-error`）（`tests/sw4-swarm-errors.test.ts`）。
- **OpenCode Go 供应商 `x-opencode-session` 适配**：`baseUrl` 为 `opencode.ai` / `*.opencode.ai` 时，chat 请求（`backend/src/llm/client.ts` 与 `backend/src/engine/llmClient.ts` 的 OpenAI 兼容 / Anthropic 路径）与模型目录 `GET /models` 自动附加 `x-opencode-session: ses_<sessionId>`；引擎传入 `run.sessionId`、workflow 提示步骤传入 `run.id`，目录/连接测试使用进程内随机回退值。`shared/src/domain/llm.ts` 新增 `OPENCODE_SESSION_HEADER` / `isOpenCodeBaseUrl` / `openCodeSessionId` / `openCodeSessionHeaders`；修复 OpenCode Go 返回 `400 MissingSessionID`（"Request is missing x-opencode-session and cannot be routed efficiently"）。其它主机不附加该头。测试：`tests/opencode-session-header.test.ts`。

## [3.12.0] - 2026-12-31 — 第十八轮收敛：供应商自定义请求头、工作区右键删除与菜单图标、上下文弹层间距、Pulse 旁 token 箭头、编辑消息回退代码

### Added
- **模型供应商自定义请求头（S101 / `r18-edits-context-tokens` / R18-02 / R18-16）**：Provider 记录新增 `headers`（自定义 HTTP 请求头，`Header name` / `Header value` / `Add header` / `Remove header`），持久化并校验 header 名与值；模型目录请求（`list_provider_models`）与对话请求（OpenAI 兼容 / Anthropic）合并自定义头。Add/Edit model provider 表单新增 `Custom headers` 区域，编辑时回显。
- **工作区右键菜单删除与图标（R18-01 / R18-20）**：工作区/仓库组行右键菜单新增 `Delete workspace`（与 `Remove repository` 区分），后端 `delete_workspace` 命令与 `workspaceStore.deleteWorkspace` 持久化/回滚；菜单每项左侧带 16px 图标，全部菜单项调用真实 action。
- **会话右键菜单图标（R18-03）**：`SessionContextMenu` 每项（含 `Copy ▸` / `Open in… ▸` 子菜单）左侧 16px `aria-hidden` 图标，`Delete` 使用 danger 色，子菜单箭头保留在右侧。
- **Pulse 旁 token 箭头（R18-05 / R18-17）**：仓库头部 `Pulse` 标签旁显示 `↑ <上传 token> ↓ <下载 token>`（`Uploaded tokens` / `Downloaded tokens`），由只读命令 `repo_token_usage` 聚合该仓库/工作区下所有会话的 `totalInputTokens` / `totalOutputTokens`。
- **编辑消息并回退代码（R18-07 / R18-15 / R18-19）**：用户消息操作行新增 `Edit`（`message-edit-button`），气泡内可编辑（`Save` / `Cancel`），保存前弹出 `EditMessageDialog`（`Edit message`：`Cancel` / `Edit without reverting` / `Revert code changes & edit`）；后端 `session_edit_message` 截断该消息之后的对话并重跑，`revertCode=true` 时依据 engine 在工具执行前保存的文件快照恢复被 Write/Edit/Delete 改动的文件，无法回退的文件以 warnings 返回。
- **i18n / 集成测试 / QA（R18-09 / R18-10 / R18-11 / R18-12 / R18-14 / R18-18）**：`catalog.ts` 登记 `Custom headers`、`Delete workspace`、`Edit message`、`Revert code changes`、`Uploaded tokens` / `Downloaded tokens` 等文案；新增 `tests/round18-*.test.ts`、`docs/qa/round18/README.md`、评审、回归与视觉采集产物。

### Fixed
- **上下文弹层间距（R18-04）**：`UsageSummary` 的 `Context` 行标签列与进度条/百分比/明细行间距对齐，`System tools` / `MCP tools` / `Messages` / `Free space` / `Buffer` 不再被截断为 `System ...` / `Messag...`；弹层宽度与内边距与图 48 对齐，保留 `Tokens` 区块与既有交互。
- **用户消息细节（R18-06）**：用户消息气泡下方操作行（时间 + 复制图标）右对齐于气泡右缘，复制图标在时间之后、间距 4–6px、12px muted，hover/focus 显示；assistant 操作栏不受影响。
- **删除状态栏 Retry（R18-08）**：移除会话底部状态栏右侧 `conversation-status-retry` 与 `showRetry` 逻辑，`failed` 时仅显示状态点与 `Failed` 标签；错误消息行内的 Retry 保留。

### Changed
- `tools/audit-coverage.mjs`：`DOMAINS` 新增 S101 `r18-edits-context-tokens`；文档扫描支持 3 位编号（`\d{2,3}`）；重生成 `docs/INDEX.md` 与 `docs/COVERAGE.md`（S101 为 `complete`，无 missing 领域）。
- 新增 `docs/research/101-round18.md`、`docs/subsystems/101-round18.md` 与 `tests/round18-conventions.test.ts`。
- `README.md` / `README-ZH.md` 增加第十八轮变更清单。

### Notes
- 第十八轮各实现任务在并行 `feat/r18-*` 分支开发；合并后由协调者统一登记 `docs/ISSUES.md` / `docs/PR.md` 并同步 `package.json` 版本 3.12.0。

## [3.10.0] - 2026-12-30 — 第十轮收敛：状态栏菜单（Model/Effort/Context）、上下文 Tokens 与缓存命中率、会话偏好、@ 不预置、OAuth 自定义区块

### Added
- **状态栏菜单重构（S98 / `r10-status-effort-context` / R10-01）**：会话底部状态栏模型菜单改为一级 `Model` / `Effort` / `Context` 三行，各自向右展开子菜单：`Model` 为带 `Search models` 的搜索列表（✓ + 图标 + 模型名，`role=menu/menuitemradio/aria-checked`，↑↓ Enter Esc 键盘导航），`Effort` 为 `Low / High / Max`，`Context` 为上下文长度选项（如 128K / 200K / 1M）；上下文用量弹层移到右侧右对齐/向上展开，不遮挡输入栏。保留既有 `conversation-status-model-button` / `conversation-status-model-menu` / `status-context-ring` / `status-context-popover`，新增 `conversation-status-menu` 与 `conversation-status-menu-{model,effort,context}`、`conversation-status-model-search`、`conversation-status-{model,effort,context}-submenu`、`conversation-status-{effort,context}-option`。
- **上下文 Tokens 区块与缓存命中率（R10-02）**：`UsageSummary` 增加 `Tokens` 区块，显示 `↑ input (cached cached)` 与 `↓ output (reasoning reasoning)`，并按 `cachedTokens / inputTokens` 显示缓存命中率（输入为 0 时回退）；修复 `Context` 行标签前留空，标签左对齐、数值右对齐。
- **思考强度与上下文长度会话偏好（R10-03 / R10-04）**：`shared/src/domain/sessions.ts` 导出 `SESSION_REASONING_EFFORTS = ['low','high','max']`、`SessionReasoningEffort`、`SESSION_COMMANDS.setSessionPreferences = 'session_set_preferences'`；会话记录持久化 `reasoningEffort` 与 `contextWindow`，`send_message` 接受并透传到 LLM 请求选项（`reasoningEffort`、`contextWindow`）并广播 `session_updated`；`sessionStore` 与 `ChatDetailPage` 乐观更新并在重载后恢复；`useComposerModels` 提供 effort/context 选项 helper。
- **i18n / 集成测试 / QA（R10-07 / R10-08）**：`catalog.ts` / `en.ts` / `zh-CN.ts` 登记 `Model`、`Effort`、`Context`、`Low/High/Max`、`Search models`、`Tokens`、`cached`、`reasoning`、缓存命中率等文案；新增 `tests/round10-*.test.ts`、`tests/round10-integration.test.ts`、`docs/qa/round10/README.md` 与评审/采集产物。

### Fixed
- 状态栏上下文弹层位置偏左、`Context` 标签前留空；模型菜单只有平铺列表、无法在会话内调整思考强度与上下文长度。
- 点击输入栏 `@` 按钮会把 `@` 预填进输入框（R10-05：点击直接打开 Library 文件选择，不写入 `@`；手动输入 `@` 仍触发 mention 并带过滤，Esc/外点关闭并归还焦点）。
- GitHub OAuth 设置页 `Use a custom GitHub OAuth App` 区块默认折叠且有空行/间距不一致（R10-06：默认展开、移除折叠开关、统一间距）。

### Changed
- `tools/audit-coverage.mjs`：`DOMAINS` 新增 S98 `r10-status-effort-context`；重生成 `docs/INDEX.md` 与 `docs/COVERAGE.md`。
- 新增 `docs/research/98-round10.md`、`docs/subsystems/98-round10.md` 与 `tests/round10-conventions.test.ts`。
- `README.md` / `README-ZH.md` 增加第十轮变更清单。

### Notes
- 第十轮各实现任务仍在并行分支开发（R10-10 视觉采集、R10-11/R10-12 评审），合并后由协调者统一登记 `docs/ISSUES.md` / `docs/PR.md` 并同步 `package.json` 版本 3.10.0。

## [3.9.0] - 2026-12-30 — 第九轮收敛：登录/设备码重做、模型目录与状态栏、对话/输入栏保真、PR 页签与标题栏双击

### Added
- **登录与设备码重做（S94 / A 域）**：`/sign-in` 与设备码视图按原版 GitHub 品牌重做（Octocat、渐变波浪、三步设备码），默认登录改为设备码流程（不依赖 `redirect_uri`），浏览器 OAuth 降级为 Other sign-in options 次要路径；模型提供商 Refresh catalog 改为可勾选模型对话框；设置侧栏图标间距统一；会话状态栏支持上下文用量弹层与模型切换。
- **对话区滚动与行保真（S95 / `r9b-conversation-composer`）**：
  - 新增 `useConversationScroll`，修复滚轮滚动时消息列表跳回顶部，只在用户位于底部时自动跟随；新增悬浮滚动到底圆按钮。
  - 每条助手消息只保留一个复制按钮与一个时间戳，修正单换行/连续空行；思考行完成态显示 `Thought for Ns`，图标默认尺寸 ≥14px。
  - 新增 `DirectoryTree`（目录树渲染 `list_dir` 等文件列表），Create 卡片头显示 `Create <basename>` + `+N` 统计（`DiffStat`）。
  - 工具卡片与工具分组展开/收起补 `grid-template-rows` 0fr↔1fr 动画与 chevron 过渡，保留折叠状态持久化与运行组自动展开。
- **输入栏还原与 Library 文件选择（S95）**：新增 `LibraryMenu`、`useMentionItems`、`fileTypeIcons`（按语言/文件类型的 16px 图标）；修复 `@` 触发并可选文件/文件夹插入；补齐 Background / Artifacts 胶囊、`@` 与 `+` 按钮、麦克风、黑色圆形发送按钮、`Steer this session…` 占位（仅空值时显示）与底栏模型 · 模式状态。
- **会话列表与工作区面板（S95）**：`features/chats` 会话列表与工作区会话树/文件面板滚动与展示核对，保持滚轮位置、去除重复操作控件。
- **PR 页签与桌面标题栏（S96 / C 域）**：修复 Pull requests 列表页 Open / Closed / Merged / All 页签与搜索框/顶部按钮重叠；桌面端标题栏双击最大化/还原。
- **i18n 与测试**：`catalog.ts` / `en.ts` / `zh-CN.ts` 登记第九轮 A/B 域新增文案；新增 `tests/r9a-*.test.ts`、`tests/r9b-*.test.ts`、`tests/r9c-*.test.ts` 等目标测试。

### Fixed
- 滚轮上滚后被消息更新/尺寸变化重置回顶部；助手消息重复复制按钮与多余空行；工具/思考图标过小；目录列表为扁平文本而非目录树。
- 工具卡片/分组展开收起无过渡动画；输入栏 `@` 无法选择工作区文件、占位与 steered 文本重叠、发送按钮样式与原版不一致。
- Pull requests 列表页页签与搜索框重叠；桌面端双击标题栏不能最大化/还原。

### Changed
- `frontend/src/features/{conversation,composer,chats,workspaces,diff}/README.md`：登记第九轮新增文件/组件（`useConversationScroll`、`DirectoryTree`、`LibraryMenu`、`fileTypeIcons`、`useMentionItems` 等）。
- `tools/audit-coverage.mjs` 的 `DOMAINS` 增加 S94/S95/S96（由 R9-A-11 登记）；重生成 `docs/INDEX.md` 与 `docs/COVERAGE.md` 使 S95 `r9b-conversation-composer` 登记为 `complete`。
- 新增 `docs/research/95-r9b-conversation-composer.md`、`docs/subsystems/95-r9b-conversation-composer.md` 与 `tests/r9b-conventions.test.ts`。
- `package.json` 版本升至 3.9.0（由轮次收尾任务同步）；`docs/ISSUES.md` / `docs/PR.md` 追加第九轮记录。

### Notes
- 本轮各任务的 Issue / PR 编号由协调者合并后统一登记至 `docs/ISSUES.md` 与 `docs/PR.md`；S94/S95/S96 的 research/subsystem 文档随对应分支合并后，重跑 `node tools/audit-coverage.mjs --write-index` 即转为 `complete`。

## [3.8.0] - 2026-12-30 — 第八轮收敛：流式工具参数与实时 diff、SSE 平滑输出、工具卡片分组与语法高亮

### Added
- **写入/编辑文件逐行实时 diff（S75 / `75-write-diff-live`）**：写/创建/编辑文件工具在参数流式到达时按行实时渲染 diff，不再等待工具调用结束才一次性展示。
- **流式工具参数增量（S74 / `74-streaming-tool-args`、`74-tool-stream-frontend`）**：后端把工具调用参数的增量（tool_call_delta）逐步推送给前端，前端累积参数并驱动工具卡片实时更新。
- **SSE 逐 token 平滑输出（S76 / `76-sse-smooth`）**：后端 SSE 关闭缓冲（`X-Accel-Buffering: no` / no-buffer）并逐事件 flush，前端用 `requestAnimationFrame` 按帧平滑消费 token，避免整段突现。
- **工具调用分组头与折叠（S77 / `77-tool-groups`）**：连续的工具调用归入同一分组，提供分组头（标题 + 状态 + 折叠开关）并可展开/收起；工具卡片折叠状态统一管理（S87 / `87-tool-disclosure`）。
- **时间线左侧连接线与 Thought for 行（S78 / `78-tree-line`、S83 / `83-tool-titles`）**：对话时间线增加左侧连接线与工序节点；思考过程显示为 `Thought for …` 行。
- **工具卡片重做（S79–S82）**：
  - Bash / PowerShell 卡片（`80-bash-card`）与 View 卡片（`79-view-card`）：语法高亮、行号、footer meta（耗时/退出码/路径等）与复制按钮。
  - 共用 `ToolCodeView` 代码视图与行级 diff 算法 `lineDiff`（`81-tool-code-view`、`88-line-diff`）。
  - 统一 `ToolCardShell` 外壳（`82-tool-card-shell`）：标题、状态、chevron 与内容区一致。
- **流式消息平滑渲染（S84 / `84-smooth-render`）**：助手消息在流式接收与工具参数更新时平滑渲染，避免整块文字跳动。
- **第八轮视觉 QA（S85 / `85-visual-qa-round8`）、原版工具 UI 调研（S86 / `86-original-tool-ui`）与流式 UI 测试（S89 / `89-streaming-ui`）**：对照原版 bundle 的工具卡片 JS/CSS 核对结构、类名与文案，并补充流式渲染/工具卡片测试。

### Fixed
- 工具卡片在流式阶段显示占位与渐进内容，完成后补齐 footer meta 与复制操作；不再出现空卡或闪烁。
- 修复 SSE 通道下 token 到达后界面批量跳变的问题（分帧平滑输出）。

### Changed
- `tools/audit-coverage.mjs`：`DOMAINS` 登记 S74 `streaming-tool-args` / `tool-stream-frontend` / `tool-stream-backend`、S75 `write-diff-live`、S76 `sse-smooth`、S77 `tool-groups`、S78 `tree-line`、S79 `view-card`、S80 `bash-card`、S81 `tool-code-view`、S82 `tool-card-shell` / `tool-shell`、S83 `tool-titles`、S84 `smooth-render` / `smooth-message`、S85 `visual-qa-round8`、S86 `original-tool-ui` / `original-research`、S87 `tool-disclosure` / `disclosure-state`、S88 `line-diff`、S89 `streaming-ui` / `stream-tests`；文档扫描在同编号领域存在时优先归该领域，旧文档（如 `56-bash-card.md`、`56-tool-card-shell.md`）不再被新 slug 抢走；重生成 `docs/COVERAGE.md` 与 `docs/INDEX.md`（未合并文档如实保留 `missing`）。
- `README.md` / `README-ZH.md`：同步第八轮变更（流式工具参数与实时 diff、SSE 平滑输出、工具分组与连接线、工具卡片语法高亮/行号/footer meta/复制、`ToolCodeView`/`lineDiff`、流式消息平滑渲染）。
- `package.json` 版本升至 3.8.0；`docs/ISSUES.md` / `docs/PR.md` 追加第八轮记录（本任务先行登记）。
- 新增 `tests/r8-conventions.test.ts` 断言 CHANGELOG 3.8.0、`docs/INDEX.md` 含 S74–S89、关键文件与仓库约定文件存在。

### Notes
- 本轮各任务的 Issue / PR 编号由协调者合并后统一登记至 `docs/ISSUES.md` 与 `docs/PR.md`；S74–S89 的 research/subsystem 文档随对应分支合并后，重跑 `node tools/audit-coverage.mjs --write --write-index` 即转为 `complete`。

## [3.7.0] - 2026-12-30 — 第七轮收敛：登录持久化、账户菜单、思考/工具显示修复、Composer 控件与系统提示词

### Added
- **登录持久化（S66 / `66-login-persist`）**：登录态通过 cookie、Electron 持久分区（persistent partition）与本地 SQLite 恢复，重启应用后无需重新登录即可恢复已有会话与账户。
- **Composer 底栏控件（S70 / `70-composer-controls`）**：底栏的工作区、模型、模式与上下文用量均为可点击控件并向上弹出选择菜单，接入 `MessageComposer` 与 `NewSessionPage` 的 `?workspace=` 指定工作区新建会话。
- **原版系统提示词（S71 / `71-system-prompt`）**：从原版 bundle 提取系统提示词并接入后端 LLM 会话请求；设置页可查看/复制系统提示词。
- **worktree 清理脚本（S73 / `73-worktree-cleanup`）**：新增 `scripts/cleanup-worktrees.mjs`（默认 dry-run，`--apply` 执行，支持 `--merged-only` / `--branches-only` / `--yes`，以 `git worktree list --porcelain` 为唯一输入且永不触碰主工作树），配套 `docs/research/73-worktree-cleanup.md` 与 `docs/subsystems/73-worktree-cleanup.md`。
- **默认桌面端启动（S72 / `72-desktop-default`）**：`npm start` / `npm run dev` 默认启动 Electron 桌面端；网页版仅在显式传入 `--web` 时启用。

### Fixed
- **账户菜单向上展开（S67 / `67-account-menu`）**：侧栏底部账户菜单改为向上展开，避免被窗口底部裁剪。
- **移除 Projects 分区（S68 / `68-remove-projects`）**：侧栏删除 Projects 分区与 Project 入口，保留 Sessions 与工作区选择。
- **思考过程显示（S68 / `68-thinking`）**：修复思考过程（thinking）折叠行显示与内容截断问题。
- **移除工具下方重复结果行（S69 / `69-tool-results`）**：工具卡片下方不再重复显示同一份工具结果。

### Changed
- `tools/audit-coverage.mjs`：`DOMAINS` 登记 S66 `login-persist`、S67 `account-menu`、S68 `remove-projects` / `thinking`（按编号归入，支持多 slug）、S69 `tool-results`、S70 `composer-controls`、S71 `system-prompt`、S72 `desktop-default`、S73 `worktree-cleanup`；文档扫描在同 slug 多领域时优先匹配文件编号前缀；重生成 `docs/COVERAGE.md` 与 `docs/INDEX.md`（未合并文档如实保留 `missing`）。
- `frontend/src/i18n/catalog.ts`：新增 `loginPersist`、`accountMenu`、`composerControls`、`systemPrompt`、`worktree` 五个分组，文案逐字来自 bundle 或注明 GitHub 风格英文；`docs/research/27-i18n.md` 增补 §14。
- `README.md` / `README-ZH.md`：第七轮变更说明（登录持久化、账户菜单、Projects 分区移除、思考/工具显示修复、Composer 控件、系统提示词、默认桌面端启动与 `--web` 网页模式、`scripts/cleanup-worktrees.mjs` 清理说明）。
- `docs/ISSUES.md` / `docs/PR.md` 追加第七轮记录（本任务先行登记）。
- 新增 `tests/r7-conventions.test.ts` 断言 `docs/INDEX.md` 含 S66–S73、CHANGELOG 3.7.0、轮次文档与清理脚本存在。

### Notes
- 本轮各任务的 Issue / PR 编号由协调者合并后统一登记至 `docs/ISSUES.md` 与 `docs/PR.md`；S66–S73 的 research/subsystem 文档随对应分支合并后，重跑 `node tools/audit-coverage.mjs --write --write-index` 即转为 `complete`。

## [3.6.0] - 2026-12-30 — 第六轮收敛：工具卡片去冗余、SSE 事件流、侧栏工作区分组与上下文用量

### Added
- **SSE 事件流（S59）**：后端新增 `/events` SSE 端点，前端新增 `sseClient` 与 WebSocket 传输合并，会话事件可经 SSE 流式接收并与 WS 通道共享同一事件分发。
- **侧栏 Sessions 按工作区分组（S60）**：侧栏会话列表按工作区分组展示，支持工作区切换与展开/折叠。
- **指定工作区新建会话（S65）**：New session 可选择目标工作区/文件夹新建会话，工作区切换逻辑与工作区选择器（`WorkspacePickerDialog` / `WorkspacePickerPanel`）打通。
- **会话中切换模式（S61）**：对话内可切换模式（Autopilot / Interactive 等），模式状态随会话同步。
- **上下文用量底栏与弹层（S62）**：上下文用量从侧栏移到输入栏底栏，点击展开用量弹层；新增上下文相关命令与 UI。
- **第六轮全量审计（S63）与视觉 QA（S64）**：`docs/research/63-full-audit.md`、`64-visual-qa-round6.md` 及相关 subsystem 文档（随对应分支合并登记）。

### Fixed
- **工具卡片去冗余**：写/创建/编辑/删除文件卡片只显示 diff，不再附带原始 JSON 与参数；通用工具卡片仅显示原版输出内容，去除原始 JSON/参数噪声。

### Changed
- `tools/audit-coverage.mjs`：`DOMAINS` 登记 S59 `sse`（`59-sse` / `59-sse-client`）、S60 `sidebar-workspaces`（`60-sidebar` / `60-sidebar-data`）、S61 `mode`（`61-mode`）、S62 `context`（`62-context` / `62-context-ui`）、S63 `full-audit`（`63-full-audit`）、S64 `visual-qa-round6`（`64-visual-qa-round6`）、S65 `composer-controls`（`65-composer-footer` / `65-workspace-picker` 等按编号归入，`56-*` 多文件仍归 S56）；重生成 `docs/COVERAGE.md` 与 `docs/INDEX.md`（尚未合并的文档如实保留 `missing`）。
- `README.md` / `README-ZH.md`：补充第六轮说明（SSE、侧栏工作区分组、模式切换、上下文用量底栏、工具卡片输出清理），保留默认桌面端（Electron）与 `--web` 网页模式启动说明。
- `docs/ISSUES.md` / `docs/PR.md` 追加第六轮记录（本任务先行登记，其余由协调者合并后统一登记）。
- `package.json` 版本升至 3.6.0。

### Notes
- 本轮各任务的 Issue / PR 编号由协调者合并后统一登记至 `docs/ISSUES.md` 与 `docs/PR.md`；S59–S65 的 research/subsystem 文档随对应分支合并后，重跑 `node tools/audit-coverage.mjs --write --write-index` 即转为 `complete`。

## [3.5.0] - 2026-12-30 — 第五轮收敛：默认桌面端（Electron）、斜杠命令菜单与对话工具卡片按原版重做

### Added
- **Electron 桌面壳（S57）**：新增 `desktop/`（主进程 `main.cjs` + `preload.cjs`）：单实例锁（`requestSingleInstanceLock`，`second-instance` 转发参数）、`myapp://` 深链（`second-instance` / macOS `open-url` 解析后转给渲染进程与后端回调）、安全窗口配置（`contextIsolation: true`、`nodeIntegration: false`、宽 1280×800 / 最小 960×600）、自动拉起本地后端并加载构建后的前端；`preload` 仅通过 `contextBridge` 暴露最小 `window.copilotDesktop` API。
- **桌面启动与构建脚本**：`scripts/desktop.mjs`（`npm run desktop` / `desktop:dev`）、`scripts/dev-desktop.mjs`（后端 7801 + Vite 5173 + Electron 窗口的桌面开发启动器）、`scripts/desktop-build.mjs`（桌面前端构建与相对资源路径检查）；`package.json` 的 `start` 默认启动桌面端。网页版保留：`npm run dev -- --web`（或 `node scripts/dev.mjs --web`）、`npm run dev:frontend` / `dev:backend`、`npm run start:backend`。
- **第五轮视觉 QA（S58）**：`docs/research/58-visual-qa-round5.md`、`docs/subsystems/58-visual-qa-round5.md` 与 `docs/qa/round5/` 核对清单与截图（随对应分支合并登记）。

### Fixed
- **斜杠命令菜单（S56）**：按原版 JS/CSS 重做菜单布局，命令名与描述各占独立行、补齐 `line-height`/`min-height` 与间距，修复截图中的文字重叠与选中项错位；按原版 bundle 补齐斜杠命令数据（`/review`、`/mcp`、`/pr-open`、`/pr-merge`、`/pr-request-changes`、`/pr-approve`、`/pr-review-comment`、`/rubber-duck`、`/clear`、`/reset`、`/new`、`/rename`、`/fork`、`/merge-to-parent` 等）及过滤匹配规则。
- **对话工具卡片（S56）**：按原版 JS/CSS 全面重做——统一 `ToolCardShell` 外壳与通用行（标题/状态/耗时/chevron）；View / `list_dir` / `read` 目录与文件查看卡片；Create / write / edit / delete 文件卡片；Bash 命令卡片；Search 与 Web 工具卡片；Diff 与 FileChanges 视图；MCP、Plan、Approval 与 Question 卡片。
- **对话布局（S56）**：修复 composer 吸附底部遮挡最后一条消息与工具卡片的问题，时间线底部留白/流式布局保证内容完整可滚动可见。
- **消息与 Markdown 视觉（S56）**：消息气泡、思考/推理折叠行（`ThoughtRow` / `ReasoningBlock`）、Markdown 代码块/表格/引用/列表排版按原版对齐。

### Changed
- `tools/audit-coverage.mjs`：`DOMAINS` 登记 S56 `conversation-tools`（`docs/research/56-*.md`、`docs/subsystems/56-*.md` 多文件按编号归入）、S57 `desktop-shell`（`57-desktop-shell` / `57-desktop-runtime`）、S58 `visual-qa-round5`；重生成 `docs/COVERAGE.md` 与 `docs/INDEX.md`（尚未合并的文档如实保留 `missing`）。
- `README.md` / `README-ZH.md`：运行方式更新为默认 `npm start` 启动桌面端（Electron），补充网页模式命令与桌面构建说明。
- `docs/ISSUES.md` / `docs/PR.md` 追加第五轮记录（本任务先行登记，其余由协调者合并后统一登记）。

### Notes
- 本轮各任务的 Issue / PR 编号由协调者合并后统一登记至 `docs/ISSUES.md` 与 `docs/PR.md`；S56–S58 的 research/subsystem 文档随对应分支合并后，重跑 `node tools/audit-coverage.mjs --write --write-index` 即转为 `complete`。
- `package.json` 由桌面壳任务（R5-14）持有，版本号同步为 3.5.0 由该任务或协调者合并时完成。

## [3.4.0] - 2026-12-30 — 第四轮收敛：内置默认 GitHub OAuth App、对话区组件完整还原与文档登记

### Added
- **内置默认 GitHub OAuth App 凭据（S49）**：按项目所有者要求，仓库内置一对默认 OAuth App Client ID / Client Secret 作为兜底，开箱即可完成浏览器 OAuth 登录；`.env` / 进程环境变量（`GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET`）与设置项（`github.oauthClientId` / `github.oauthClientSecret`）仍可覆盖默认值，优先级不变。**安全提示**：内置 Client Secret 随源码公开，任何拿到仓库的人都可使用该 OAuth App 的配额与回调；正式部署或自建 App 时请务必通过 `.env` / 环境变量覆盖，且不要为该默认 App 授予超出必要的权限。
- **对话区组件完整还原（S54）**：对齐原版对话时间线，补齐思考过程（ThoughtRow）、读写/编辑/删除文件工具卡片、Bash 命令、搜索与 Web 工具、MCP 工具与 elicitation 交互、Diff / 文件变更视图、计划与待办（Plan / Todo）、审批与权限请求、提问（Ask）、附件与资源芯片、消息操作（复制/重试/分支等）、Markdown 流式渲染、错误行、状态栏与 usage、文件预览、加载行、空态轮播、对话/工具图标与工具调用行注册表、对话数据模型与 ingest，以及后端 `session_event` 事件对齐；配套对话组件与工具卡片回归测试、对话区 i18n 文案补齐。
- **第四轮视觉 QA（S55）**：`docs/research/55-visual-qa-round4.md`、`docs/subsystems/55-visual-qa-round4.md` 与 `docs/qa/round4/` 核对清单与截图（随对应分支合并登记）。

### Changed
- `tools/audit-coverage.mjs`：`DOMAINS` 登记 S54 `conversation-ui`（兼容 `docs/research/53-conversation-ui.md` 与 `54-conv-*.md` 多文件按编号/前缀归属）与 S55 `visual-qa-round4`；重生成 `docs/COVERAGE.md` 与 `docs/INDEX.md`。
- `README.md` / `README-ZH.md`：GitHub OAuth 配置说明更新为“默认已内置 OAuth App，可用 `.env` / 环境变量或设置项覆盖”，保留安全风险提示；补充对话区组件清单。
- `docs/subsystems/49-oauth-login.md`：记录内置默认凭据兜底与覆盖优先级（随对应分支合并）。
- `docs/ISSUES.md` / `docs/PR.md` 追加第四轮记录；`package.json` 版本升至 3.4.0。

### Notes
- 本轮 30 个任务（R4-01–R4-30）的 30 条 Issue（#166–#224 区间内）与 PR #167–#225（均已合并，2026-12-30）已登记至 `docs/ISSUES.md` 与 `docs/PR.md`；S54/S55 的 research/subsystem 文档已合并，重跑 `node tools/audit-coverage.mjs --write --write-index` 后 INDEX 汇总为 complete 53 / partial 1 / missing 0（S48 仍为 partial，仅 subsystems 文档）。

## [3.3.0] - 2026-12-30 — 第三轮收敛：GitHub OAuth 浏览器登录、登录门禁与原生文件夹选择器

### Added
- **GitHub OAuth 浏览器登录（S49）**：后端统一 OAuth 配置解析与状态命令（`github_oauth_start` / `github_oauth_status` / `github_oauth_config` / `cancel_github_auth` / `logout_github`）、`127.0.0.1` 本地回调服务器与 `state` 校验、token 表单交换；凭据只来自 `.env`/进程环境或设置项，仓库不硬编码任何 Client ID / Client Secret。前端新增 `GitHubBrowserLogin` 并在登录页与设置页 GitHub 分区接入。
- **登录门禁（S50）**：`RequireAuth` 包裹除 `/sign-in`、`/onboarding` 外的全部路由，未登录重定向到 `/sign-in` 并保留来源路径，已登录访问 `/sign-in` 返回来源页或首页。
- **原生文件夹选择器（S51）**：`pick_local_folder` 命令调用系统原生对话框（Windows `FolderBrowserDialog`、macOS `choose folder`、Linux `zenity`/`kdialog`），返回 `{ path, cancelled, error? }`，参数数组启动无 shell 注入面；前端工作区选择器接入。
- **账户菜单与云端账户分区（S48）**：`features/accountMenu`（`AccountMenu` / `CloudAccountSection`）接入壳层与设置页。
- **第三轮视觉 QA（S52）**：`docs/qa/round3/` 核对清单与截图（随对应分支合并登记）。

### Changed
- 首页/设置/登录页/Onboarding 流程与 i18n 文案对齐第三轮需求；`New session` 菜单与工作区选择弹窗修复；定时与测试补充（OAuth 流程、登录门禁、文件夹选择器、UI 测试）。
- `tools/audit-coverage.mjs`：`DOMAINS` 登记 S48 `account-menu`、S49 `oauth-login`、S50 `auth-gate`、S51 `folder-picker`、S52 `visual-qa-round3`；文档扫描支持按 slug 归属（`50-folder-picker.md` 归 S51，`50-auth-gate.md` 归 S50）；重生成 `docs/COVERAGE.md` 与 `docs/INDEX.md`。
- `README.md` / `README-ZH.md`：新增 GitHub OAuth 登录配置说明（复制 `.env.example` 为 `.env` 并填写 `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_OAUTH_CLIENT_SECRET`，不写入真实凭据）。
- `package.json` 版本升至 3.3.0。

### Fixed
- **Pull requests 标题重叠**：PR 列表/详情标题布局修复，不再与元信息重叠。
- 工作区选择弹窗与 `New session` 菜单交互修复。

### Notes
- 本轮各任务的 Issue / PR 编号由协调者合并后统一登记至 `docs/ISSUES.md` 与 `docs/PR.md`；S49–S52 的 research/subsystem 文档随对应分支合并后，重跑 `node tools/audit-coverage.mjs --write --write-index` 即转为 `complete`。

## [3.2.0] - 2026-12-29 — 第二轮收敛：UI 交互修复、独立登录/引导入口与 kcool.work 云端架构

### Added
- **云端浏览器认证（S43）**：`shared/src/domain/cloud.ts`（`CLOUD_COMMANDS`、云端记录类型与端点常量）、后端 `cloud_auth_start` / `cloud_auth_complete` / `cloud_auth_cancel` / `cloud_status` / `cloud_me` / `cloud_logout` 与云端数据命令、SQLite 云会话存储、跨平台打开系统浏览器、前端 `features/cloudAuth`（`CloudBrowserLogin`、`myapp://auth` 深链解析与回调捕获）、kcool.work 开发期假服务 `scripts/dev-cloud-fake.mjs` 与 `scripts/smoke-cloud.mjs`；默认 `http://kcool.work`，可用 `CLOUD_API_BASE` 覆盖。
- **云端界面（S44）**：`stores/cloudStore.ts` 与 `features/cloud` 公共组件（`CloudConnectionGate` / 空态 / 加载 / 错误）；补齐云端项目、工作流运行、Takeoff、Dreaming、项目壳层（`ProjectShellView`）与软件工厂界面，替换 `CloudNotConnected` 死路占位；新增云端路由 `/cloud-projects`、`/cloud/:workflowId/:runId?`、`/takeoff`、`/projects/:projectId`、`/software-factories`、`/dreaming/:accountId/:scope/:runId`。
- **独立登录与引导页（S45）**：新增独立 `/sign-in` 页面（GitHub 设备码登录 + 浏览器云端登录入口）；恢复完整独立 `/onboarding` 引导流并可强制重新进入；首页精简为原版内容并链接到独立登录/引导页。
- **UI 交互修复（S46）**：Composer 菜单通过 portal 渲染到视口顶层（向上展开不再叠在输入栏内）；设置弹窗内容区与导航可正常滚动且滚动条按需显示；新增 GitHub Primer 风格自定义 `Select`（listbox 键盘导航 / portal 定位 / aria）并在设置页与模型提供商选择器中替换原生 `<select>`。
- **第二轮视觉 QA（S47）**：`docs/research/47-visual-qa-round2.md`、`docs/subsystems/47-visual-qa-round2.md` 与 `docs/qa/round2/` 核对清单及截图。

### Changed
- `tools/audit-coverage.mjs`：`DOMAINS` 登记 S43 `cloud-auth`、S44 `cloud-ui`、S45 `auth-pages`、S46 `ui-fixes`、S47 `visual-qa-round2`；重新生成 `docs/COVERAGE.md` 与 `docs/INDEX.md`（S01–S47）。
- `README.md` / `README-ZH.md`：补充独立路由、云端页面、`CLOUD_API_BASE` 环境变量与云端登录协议说明。
- 登录/引导/云端界面 i18n 文案补充与校对；新增云端深链/store 测试、登录页测试与冒烟脚本、Composer 菜单与 Select 控件测试。

### Notes
- 本轮各任务的 Issue / PR 编号由协调者合并后统一登记至 `docs/ISSUES.md` 与 `docs/PR.md`；S43–S47 的 research/subsystem 文档随对应分支合并后，重跑 `node tools/audit-coverage.mjs --write --write-index` 即转为 `complete`。

## [3.1.0] - 2026-12-29 — T30 原生/UI 部件对齐、文档审计与仓库约定收尾

### Added
- `frontend/src/components/ui/ButtonGroup.tsx`（原版 `button-group-C7CH_e9N.js` 类名与 `data-button-group`）与 `ContextMenu.tsx`（`ContextMenu` / `ContextMenuItem` / `ContextMenuSeparator` / `ContextMenuLabel`，取自 `context-menu-8fv0nRoS.js`），并从 `@/components/ui` 导出；`Badge` 增加 `CounterLabel` 别名导出。
- `frontend/src/features/window/index.tsx` 新增 `SecondaryWindowChrome`（对齐 `SecondaryWindowChrome-8ZCdwuAa.js`）。
- 目录 README：`frontend/`、`backend/`、`shared/`、`frontend/src/`、`frontend/src/{components,lib,stores,pages}`、`backend/src/`、`backend/src/commands/`、`backend/test/`、`shared/src/`、`shared/src/domain/`、`scripts/`、`tools/`、`docs/`、`docs/{research,subsystems,qa}/`、`frontend/public/`。

### Changed
- 对照原版 chunk 核对 UI 基础件并修正不一致：`Tooltip` 按 surface 分离 motion（emphasis 150ms/scale-90、floating 200ms/scale-95）；`Select` 弹出层 `min-w-(--anchor-width) max-h-[min(20rem,var(--available-height))] px-1 py-2` 与选中项 `data-[selected=true]:bg-control-transparent-selected`；`SearchInput` 清除按钮改用原版 `size-6! rounded-small text-control-icon! ...` 并隐藏 WebKit 原生取消按钮。`lib/native.ts` 与 `windowsCustomTitlebar-C7J2bo3x.js` 逐项核对一致。
- `tools/audit-coverage.mjs`：`DOMAINS` 登记 S41 `llm-providers` 与 S42 `get-started`；标题/汇总按领域数动态生成；bundle 根目录支持 `COPILOT_EXTRACTED_DIR` 与同级主仓库回退（worktree 可运行）。重新生成 `docs/COVERAGE.md` 与 `docs/INDEX.md`（S01–S42；当前 complete 40 / partial 1 / missing 1）。
- `README.md` / `README-ZH.md`：修正过期的 `rebuilt/` 路径为实际 `frontend/`、`backend/`、`shared/`，补充开发命令与目录说明。
- `docs/research/36–40`、`docs/subsystems/36–40`、`docs/subsystems/13-canvas.md` 补充 T30 收敛/对齐记录；`tests/README.md` 补充 LF 注意事项。
- `docs/ISSUES.md` / `docs/PR.md` 补充格式说明与 T30 记录；`docs/INDEX.md` 中 S93 说明同步。

### Fixed
- worktree 检出为 CRLF 时 vitest 导入 `.mjs` 报 `SyntaxError: Invalid or unexpected token`：统一本任务涉及文件为 LF，`npx vitest run tests` 恢复 5 文件 49 tests 全通过；`npx tsc --noEmit -p frontend/tsconfig.json` 0 错误。

## [3.0.0] - 2026-12-29 — 真实功能补全（30 功能成员 + 5 清理/验证成员）

### Added / Changed
- **GitHub 登录与账户**：真实 PAT 校验与 OAuth Device Flow（`account_sign_in` / `account_start_login` / `account_poll_login` / `refresh_github_account_auth` 等），token 仅存本地 SQLite 且不回传前端；Onboarding、AddAccountDialog、账户切换、设置页 GitHub 分区全部真实可用。
- **真实 GitHub REST 客户端**（`backend/src/github/client.ts`）：PAT/企业主机/ETag 缓存/401·404·限流错误码，支持 `GITHUB_API_BASE_URL` 覆盖用于离线验证；删除全部演示数据。
- **真实 GitHub 数据**：仓库/代码浏览、Pull Requests（列表/详情/评审/评论/合并/GraphQL 线程与草稿）、Issues（列表/详情/创建/评论/标签/指派人）、My Work / Inbox（通知、review-requested、assigned）、Activity / Security / Pulse、通知、Gists、全局搜索（本地 + GitHub search API）。
- **LLM 提供商与 API Key**：设置 → Model providers 填 OpenAI 兼容 / Anthropic 的 baseUrl + API key、拉取模型、Test connection、选择 Active model；无 key 时明确提示不产生假回复；apiKey 列表打码。
- **真实流式聊天与会话**：OpenAI 兼容 / Anthropic SSE 流式，`session_event`（delta / tool_call / tool_result / status / error），取消、重试、持久化；会话 CRUD/重命名/归档/分叉。
- **Agent 工具调用**（`backend/src/agent/tools.ts`）：read_file / write_file / list_dir / search_files / run_command / git_status / git_diff，限定工作区内执行并防路径越界；对话中渲染工具卡片。
- **真实工作区**：打开本地目录或 clone GitHub 仓库、文件树/读写/搜索、真实 git（status/diff/commit/discard/branch）、真实 shell 终端（PowerShell/cmd/bash 进程）、DiffViewer、文件查看/编辑器接真实文件。
- **工作区选择器**：Composer / NewSessionPage 三视图选择器（已有工作区 / Open folder / GitHub 仓库）。
- **右侧边栏**：ChatDetailPage 与 WorkspaceView 的 Toggle panel，Tabs：Files / Changes / Terminal / Context，宽度可拖拽并持久化。
- **其余真实化**：设置页（8+ 分区、敏感键拒绝、代理凭据）、首页/最近页、扩展/MCP/技能/连接器配置管理、工作流步骤真实执行（prompt 调 LLM、run_command 在 workspace 执行）、画布 9 种可编辑类型与空间/小组件持久化、语音（Web Speech API，无假转写）、诊断/健康/年度回顾、flags/遥测（默认关闭，门控写入本地）、命令面板真实命令、i18n 保留真实使用中的原文案。
- **删除虚拟数据**：移除 `shared/src/mock/**`、`backend/src/seed.ts` 种子、`backend/src/github/demo-data.ts` 以及各 feature 的假数据/假兜底/硬编码示例；首次启动空库，未登录/未配置显示真实空态或引导。

### Verification
- `npm run typecheck` 0 错误；`npm run build` 成功；`npm test` 7 文件 73 tests 通过；`node scripts/verify-backend.mjs` 30/30 PASS（假 GitHub + 假 LLM SSE）；`node tools/css-verify.mjs --list` 23/23 PASS（CSS 基线标签 `css-baseline`）。
- 功能验证报告：`docs/VERIFY-AUTH-API.md`（36/36）、`docs/VERIFY-CHAT-WORKSPACE.md`（36/36）、`docs/VERIFY-UI.md`（15/15 路由、16/16 交互）、`docs/VERIFICATION.md`。
- 前端清理审计：`docs/CLEANUP-FRONTEND.md`（53/53 条收敛）；后端清理：`docs/CLEANUP.md`。
- 契约文档：`docs/RUNTIME-SPEC.md`。

## [2.1.0] - 2026-12-29 — 设置弹窗化 + 原版 CSS 可读性重写

### Changed
- 设置改为模态弹窗（fix-settings）：覆盖在当前页面之上的居中 dialog + 半透明遮罩，底层页面保持渲染；左列账户/搜索/分区/仓库，右列标题 + 关闭 X + 滚动内容；齿轮按钮/命令面板/Ctrl+, / 直接访问 `/settings` 均可打开，X/Esc/点击遮罩关闭并回到原页面；滚轮悬停弹窗任意区域（含左列与遮罩）都能滚动内容区，支持 PageUp/PageDown/方向键。
- 原版 CSS 可读性重写（css-01..css-20）：22 个原版压缩单行 CSS 整理为多行可读格式（2 空格缩进、每条声明一行、`prop: value` 单空格、规则间空行、嵌套 at-rule 递归缩进）；只改排版，选择器/类名/属性/值/颜色/变量/url/注释一律不变。
- 最大的 `app-base.part1..8.css`（828KB）拆为 8 个自平衡的 `@layer utilities { ... }` 分片、`github-theme.part1..2.css`（95KB）拆为 2 个分片，由 `frontend/src/styles/original/index.css` 按原顺序导入；同名 @layer 块按 CSS 规范追加到同一层，语义等价。

### Added
- `tools/css-verify.mjs`（CSS 语义校验：与 git HEAD 原版对比 token 流，支持分片 @layer 合并归一化；`--list` / `--json`），当前 23/23 PASS。
- `docs/CSS-REWRITE.md`、`frontend/src/styles/README.md`、`docs/subsystems/03-css-formatting.md`（拆分规则、格式化规范、校验方法与文件清单）。

## [2.0.0] - 2026-12-29 — v2 推翻重建（忠实还原）

### Changed
- 推翻 v1 自创界面/主题/侧栏/英文新文案：清空 v1 的 `shared/ backend/ frontend/ tests/ scripts/ tools/` 源码与全部 v1 文档，仅保留工作区约定文件、原版素材与最小基线。
- v2 保真基线：原版 22 个 CSS 复制到 `frontend/src/styles/original/`，原版静态素材（app-icons、canvas-icons、connector-icons、featured-assets、icons、images、mcp-icons、model-icons、universe-connectors、favicon、first-paint-theme.*、assets/ 字体与图片）复制到 `frontend/public/`；线协议恢复为原版 flat envelope（`{type, request_id, ...params}` / `{request_id, data}` / `{request_id, error, error_code, data:null}`）。
- `docs/PLAN.md`、`docs/SPEC.md` 升级为 v2：视觉/结构/文案以 `github-app-no-soure/files/github-exe-extracted` 原版为唯一来源，仅对代码标识符做领域化重命名。
- 40 个成员 `redo-01..redo-40` 按 R01–R40 领域切片并行还原（边读原版 bundle 分块边写代码与文档），产出 `docs/research/NN-*.md` 与 `docs/subsystems/NN-*.md`。

### Added
- 2026-12-29: `tools/audit-coverage.mjs`（Node 纯 ESM，零依赖）：读取 `_report.json`（1854 条），按 R01–R40 归类资产，支持 `--json`、`--markdown`、`--write`、`--write-index`。
- 2026-12-29: 资产归类结果：1854 条 = 1852 条归类到 R01–R40 + 2 条非代码元数据（`.build-fingerprint`、`license-notices.json`）+ 0 条未归类；类别分布 `js-view` 798、`syntax` 332、`js-state` 169、`icon` 136、`locale` 78、`font` 77、`theme` 66、`vendor` 57、`hash-chunk` 56、`media` 47、`css` 23、`worker` 11、`html` 2、`metadata` 2。
- 2026-12-29: 56 个纯哈希命名 chunk（`/assets/[A-Z0-9]{8}-*.js`）通过相对导入关系迭代不动点投票全部解析到 R26（Mermaid 实现及共享运行时），未解析 0。
- 2026-12-29: `docs/COVERAGE.md`（覆盖矩阵，由 `--write` 生成）与 `docs/INDEX.md` 重写为 v2 登记表（S00 资产清单、S90–S94 跨领域文档、S01–S40 领域行：成员 redo-NN | 状态 | research 链接 | subsystem 链接，状态按磁盘实际文件判定，由 `--write-index` 生成）。
- 2026-12-29: `docs/research/39-docs-audit.md` 与 `docs/subsystems/39-docs-audit.md` 记录审计方法、分类规则、统计结果与维护约定。

## [Unreleased] — v1（已推翻）

### Added
- 2026-12-29: Workspace scaffolding (`LICENSE`, `README.md`, `README-ZH.md`, `AGENTS.md`, `CLAUDE.md`, `docs/INDEX.md`).
- 2026-12-29: Generated `docs/research/ASSET-INVENTORY.md` (1854 asset entries from `_report.json`).
- 2026-12-29: Phase 1 research — 30 read-only planner members surveying the extracted bundle.
- 2026-12-29: Workspace baseline for the TypeScript monorepo (`shared/`, `backend/`, `frontend/`, root `package.json`, `tsconfig.base.json`, `.gitignore`).
- 2026-12-29: Parallel reconstruction by 40 orchestrated members (T01–T40): shared protocol/domain/mock packages, Node.js WebSocket + SQLite backend commands, React/Vite frontend pages, features, stores and styles; identifiers renamed to domain semantics.
- 2026-12-29: Asset coverage audit tool `tools/audit-coverage.mjs` (Node ESM, no dependencies; supports `--json` and `--markdown`).
- 2026-12-29: `docs/COVERAGE.md` coverage matrix: 1854 extracted assets → 1852 assigned to 40 domains (incl. 56 pure-hash Mermaid chunks), 2 non-code metadata, 0 unclassified.
- 2026-12-29: `docs/research/39-docs-audit.md` and `docs/subsystems/39-docs-audit.md` documenting audit method, classification rules and conclusions.
- 2026-12-29: `docs/INDEX.md` expanded to the full 01–40 subsystem registry with member, status and research/subsystem document links.
- 2026-12-29: Pure-hash chunk audit — all 56 `/assets/[A-Z0-9]{8}-*.js` chunks resolved by import/export graph to domain 26, 0 uncovered.
- 2026-12-29: Re-export shim classification fixed — final totals 1852 assigned + 2 non-code metadata + 0 unclassified = 1854, 40/40 subsystem docs complete.
