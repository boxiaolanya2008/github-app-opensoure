# 104 — 子代理入口与输出顺序设计（SW5 / SW6）

任务：原 SW5 T1（`feat/sw5-design`，`docs/research/104-swarm-redesign.md`、`docs/subsystems/104-swarm-redesign.md`）与
SW6 W16 改写。范围：只描述 SW6 之后仍有效的设计约定；不描述已删除的 `SwarmWorkbench`、`SwarmGraph`、
`SwarmDrawer`、`SwarmPanel`、`SwarmAgentChat`、`SwarmAgentStrip`、`SwarmArtifactPreview`、`swarmLayout` 组件，
不再有编排模式、流程图或右侧 Swarm 页签。子系统登记见 `docs/subsystems/104-swarm-redesign.md`（slug `swarm-redesign`），
功能契约见 `docs/research/102-swarm-orchestration.md`。

## 0. 本轮用户要求逐条对照

| 用户要求 | SW6 落地 | 位置 |
|---|---|---|
| 删除所有编排（swarm 模式和流程图） | 删除 `/swarm`、`/swarm-stop`、`onSwarmCommand`、工作台/流程图/抽屉/面板/产物预览组件、右侧 Swarm 页签、会话菜单 `View in swarm`、编排/流程图 i18n | `frontend/src/features/swarm/` 仅余 `api.ts`、`slashSwarm.ts`、`README.md`；`RightPanel` 仅 Files/Changes/Terminal/Context |
| 保留子代理调用与通话 | 普通会话自动挂载五个子代理工具与主/子提示词；`send_agent_message` 支持 `'main'`/`'root'`/兄弟/`'all'` 双向直发；完成后 `Agent <name> finished: ...` 回到父会话 | `backend/src/engine/swarmTools.ts`、`backend/src/swarm/{manager,bridge}.ts`、`shared/src/domain/prompts.ts` |
| 不通过命令手动开启，按用户消息自动调用，数量与现状一致，主代理传详细指令 | 根会话 `swarmRole: 'main'` 自动注入；提示词口径保持默认 1–3 个、只对独立部分派生、小任务自己做；`spawn_subagent` 要求详细自包含 `prompt`（目标/约束/期望输出/文件路径/注意点） | `backend/src/commands/sessions.ts`、`shared/src/domain/prompts.ts`、`backend/src/agent/tools.ts` |
| 子代理入口点击直达对应子代理（简洁） | 工具卡片、侧栏嵌套会话行、右键 `Open sub-agent` 统一走 `copilot:open-agent`，`ChatDetailPage` 解析 `sessionId` 后 `navigate('/chats/<childSessionId>')` | `SwarmTools.tsx`、`SessionWorkspaceTree.tsx`、`SessionContextMenu.tsx`、`ChatDetailPage.tsx` |
| 界面沿用现有主题 | 只复用既有 CSS tokens 与 `frontend/src/styles/original/**` 已有类，不新增任意值 class，不引入卡片堆叠 | `tests/conversation-css.test.ts` 守护 |
| 工具调用排在文本回复之前 | 引擎按轮分段写入（文本 → 工具 → 文本）；前端事件归并拆段 `<id>::seg:N`；`ConversationTimeline` 保持输入顺序 | `backend/src/engine/index.ts`、`chatEvents.ts`、`conversationApi.ts`、`ConversationTimeline.tsx` |

## 1. 视觉基调（沿用现有主题）

- 底色 `var(--background-color-default)`，区域之间用 `1px solid var(--border-color-muted)` 细线分隔，不用阴影、
  不用大圆角外框；子代理入口与工具卡片不额外套卡片。
- 强调色只做淡底（`color-mix(in srgb, var(--true-color-blue) 8%–12%, transparent)` 或已有 `bg-control-transparent-selected`）。
- 状态只用色点 + 文字（`running` 蓝 / `done` 绿 / `error` 红 / `idle`·`aborted` 中性灰），不用整行底色。
- 字体与间距沿用 token 类：`text-body-ui` / `text-body-small` / `text-body-medium`、`border-muted`、`bg-default`、
  `bg-muted`、`rounded-small`、`rounded-medium`。
- 头部只保留 `Run` 图标按钮（`DEFAULT_SMALL_BUTTON_CLASS`）与 `RightPanelToggle`（面板图标），无文字型 Swarm 入口。
- 动效仅 hover/selected 的 `transition-colors`。

## 2. 子代理入口设计（唯一入口模型）

```text
主时间线工具行（SwarmTools.tsx，保留 ToolCardShell 形态）
  spawn_subagent 卡片：名字 / role / session / prompt 摘要 → 「View sub-agent」(data-testid="swarm-open-agent")
  send_agent_message 卡片：from → to + 内容，目标名可点
  list_agents 列表：每行可点
      └─ requestOpenSwarmAgent(onOpenAgent, agentId, sessionId)
           └─ window event `copilot:open-agent` detail { agentId, sessionId? }

侧栏 SessionWorkspaceTree / SessionRow
  子代理会话按 parentSessionId 嵌套（subagent 徽标 + 状态点），点击行 → /chats/<sessionId>

会话右键 SessionContextMenu
  子代理会话显示「Open sub-agent」(data-testid="session-menu-open-subagent")
      └─ dispatch `copilot:open-agent` 或 onSelect(sessionId)

ChatDetailPage
  listen `copilot:open-agent` / `copilot:swarm-open`
    ├─ resolveAgentSessionId(agentId, sessionId)：优先 detail.sessionId，其次 swarmStore.agents[agentId].sessionId
    │    （缺失时先 swarmActions.loadSwarms()）
    └─ navigate(`/chats/${target}`)  ← 目标就是该子代理的普通聊天页，可看对话/输入
```

硬性约束：

1. 不存在编排工作台、流程图、抽屉、右侧 Swarm 页签、产物预览或顶部 Chat/Flow graph 切换。
2. 子代理入口只做一件事：跳转到该子代理的普通会话页；不弹面板、不切换工作台模式。
3. 工具卡片保留既有 `data-testid`（`swarm-tool-card`、`swarm-open-agent`、`swarm-tool-agent-name`）与
   `ToolCardShell` 现有样式；可见文案为子代理语义（`Spawn sub-agent`、`Send message to sub-agent`、
   `List sub-agents`、`Wait for sub-agent`、`Cancel sub-agent`、`View sub-agent`、`Open sub-agent`）。
4. 图标沿用现有菜单 16px 图标风格，不新增图片资源。

## 3. 输出顺序设计（工具调用在文本回复之前）

```text
一轮对话（示例）：
  assistant 文本段1（工具调用前的说明）            ← messageId 或 <messageId>::seg:1
  tool_call(s)（ToolCallRow / 多工具 ToolCallGroup）← 紧跟其后的工具行
  assistant 文本段2（最终回复）                    ← 新 messageId 或 <messageId>::seg:2
```

- 后端 `backend/src/engine/index.ts`：每轮工具调用前的助手文本写入独立文本段并立即持久化/广播；
  工具结果返回后新的助手文本为另一段，不把工具前文本合并进最终消息；`list_session_messages` 重载顺序与实时
  事件一致；工具轮次无上限，直到模型不再返回 toolCalls。
- 前端 `frontend/src/features/chats/chatEvents.ts`、`frontend/src/features/conversation/conversationApi.ts`：
  - 收到新的 `messageId` 的 assistant 续文按到达顺序追加新消息；
  - 仍收到同一 `messageId` 的续文且已有工具行时，拆为稳定段 `<messageId>::seg:N`（首段保留原 id）；
  - `message_completed` 携带整轮累积全文时，按已存在段内容前缀锚定切分，只更新最后一段并在工具行后追加尾段；
  - `normalizeStoredMessages` / `normalizeConversationMessages` 对重复 assistant text id 依次改名 `::seg:2..N`；
  - `sortMessages` / `compareStoredOrder` 在 `createdAt` 相同时按原始数组顺序、同 baseId 按段序稳定排序。
- 渲染 `frontend/src/features/conversation/ConversationTimeline.tsx`：`mergeToolResultRows` /
  `groupTimelineMessages` 保持输入顺序，不排序、不移动工具行；多工具折叠为 `ToolCallGroup`（保留
  `tool-call-list` / `tool-call-row`）；重复 key 去重（`key#n`）；仅最后一段助手文本带流式光标，
  较早段落即使残留 `status: 'streaming'` 也按完成态渲染。
- `MessageBubble.tsx` 样式不因顺序修复改动。

## 4. 验收清单

- [ ] 代码中不存在 `SwarmWorkbench`、`SwarmGraph`、`SwarmDrawer`、`SwarmPanel`、`SwarmAgentChat`、`SwarmAgentStrip`、
      `SwarmArtifactPreview`、`swarmLayout` 文件与引用；`RightPanel` 无 Swarm 页签；`ChatDetailPage` 无工作台挂载。
- [ ] `slashCommands.ts` 无 `/swarm`、`/swarm-stop`；`MessageComposer` 无 `onSwarmCommand`。
- [ ] 普通会话（无 `parentSessionId`）自动具备主代理提示词与五个子代理工具，无需 `swarm_start`；
      `send_agent_message` 支持 `'main'`/`'root'`/名称/id/`'all'`；子代理完成报告 `Agent <name> finished: ...` 进入父会话。
- [ ] 子代理工具卡片、侧栏嵌套行、右键 `Open sub-agent` 点击后 `navigate('/chats/<childSessionId>')`。
- [ ] 输出顺序在引擎事件、持久化重载与 `ConversationTimeline` 渲染中一致：`text → tool → text`。
- [ ] 样式只复用现有 token/类，`frontend/src/styles/original/**` 未改，`tests/conversation-css.test.ts` 通过。

## 5. 相关文档

- 自动子代理与通话：`docs/research/102-swarm-orchestration.md`、`docs/subsystems/102-swarm-orchestration.md`。
- 工具协议与 MCP 形态：`docs/research/103-swarm-tools-mcp.md`、`docs/subsystems/103-swarm-tools-mcp.md`。
- 工具卡片：`frontend/src/features/conversation/README.md`；侧栏/菜单：`docs/subsystems/60-sidebar-workspaces.md` 等既有子系统文档。
- 子系统登记：`docs/subsystems/104-swarm-redesign.md`。
