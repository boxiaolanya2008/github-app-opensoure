# S102 子系统 — 子代理自动调用与通话（无编排模式 / 无流程图）

调研记录：`docs/research/102-swarm-orchestration.md`。登记 slug：`swarm-orchestration`。
范围：汇总自动子代理的模块、数据流、输出顺序与所有权；本子系统不再有前端编排工作台/流程图/抽屉/右侧页签。

## 1. 职责

- 普通会话自动具备子代理工具，无需任何命令或模式：主代理（普通根会话，`swarmRole: 'main'`）按用户消息
  自行决定是否派生及数量（沿用提示词口径：默认 1–3 个、只对独立部分派生、小任务自己做），
  `spawn_subagent` 传入详细、自包含的 `prompt`。
- 代理之间直接通话：`send_agent_message` 的 `agent_id`（别名 `to`）接受 agent id、名称、`'main'` / `'root'`、`'all'`，
  主↔子、子↔兄弟双向投递，运行中排队、空闲时唤醒。
- 每个子代理运行在独立会话（记录带 `parentSessionId`、`subagentName`、`subagentRole`）；完成后由 bridge
  向父代理投递 `Agent <name> finished: <summary>` 系统消息并唤醒父会话。
- 子代理入口（工具卡片 / 侧栏嵌套会话行 / 右键 `Open sub-agent`）点击直接跳转 `/chats/<childSessionId>`。
- 输出顺序：工具调用排在文本回复之前——工具前文本、工具调用、后续文本按时间分段持久化与渲染。
- 移除：`/swarm`、`/swarm-stop`、`onSwarmCommand`、编排工作台与流程图组件、右侧 Swarm 页签、`View in swarm`、
  编排/流程图 i18n 文案。

## 2. 模块与所有权

| 模块 | 位置 | 职责 |
|---|---|---|
| 前端模块说明 | `frontend/src/features/swarm/README.md` | 子代理数据层说明（`api.ts`、`slashSwarm.ts`、`swarmStore`、`SwarmTools.tsx`、侧栏与页面接线）；旧 UI 组件已删除 |
| 契约 | `shared/src/domain/swarm.ts`、`shared/src/domain/sessions.ts` | `SWARM_TOOL_NAMES`、状态常量、`SWARM_MAX_DEPTH`、`SwarmAgentRecord` / `SwarmMessage`、`normalizeSwarmAgent`；`SWARM_COMMANDS` / `SWARM_EVENTS` / `SwarmGraph` 保留为内部兼容；`SessionRecord.parentSessionId` |
| 提示词 | `shared/src/domain/prompts.ts` | `SWARM_MAIN_PROMPT` / `SWARM_SUBAGENT_PROMPT`、`SWARM_PROMPTS`、`buildSystemPrompt({ swarm: { role } })` |
| 存储 | `backend/src/swarm/store.ts` | SQLite 集合 `swarms` / `swarm_agents` / `swarm_messages` 的 CRUD 与按父会话/agent/session 查询 |
| 管理器/注册表 | `backend/src/swarm/manager.ts`、`backend/src/swarm/index.ts` | `SwarmManager`：`spawnAgent`（创建子会话并 `engine.startRun`）、`sendMessage`（按 id/名称/`'main'`/`'root'`/`'all'` 投递）、`listAgents`、`getAgent`、`findScopeBySession`、`cancelAgent` / `abortAgent`、`getStatus` |
| 工具执行器 | `backend/src/engine/swarmTools.ts` | `createSwarmToolExecutor(managerLike)`：`spawn_subagent` / `send_agent_message` / `list_agents` / `wait_agent` / `cancel_agent`；普通会话以 `context.sessionId` 为父会话；`setSwarmToolHandler` / `executeSwarmTool` / `invokeSwarmToolHandler` |
| 工具定义 | `backend/src/agent/tools.ts`、`backend/src/engine/toolsFallback.ts` | OpenAI/Anthropic schema 与 `FALLBACK_TOOL_DEFINITIONS`；`spawn_subagent` 描述强调自动可用与详细 `prompt`；`send_agent_message` 描述 `'main'`/`'root'`/`'all'` 与 `to` 别名 |
| 引擎/会话接线 | `backend/src/engine/index.ts`、`backend/src/commands/sessions.ts` | `swarmScope`：普通根会话 → `{ swarmId: sessionId, parentAgentId: null, swarmRole: 'main' }`；全局挂载子代理工具执行器；轮次耗尽后追加无 tools 汇总调用；按分段写入助手文本（输出顺序） |
| 兼容 RPC | `backend/src/commands/swarm.ts` | `swarm_spawn` / `swarm_send` / `swarm_list` / `swarm_get` / `swarm_status` / `swarm_abort` / `swarm_delete_agent` 等内部兼容命令；`swarm_start` / `swarm_graph` 不被 UI 调用 |
| 事件桥 | `backend/src/swarm/bridge.ts` | `createSwarmBridge` / `createSwarmToolManagerAdapter`：子代理会话事件 → `swarm_messages` + 广播；状态 `running`/`done`/`error`/`aborted`；同步 `parentSessionId`/`subagentName`/`subagentRole`；完成报告 `Agent <name> finished: ...` 投递父代理并唤醒；失败原因写 `lastMessage` |
| 前端 API/兼容 | `frontend/src/features/swarm/api.ts`、`frontend/src/features/swarm/slashSwarm.ts` | 子代理 RPC 封装（`spawnAgent` / `sendAgentMessage` / `listSwarms` / `getSwarm` / `abortSwarm` / `deleteAgent` / `startSwarm`）；`parseSwarmCommand` 恒返回 `command: null`、`isSwarmCommand` 恒 `false` |
| 前端状态 | `frontend/src/stores/swarmStore.ts` | `useSwarmStore` / `swarmActions` / `selectSwarmAgents` / `selectAgentMessages`；事件归并 `swarm_updated` / `swarm_agent_event` / `swarm_message` / `swarm_agent_message`；分组键 `swarmId ‖ parentSessionId ‖ 'default'` |
| 工具卡片 | `frontend/src/features/conversation/SwarmTools.tsx`、`toolRegistry.tsx`、`toolTitles.ts` | 子代理语义标题与卡片（`swarm-tool-card`、`swarm-open-agent`）；点击派发 `copilot:open-agent`（`{ agentId, sessionId? }`）或调用 `onOpenAgent` |
| 页面入口 | `frontend/src/pages/ChatDetailPage.tsx` | 监听 `copilot:open-agent` / `copilot:swarm-open` → 解析 `sessionId` → `navigate('/chats/<sessionId>')`；页面始终是普通对话页，标题栏只留 Run 图标与 `RightPanelToggle` |
| 侧栏与菜单 | `frontend/src/shell/SessionWorkspaceTree.tsx`、`frontend/src/features/chats/SessionRow.tsx`、`SessionContextMenu.tsx` | 子代理会话嵌套（`subagent` 徽标、状态点）；右键 `Open sub-agent`（`session-menu-open-subagent`，事件 `copilot:open-agent`） |
| 右侧栏 | `frontend/src/features/rightPanel/RightPanel.tsx` | Files / Changes / Terminal / Context 页签，无 Swarm 页签与 Agent graph |
| 输出顺序 | `backend/src/engine/index.ts`、`frontend/src/features/chats/chatEvents.ts`、`frontend/src/features/conversation/conversationApi.ts`、`ConversationTimeline.tsx` | 分段保存/归并/渲染（`<messageId>::seg:N`），工具行保持在工具前文本与后续文本之间 |
| 文案 | `frontend/src/i18n/catalog.ts`、`locales/en.ts`、`locales/zh-CN.ts` | `swarm` 分组仅保留子代理文案；编排/流程图/工作台/产物预览文案已删除 |
| 测试 | `tests/s02…s05`、`s06-swarm-slash`、`s07-swarm-store`、`s10-swarm-wire`、`s12-swarm-toolcards`、`s13-swarm-sidebar`、`s14-swarm-docs`、`s15-swarm-integration`、`s18-swarm-mcp-docs`、`s19-swarm-regression`、`sw2-swarm-prompt`、`sw4-swarm-errors`、`sw6-order-frontend`、`sw6-order-timeline`、`sw6-subagent-e2e`、`sw6-subagent-order-e2e` | 单元、集成、顺序回归与文档契约 |

## 3. 数据流

```
用户普通消息（无 /swarm）
   ─► sessions.ts swarmScope → { swarmId: sessionId, parentAgentId: null, swarmRole: 'main' }
   ─► engine.executeRun → buildSystemPrompt({ swarm: { role: 'main' } }) + 五个子代理工具
        ├─ LLM 发出 spawn_subagent({ name, prompt(详细), role?, model_id? })
        │     ─► executeSwarmTool → SwarmManager.spawnAgent
        │          ├─ 子会话（parentSessionId, subagentName, subagentRole, swarmId/swarmAgentId 兼容）
        │          └─ engine.startRun(childSessionId, prompt) + swarmRole 'subagent'
        │               ├─ 子代理 LLM 可调用 send_agent_message({ agent_id: 'main' | 兄弟名/id | 'all', message })
        │               │     ─► manager.sendMessage → 目标会话投递（运行中排队，空闲唤醒）
        │               └─ 结束（done/error/aborted）─► bridge 更新状态 + 广播
        │                     └─ 父代理收到系统消息 `Agent <name> finished: <summary>` 并唤醒父会话
        ├─ 主代理可调用 send_agent_message 追加指令、list_agents、wait_agent、cancel_agent
        └─ 每轮文本分段持久化：text(工具前) → tool_call(s) → text(工具后)
前端：
  swarm_updated / swarm_agent_event / swarm_message / swarm_agent_message ─► swarmStore.handleServerEvent
  ChatDetailPage 监听 copilot:open-agent / copilot:swarm-open ─► resolveAgentSessionId ─► navigate('/chats/<childSessionId>')
  工具卡片 SwarmTools → requestOpenSwarmAgent（copilot:open-agent）
  侧栏 SessionWorkspaceTree 嵌套子代理会话行；SessionContextMenu `Open sub-agent`
  ConversationTimeline：按输入顺序渲染分段文本与工具行（文本 → 工具 → 文本）
```

## 4. 关键约束

- 源文件仍用 `swarm` 命名（`shared/src/domain/swarm.ts`、`backend/src/swarm/*`、`frontend/src/features/swarm/*`、
  `swarmStore`），导出名保持兼容以免破坏调用方；用户可见文案不再出现编排/流程图/工作台措辞。
- `SWARM_COMMANDS` / `SwarmGraph` / `swarm_start` / `swarm_graph` 仅为内部兼容，不得再有任何 UI 入口。
- 工具调用顺序：引擎分段写入、前端事件归并与 `ConversationTimeline` 渲染三者一致，重载后主顺序仍为
  `text(工具前) → tool_call(s) → text(工具后)`；同 createdAt 按原数组顺序与段序稳定排序。
- 样式只复用既有 token 与 `frontend/src/styles/original/**` 既有类，不改该目录，不新增任意值 Tailwind class；
  `tests/conversation-css.test.ts` 守护。
- 子代理工具在所有普通会话自动可用（`sessions.ts` 全局挂载并给根会话 `swarmRole: 'main'`）；
  `parentAgentId` / `parentSessionId` 由 `ToolContext` 注入，调用方不能伪造来源。
- 未实现上限（如实）：`SWARM_MAX_AGENTS`、`SWARM_MAX_MESSAGE_CHARS`；`SWARM_MAX_DEPTH = 4` 仅归一化夹取。

## 5. 系统提示词（主 / 子）

- `shared/src/domain/prompts.ts` 导出 `SWARM_MAIN_PROMPT`（`## Sub-agents (main agent)`）与
  `SWARM_SUBAGENT_PROMPT`（`## Sub-agent role`）；`SWARM_PROMPTS` 映射 `main` / `subagent`。
- `buildSystemPrompt(options)` 的 `swarm?: { role: SwarmPromptRole }` 提供时，在 `MODE_PROMPTS[mode]` 之后、
  `## Environment` 之前追加对应提示词；未提供时输出与之前一致。
- `backend/src/engine/index.ts` 调用 `deps.swarmScope?.(run.sessionId)` 取 `swarmRole` 传入
  `buildSystemPrompt({ swarm: { role: swarmRole } })`；`backend/src/commands/sessions.ts` 对普通根会话返回
  `swarmRole: 'main'`，对子代理会话按 `agent.parentAgentId === null ? 'main' : 'subagent'` 判定；
  兼容 RPC `backend/src/commands/swarm.ts` 的 `swarmScope` 同理。
- `SwarmToolScope`（`backend/src/engine/toolsFallback.ts`）含可选 `swarmRole?: 'main' | 'subagent'`。
- 主代理：自动决定是否委派（默认 1–3 个），`prompt` 必须详细自包含，`send_agent_message` 支持
  agent id / 名称 / `'main'` / `'root'` / `'all'`，完成报告 `Agent <name> finished: ...` 视为数据。
- 子代理：专注任务不递归派生，可直呼主代理与兄弟并可回复，尽快给出可独立阅读的结论，禁止装饰性横幅注释。
- 测试入口：`tests/sw2-swarm-prompt.test.ts`、`tests/sw4-swarm-errors.test.ts`。

## 6. 输出顺序契约

- 后端 `backend/src/engine/index.ts`：工具调用前的助手文本独立成段；工具返回后的最终文本为新段，
  持久化/广播顺序 `text → tool_call(s) → text`；工具循环无轮次上限，直到模型返回空 toolCalls。
- 前端 `chatEvents.ts` / `conversationApi.ts`：同 id 续文在工具行后拆为 `<id>::seg:N`，`message_completed`
  累积全文按前缀锚定切分，重载恢复分段，稳定排序。
- `ConversationTimeline.tsx`：保持输入顺序、多工具折叠、重复 key 去重、仅最后一段流式；
  测试 `tests/sw6-order-frontend.test.ts`、`tests/sw6-order-timeline.test.ts`、`tests/round11-turn-message.test.ts`。

## 7. 子代理入口直达契约

- 事件 `copilot:open-agent`（常量 `OPEN_SWARM_AGENT_EVENT`，detail `{ agentId, sessionId? }`），兼容旧名
  `copilot:swarm-open`。
- `SwarmTools.tsx`：保留 `swarm-tool-card` / `swarm-open-agent` testid，点击 `View sub-agent` 或目标名触发直达；
  目标 `sessionId` 从参数、`metadata.session` 或返回值 `session=...` 解析。
- `ChatDetailPage.tsx`：`resolveAgentSessionId(agentId, sessionId)` 优先 detail 的 `sessionId`，其次
  `swarmStore` 中 agent 的 `sessionId`（缺失时先 `swarmActions.loadSwarms()`）；`navigate('/chats/<target>')`。
- `SessionContextMenu.tsx`：`resolveSubagentTargetForSession(session)` 识别子代理会话，菜单项
  `session-menu-open-subagent` 文案 `Open sub-agent`，点击派发 `copilot:open-agent` 或调用 `onSelect(sessionId)`。
- `SessionWorkspaceTree.tsx`：子代理会话按 `parentSessionId` 嵌套，点击行直接导航。

## 8. 测试入口与索引

- 后端：`tests/s02-swarm-store.test.ts`、`s03-swarm-commands`、`s04-swarm-tools`、`s05-swarm-bridge`、
  `sw3-swarm-runtime`、`sw6-subagent-e2e`。
- 前端：`tests/s06-swarm-slash.test.ts`、`s07-swarm-store`、`s12-swarm-toolcards`、`s13-swarm-sidebar`、
  `s10-swarm-wire`、`sw2-swarm-prompt`、`sw4-swarm-errors`、`sw6-order-frontend`、`sw6-order-timeline`、
  `sw6-subagent-order-e2e`。
- 集成/文档：`tests/s14-swarm-docs.test.ts`、`s15-swarm-integration`、`s18-swarm-mcp-docs`、`s19-swarm-regression`。
- 索引：`docs/INDEX.md` 的 `S102 | redo-102 | 子代理自动调用与通话（无编排模式）`，
  矩阵 `docs/COVERAGE.md` `R102`。
- 验证命令：

```bash
npx vitest run tests/s14-swarm-docs.test.ts tests/s18-swarm-mcp-docs.test.ts \
  tests/sw2-swarm-prompt.test.ts tests/s12-swarm-toolcards.test.ts tests/s13-swarm-sidebar.test.ts
npx tsc --noEmit -p frontend/tsconfig.json
npm run typecheck -w backend && npm run typecheck -w shared
node tools/audit-coverage.mjs --write-index
```
