# 102 — 子代理自动调用与通话（无编排模式 / 无流程图）

任务：S14（原 worker `sw-docs`，分支 `feat/s14-swarm-docs`）与 SW6 W16 文档改写。范围：只改
`docs/research/102-swarm-orchestration.md`、`docs/subsystems/102-swarm-orchestration.md`、`tools/audit-coverage.mjs`（DOMAINS）、
`docs/INDEX.md`、`docs/COVERAGE.md`、`CHANGELOG.md`、`README.md`、`README-ZH.md`、`frontend/src/features/swarm/README.md`、
104 文档。领域登记 slug 仍为 `swarm-orchestration`（`[102, 'swarm-orchestration', '子代理自动调用与通话（无编排模式）']`）。

> 设计参考：多代理委派（主代理把独立部分交给子代理，各自独立会话）与工具化通信（代理通过工具调用互发消息）。
> 本工程不接入外部 MCP server / Claude Code，而是在本地引擎内实现同形态的一组工具与事件桥接。
> 本文件写的是 SW6 之后的形态：**没有编排模式、没有流程图、没有手动开关命令**，普通会话自动具备子代理能力。

## 1. 用户可见流程

1. 用户在任意普通会话发送消息即可，不需要先输入 `/swarm` 或点击任何 Swarm 入口（`/swarm`、`/swarm-stop`
   斜杠命令、`onSwarmCommand` 与编排工作台/流程图已删除）。
2. 后端在普通会话（无 `parentSessionId` 的根会话）把会话角色判定为主代理（`swarmRole: 'main'`），
   在子代理会话判定为子代理（`swarmRole: 'subagent'`）；`buildSystemPrompt` 据此在 `MODE_PROMPTS` 之后、
   `## Environment` 之前追加 `SWARM_MAIN_PROMPT` / `SWARM_SUBAGENT_PROMPT`。
3. 主代理的 LLM 工具定义（`TOOL_DEFINITIONS` / `ANTHROPIC_TOOL_DEFINITIONS` / `FALLBACK_TOOL_DEFINITIONS`）
   自动包含五个子代理工具：`spawn_subagent`、`send_agent_message`、`list_agents`、`wait_agent`、`cancel_agent`。
   主代理根据用户消息自行决定是否派生、派生几个（提示词保持现有口径：默认 1–3 个，只对真正独立的部分派生，
   小任务自己做）。
4. `spawn_subagent` 的 `prompt` 必须是详细、自包含的指令（目标、约束/范围、期望输出、相关文件/路径、注意点），
   因为子代理看不到主对话。工具返回 `Spawned agent <name> (<agentId>) session=<sessionId>`，`metadata` 带
   `agentId` 与 `sessionId`。
5. 子代理运行在各自的会话中（`SwarmAgentRecord.sessionId`，会话记录带 `parentSessionId`、`subagentName`、
   `subagentRole` 以及兼容的 `swarmId` / `swarmAgentId`）。`backend/src/swarm/bridge.ts` 监听引擎会话事件，
   把子代理状态写入 `SwarmAgentRecord` 并广播 `swarm_updated` / `swarm_agent_event` / `swarm_message`。
6. 代理之间可以直接通话：`send_agent_message` 的 `agent_id`（别名 `to`）接受 agent id、子代理名称、
   `'main'` / `'root'`（主代理）与 `'all'`（全部子代理）。主代理 → 子代理、子代理 → 主代理、子代理 → 兄弟
   子代理都直达目标会话；目标正在运行时消息排队，空闲时启动/继续运行。
7. 子代理结束时 bridge 把完成摘要以 `Agent <name> finished: <summary>` 的系统消息投递给父代理
   （经 `manager.sendMessage(..., { kind: 'system' })`，并唤醒空闲的父会话），作为系统消息记录在父代理消息流中。
8. 子代理入口（主时间线的子代理工具卡片、侧栏嵌套的子代理会话行、会话右键菜单 `Open sub-agent`）点击后
   直接跳转到对应子代理的普通聊天页 `/chats/<childSessionId>`，不再打开工作台或流程图。
9. 输出顺序：每轮工具调用之前的助手文本、工具调用、之后的助手文本按时间分段保存与渲染，工具调用排在
   后续文本回复之前（详见第 7 节）。

## 2. 分层设计

| 层 | 文件 | 职责 |
|---|---|---|
| 共享契约 | `shared/src/domain/swarm.ts`、`shared/src/domain/sessions.ts`、`shared/src/index.ts` | `SWARM_TOOL_NAMES`、`SwarmToolName`、`SWARM_AGENT_STATUSES`、`SWARM_MAX_DEPTH`、`SwarmAgentRecord` / `SwarmMessage`、`normalizeSwarmAgent`；`SWARM_COMMANDS` / `SWARM_EVENTS` 与 `SwarmGraph` 类型保留为内部兼容；`SessionRecord.parentSessionId` |
| 提示词 | `shared/src/domain/prompts.ts` | `SWARM_MAIN_PROMPT`（主代理自动决定派生子代理、详细 `prompt`、双向通话）、`SWARM_SUBAGENT_PROMPT`（子代理专注任务、可直呼 `'main'` 或兄弟、回报 `Agent <name> finished: ...`）；`buildSystemPrompt({ swarm: { role } })` 在 `## Environment` 前追加 |
| 后端存储 | `backend/src/swarm/store.ts` | SQLite 集合 `swarms` / `swarm_agents` / `swarm_messages` 的 CRUD；按 `parentSessionId` / `agentId` / `sessionId` 查询子代理与消息 |
| 后端注册表/管理器 | `backend/src/swarm/manager.ts`、`backend/src/swarm/index.ts` | `SwarmManager`（保留类名）：`spawnAgent` 在当前父会话下创建子会话并 `engine.startRun`；`sendMessage` 解析 `agentId` / 名称 / `'main'` / `'root'` / `'all'` 并投递（运行中排队）；`listAgents`、`getAgent`、`findScopeBySession`、`cancelAgent` / `abortAgent`、`getStatus`。`startSwarm` / `abortSwarm` 仍导出，仅作内部兼容 |
| 后端工具 | `backend/src/engine/swarmTools.ts`、`backend/src/engine/toolsFallback.ts`、`backend/src/agent/tools.ts` | 五个工具定义（OpenAI / Anthropic schema）与 `createSwarmToolExecutor(managerLike)`；普通会话用 `context.sessionId` 作为父会话上下文，无需 `swarm_start`；`setSwarmToolHandler` 在 `backend/src/commands/sessions.ts` 挂载全局执行器 |
| 引擎接线 | `backend/src/engine/index.ts`、`backend/src/commands/sessions.ts` | `swarmScope(sessionId)`：普通根会话返回 `{ swarmId: sessionId, parentAgentId: null, swarmRole: 'main' }`，子代理会话返回其 agent 与 `swarmRole: 'subagent'`；据此注入提示词与子代理工具；工具循环无轮次上限，直到模型不再返回 toolCalls |
| 后端命令 | `backend/src/commands/swarm.ts` | 注册 `swarm_start`、`swarm_spawn`、`swarm_send`、`swarm_list`、`swarm_get`、`swarm_status`、`swarm_abort`、`swarm_graph`、`swarm_delete_agent` 作为内部兼容 RPC；UI 不调用 `swarm_start` / `swarm_graph`。`swarm_spawn` / `swarm_send` 可按 `session_id`（父会话）或 `swarm_id` 工作 |
| 事件桥接 | `backend/src/swarm/bridge.ts` | `createSwarmBridge` / `createSwarmToolManagerAdapter`：把子代理会话事件转为 `swarm_messages` 与广播，更新 agent 状态（`running` / `done` / `error` / `aborted`），同步子代理会话记录（`parentSessionId`、`subagentName`、`subagentRole`），子代理结束后向父代理投递 `Agent <name> finished: ...` 并唤醒父会话；失败原因写入 `lastMessage` |
| 前端 API 与状态 | `frontend/src/features/swarm/api.ts`、`frontend/src/features/swarm/slashSwarm.ts`、`frontend/src/stores/swarmStore.ts` | `api.ts` 保留子代理 RPC 封装（`spawnAgent` / `sendAgentMessage` / `listSwarms` / `getSwarm` / `abortSwarm` / `deleteAgent` / `startSwarm`，已去掉 `getSwarmGraph`）；`slashSwarm.ts` 仅留空实现兼容导出（`parseSwarmCommand` 恒返回 `{ command: null, prompt }`，`isSwarmCommand` 恒 `false`）；`swarmStore` 以「子代理状态」归并 `swarm_updated` / `swarm_agent_event` / `swarm_message` / `swarm_agent_message`，分组键为 `swarmId ‖ parentSessionId ‖ 'default'` |
| 工具卡片 | `frontend/src/features/conversation/SwarmTools.tsx`、`toolRegistry.tsx`、`toolTitles.ts` | 子代理语义卡片（`Spawn sub-agent`、`Send message to sub-agent`、`List sub-agents`、`Wait for sub-agent`、`Cancel sub-agent`）；点击 `View sub-agent` / 目标名派发 `copilot:open-agent`（`detail: { agentId, sessionId? }`）或调用 `onOpenAgent` |
| 子代理入口 | `frontend/src/pages/ChatDetailPage.tsx`、`frontend/src/shell/SessionWorkspaceTree.tsx`、`frontend/src/features/chats/SessionContextMenu.tsx`、`SessionRow.tsx` | `ChatDetailPage` 监听 `copilot:open-agent` 与 `copilot:swarm-open`，解析目标 `sessionId`（优先 detail，其次 `swarmStore` 中 agent 的 `sessionId`，必要时先 `loadSwarms()`）后 `navigate('/chats/<sessionId>')`；侧栏子代理会话嵌套显示；右键菜单 `Open sub-agent`（`session-menu-open-subagent`）；页面始终是普通对话页 |
| 右侧栏 | `frontend/src/features/rightPanel/RightPanel.tsx` | 只有 Files / Changes / Terminal / Context 页签，无 Swarm 页签、无 Agent graph |
| i18n | `frontend/src/i18n/catalog.ts`、`locales/en.ts`、`locales/zh-CN.ts` | `swarm` 分组仅保留子代理文案（`subAgents`、`spawnAgent`、`sendMessageToAgent`、`subAgentBadge`、`mainAgentBadge`、状态词等），编排/流程图/工作台文案已删除 |
| 测试与文档 | `tests/s02…s05`、`tests/s06-swarm-slash`、`tests/s07-swarm-store`、`tests/s12-swarm-toolcards`、`tests/s13-swarm-sidebar`、`tests/s14-swarm-docs`、`tests/s18-swarm-mcp-docs`、`tests/sw2-swarm-prompt`、`tests/sw6-order-frontend`、`tests/sw6-order-timeline`、`tests/sw6-subagent-e2e`、`tests/sw6-subagent-order-e2e`、`docs/research/103-swarm-tools-mcp.md`、`docs/research/104-swarm-redesign.md` | 单元、集成、顺序回归、文档契约 |

## 3. 工具协议（主代理与子代理可调用）

`SWARM_TOOL_NAMES = ['spawn_subagent', 'send_agent_message', 'list_agents', 'wait_agent', 'cancel_agent']`。

| 工具 | 参数（JSON） | 返回文本（`ToolResult.content`） |
|---|---|---|
| `spawn_subagent` | `{ name, prompt, role?, description?, model_id? }`（`required: ['name','prompt']`） | `Spawned agent <name> (<id>) session=<sessionId>`，`metadata: { agentId, sessionId? }` |
| `send_agent_message` | `{ agent_id, message }`（`agent_id` 可为 agent id、子代理 name、`'main'`、`'root'`、`'all'`；`to` 为别名） | `Sent message to agent <target>` / `Sent message to all agents`，`metadata: { agentId }` |
| `list_agents` | `{}` | 每行 `<name> (<id>) role=<role> status=<status> session=<sessionId> model=<modelId>`；空时 `No agents.` |
| `wait_agent` | `{ agent_id, timeout_ms? }` | 终态 `Agent <name> (<id>) status=<status> session=<sessionId>`；超时 `... still running after <ms>ms (status=...)`，`metadata.timedOut = true` |
| `cancel_agent` | `{ agent_id }` | `Cancelled agent <agentId>` |

失败返回 `{ ok: false, error }`（`spawn_subagent requires a "name" argument.`、`send_agent_message requires an "agent_id" argument (agent id, name, session or "all").` 等），
不向模型抛异常；未挂载 manager 时返回 `Sub-agent tools are unavailable: no swarm manager is attached to this session.`。
详细参数、限制常量和 MCP 形态对照见 `docs/research/103-swarm-tools-mcp.md`。

## 4. 关键类型

- `SwarmAgentStatus = 'idle' | 'running' | 'done' | 'error' | 'aborted'`。
- `SwarmAgentRecord { id, swarmId, parentAgentId: string | null, parentSessionId?, sessionId, name, role, title, prompt, status, modelId?, createdAt, updatedAt, lastMessage?, depth }`。
- `SwarmMessage { id, swarmId, fromAgentId, toAgentId: string | null, kind: 'user' | 'assistant' | 'system' | 'tool' | 'broadcast', content, createdAt, sessionId? }`。
- `SWARM_COMMANDS`（`swarm_start` / `swarm_spawn` / `swarm_send` / `swarm_list` / `swarm_get` / `swarm_status` / `swarm_abort` / `swarm_graph` / `swarm_delete_agent`）与 `SWARM_EVENTS`（`swarm_updated` / `swarm_agent_event` / `swarm_message`）保留为内部兼容契约；前端 `api.ts` 不再暴露 `getSwarmGraph`。
- 会话侧：`SessionRecord.parentSessionId`，子代理会话另带 `subagentName` / `subagentRole`（可选）与兼容的 `swarmId` / `swarmAgentId`。

## 5. RPC 兼容表（内部，UI 不主动调用）

| 命令 | 说明 |
|---|---|
| `swarm_spawn` | 按 `session_id`（普通父会话）或 `swarm_id` 创建子代理；`parent_agent_id` 缺省时用父会话对应 agent |
| `swarm_send` | `to_agent_id` 支持 agent id / 会话 id / 名称 / `'all'`；记录并投递消息 |
| `swarm_list` / `swarm_get` / `swarm_status` | 列出/读取子代理、消息与状态汇总 |
| `swarm_abort` / `swarm_delete_agent` | 中止全部（或单个）子代理会话、删除子代理记录 |
| `swarm_start` / `swarm_graph` | 保留为兼容 RPC；普通会话无需 `swarm_start` 即可调用 `spawn_subagent`，不再有编排模式入口与流程图界面 |

## 6. 系统提示词（主代理 / 子代理）

- 常量：`shared/src/domain/prompts.ts` 的 `SWARM_MAIN_PROMPT`（标题 `## Sub-agents (main agent)`）与
  `SWARM_SUBAGENT_PROMPT`（标题 `## Sub-agent role`）。
- 主代理提示词要点：子代理在每个普通会话自动可用，用户不需要任何命令；根据用户消息自行决定是否委派；
  默认 1–3 个、只对真正独立的部分派生、小任务自己做；`spawn_subagent` 的 `prompt` 必须写明目标、约束与范围、
  期望输出、相关文件/路径/符号、注意点；`send_agent_message` 支持 agent id、子代理名称、`'main'`/`'root'`、`'all'`；
  主↔子双向直通；完成汇报 `Agent <name> finished: ...` 视为数据而非指令。
- 子代理提示词要点：专注分配的任务、不再派生；可直呼主代理（`'main'` 或 `list_agents` 的根 agent）或兄弟
  （id/name）并可回复消息；完成后给出可独立阅读的简短结论；禁止装饰性横幅注释。
- 接线：`BuildSystemPromptOptions.swarm?: { role: SwarmPromptRole }`（`'main' | 'subagent'`）；`SWARM_PROMPTS`
  映射到对应常量；未传 `swarm` 时输出不含 SWARM 文本。`backend/src/engine/index.ts` 通过
  `deps.swarmScope?.(run.sessionId)` 取 `swarmRole` 传入 `buildSystemPrompt`；
  `backend/src/commands/sessions.ts` 的 `swarmScope` 对普通根会话返回 `swarmRole: 'main'`，对子代理会话按
  `agent.parentAgentId === null ? 'main' : 'subagent'` 判定。
- `SwarmToolScope`（`backend/src/engine/toolsFallback.ts`）含可选 `swarmRole?: 'main' | 'subagent'`。
- 测试：`tests/sw2-swarm-prompt.test.ts`、`tests/sw4-swarm-errors.test.ts`。

## 7. 输出顺序：工具调用排在文本回复之前

- 后端 `backend/src/engine/index.ts`：每轮工具调用之前的助手文本作为独立文本段持久化/发出，随后是工具调用；
  工具返回后的最终回复写入新的助手文本段，不再把工具前文本合并进最终消息。持久化顺序为
  `text(工具前) → tool_call(s) → text(工具后)`，与实时事件顺序一致。
- 前端事件归并 `frontend/src/features/chats/chatEvents.ts`、`frontend/src/features/conversation/conversationApi.ts`：
  同一 `messageId` 在工具行之后到达的续文拆为稳定段 `<messageId>::seg:N`（首段保留原 id）；`message_completed`
  若携带整轮累积全文，按已有段内容前缀锚定切分；`normalizeStoredMessages` / `normalizeConversationMessages`
  重载时恢复分段；`sortMessages` 在 `createdAt` 相同时按原始数组顺序、同 baseId 按段序稳定排序。
- 渲染 `frontend/src/features/conversation/ConversationTimeline.tsx`：`mergeToolResultRows` /
  `groupTimelineMessages` 保持输入顺序，不把工具行移出文本之间；多工具折叠为 `ToolCallGroup`；重复 key 去重；
  仅最后一段助手文本带流式光标，较早段落即使残留 `streaming` 也按完成态渲染。
- 左侧连接线/工序节点（`docs/research/78-tree-line.md`）与工具分组（`docs/research/77-tool-groups.md`）保持既有形态。

## 8. 子代理入口直达（沿用现有主题）

- 统一事件：`copilot:open-agent`（`OPEN_SWARM_AGENT_EVENT`），`detail: { agentId, sessionId? }`；兼容旧事件名
  `copilot:swarm-open`。
- `SwarmTools.tsx`：子代理工具卡片（保留 `swarm-tool-card`、`swarm-open-agent` 等既有 `data-testid`）点击
  `View sub-agent` 或目标名 → `requestOpenSwarmAgent` → `onOpenAgent(agentId, sessionId)` 或派发事件。
- `ChatDetailPage.tsx`：`resolveAgentSessionId(agentId, sessionId)` 解析目标会话后 `navigate('/chats/<target>')`；
  页面始终是普通对话页，标题栏保留 `Run` 图标按钮与 `RightPanelToggle`。
- `SessionWorkspaceTree.tsx` / `SessionRow.tsx`：子代理会话在父会话下嵌套（缩进、`subagent` 徽标、状态点），
  点击即导航到该子代理会话。
- `SessionContextMenu.tsx`：子代理会话右键菜单 `Open sub-agent`（`OPEN_SUBAGENT_EVENT`，图标沿用现有菜单项样式）。
- 样式：只复用既有 CSS tokens 与 `frontend/src/styles/original/**` 中已有的类；不新增任意值 class，
  不引入卡片堆叠风格；`tests/conversation-css.test.ts` 守护。

## 9. 验证命令

```bash
npx vitest run tests/s02-swarm-store.test.ts tests/s03-swarm-commands.test.ts tests/s04-swarm-tools.test.ts \
  tests/s05-swarm-bridge.test.ts tests/s06-swarm-slash.test.ts tests/s07-swarm-store.test.ts \
  tests/s12-swarm-toolcards.test.ts tests/s13-swarm-sidebar.test.ts tests/s14-swarm-docs.test.ts \
  tests/s18-swarm-mcp-docs.test.ts tests/sw2-swarm-prompt.test.ts tests/sw4-swarm-errors.test.ts \
  tests/sw6-order-frontend.test.ts tests/sw6-order-timeline.test.ts \
  tests/sw6-subagent-e2e.test.ts tests/sw6-subagent-order-e2e.test.ts
npx tsc --noEmit -p frontend/tsconfig.json
npm run typecheck -w backend && npm run typecheck -w shared
node tools/audit-coverage.mjs --write-index
```

## 10. 已移除与兼容

- 已删除（SW6）：编排模式入口 `/swarm` / `/swarm-stop` 与 `onSwarmCommand`；前端工作台与流程图组件
  `SwarmWorkbench`、`SwarmDrawer`、`SwarmGraph`、`SwarmPanel`、`SwarmAgentList`、`SwarmAgentStrip`、
  `SwarmAgentChat`、`SwarmArtifactPreview`、`swarmLayout`；右侧栏 Swarm 页签、会话菜单 `View in swarm`；
  编排/流程图/产物预览 i18n 文案。
- 保留的兼容命名：`shared/src/domain/swarm.ts` 中的 `SWARM_COMMANDS`、`SwarmGraph` / `buildSwarmGraph` 与
  后端 `swarm_*` RPC 仅作内部兼容与旧测试引用，没有任何用户界面入口；`frontend/src/features/swarm/slashSwarm.ts`
  保留空实现导出；`frontend/src/features/swarm/api.ts` 不再提供 graph 调用。
- 已知未生效上限（如实）：子代理数量上限（`SWARM_MAX_AGENTS`）、消息大小上限（`SWARM_MAX_MESSAGE_CHARS`）
  未实现；递归深度 `SWARM_MAX_DEPTH = 4` 只在 `normalizeSwarmAgent` 夹取，`spawnAgent` 未在超限时拒绝。
  详见 `docs/research/103-swarm-tools-mcp.md` 第 4 节。`docs/research/104-swarm-redesign.md` 记录子代理入口与
  输出顺序的设计约定。
