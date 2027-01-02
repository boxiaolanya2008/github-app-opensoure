# S103 子系统：子代理工具与 MCP 风格调用协议

调研记录：`docs/research/103-swarm-tools-mcp.md`。登记 slug：`swarm-tools-mcp`。
普通会话自动可用；无 `/swarm` 命令、无工作台或流程图 UI。

## 1. 所属文件

| 文件 | 职责 | 状态 |
|---|---|---|
| `shared/src/domain/swarm.ts` | `SWARM_TOOL_NAMES`、`SwarmToolName`、`SWARM_MAX_DEPTH`、`SWARM_COMMANDS` / `SWARM_EVENTS`（内部兼容）、`SwarmAgentRecord` / `SwarmMessage`、`normalizeSwarmAgent` | 已在 master |
| `backend/src/engine/swarmTools.ts` | `createSwarmToolExecutor(managerLike)`、`executeSwarmTool`、`setSwarmToolHandler`、`invokeSwarmToolHandler`、`SWARM_TOOL_EXECUTOR`、`SwarmManagerLike`；`DEFAULT_WAIT_TIMEOUT_MS` / `MAX_WAIT_TIMEOUT_MS` / `WAIT_POLL_INTERVAL_MS` | 已在 master |
| `backend/src/engine/toolsFallback.ts` | `FALLBACK_TOOL_DEFINITIONS` 含五个子代理工具定义；`executeFallbackTool` 把五个工具名路由到 `executeSwarmTool`；`MAX_TOOL_OUTPUT_CHARS`、`SwarmToolScope.swarmRole` | 已在 master |
| `backend/src/agent/tools.ts` | `TOOL_SPECS` / `TOOL_NAMES` / `TOOL_DEFINITIONS` / `ANTHROPIC_TOOL_DEFINITIONS` 含五个工具（OpenAI 与 Anthropic 两种 schema；`spawn_subagent` 强调自动可用与详细 `prompt`；`send_agent_message` 支持 `'main'`/`'root'`/`'all'` 与 `to` 别名） | 已在 master |
| `backend/src/engine/index.ts` | `normalizeToolResult` 统一 `ToolResult` / `{ ok, output }`；工具循环无轮次上限（`for (;;)`，直到模型不再返回 toolCalls 或取消/失败/销毁）；工具轮次前后文本分段持久化 | 已在 master |
| `backend/src/engine/llmClient.ts` | OpenAI `body.tools[].function.{name,description,parameters}`、Anthropic `body.tools[].{name,description,input_schema}` 映射 | 已在 master |
| `backend/src/commands/context.ts` | `readTools` 未带 `tools` 时用 `FALLBACK_TOOL_DEFINITIONS` 估算 `toolDefinitionsTokens` | 不在本轮修改 |
| `frontend/src/features/conversation/SwarmTools.tsx`、`toolTitles.ts` | 子代理语义工具卡片与标题；`swarm-open-agent` 点击派发 `copilot:open-agent` 直达子代理会话 | 已在 master |
| `tests/s18-swarm-mcp-docs.test.ts`、`tests/s04-swarm-tools.test.ts`、`tests/s12-swarm-toolcards.test.ts` | 文档、工具与卡片契约 | 已更新 |

## 2. 契约

- 工具名：`spawn_subagent`、`send_agent_message`、`list_agents`、`wait_agent`、`cancel_agent`（固定五项，内部工具名 snake_case）。
- `spawn_subagent`：`{ name, prompt, role?, description?, model_id? }`，返回 `Spawned agent <name> (<agentId>) session=<sessionId>`，`metadata.agentId` / `metadata.sessionId`；普通会话直接可用，无需 `swarm_start`。
- `send_agent_message`：`{ agent_id, message, to? }`，`agent_id` 接受 agent id、子代理名称、`'main'`/`'root'`、`'all'`；返回 `Sent message to agent <target>`（`'all'` 为 `Sent message to all agents`）；目标运行中排队，空闲唤醒。
- `list_agents`：`{}`，每行 `<name> (<id>) role=<role> status=<status> session=<sessionId> model=<modelId>`，空时 `No agents.`。
- `wait_agent`：`{ agent_id, timeout_ms? }`，终态返回 `status=...`，超时返回 `still running after <ms>ms` 且 `metadata.timedOut = true`；`timeout_ms` 夹在 `0..MAX_WAIT_TIMEOUT_MS`。
- `cancel_agent`：`{ agent_id }`，返回 `Cancelled agent <agentId>`。
- 结果形状 `ToolResult { ok, content?, error?, metadata? }`；失败时 `ok:false` 且 `error` 为可读文本，不向模型抛异常。
- 与 MCP 对应：`tools/list` ↔ `TOOL_DEFINITIONS` / `ANTHROPIC_TOOL_DEFINITIONS` / `FALLBACK_TOOL_DEFINITIONS`；`inputSchema` ↔ `parameters` / `input_schema`；`tools/call` ↔ `executeTool` / `executeSwarmTool`；`CallToolResult` ↔ `ToolResult`（`ok:false` ↔ `isError:true`）。

## 3. 行为与安全边界

- 引擎在普通会话自动挂载执行器（`sessions.ts` 全局 `setSwarmToolHandler`）；执行器对 `managerLike` 鸭子类型依赖（`spawnAgent`、`sendMessage`、`listAgents`、`cancelAgent` / `abortAgent`、`getAgent`、`findScopeBySession`），未注入 manager 时返回 `Sub-agent tools are unavailable: no swarm manager is attached to this session.`。
- 参数校验失败返回 `ok:false`：`spawn_subagent requires a "name" argument.`、`spawn_subagent requires a "prompt" argument.`、`send_agent_message requires an "agent_id" argument (agent id, name, session or "all").`、`send_agent_message requires a "message" argument.`、`wait_agent requires an "agent_id" argument.`、`cancel_agent requires an "agent_id" argument.`。
- 调用上下文（`fromAgentId`、父会话）来自 `ToolContext.swarm` / `ToolContext.sessionId`，工具参数不接受调用方自填的来源 id；普通根会话由 `swarmScope` 判定为 `swarmRole: 'main'`。
- 上限常量：`SWARM_MAX_DEPTH = 4`、`DEFAULT_WAIT_TIMEOUT_MS = 60_000`、`MAX_WAIT_TIMEOUT_MS = 600_000`、`WAIT_POLL_INTERVAL_MS = 200`、`MAX_TOOL_OUTPUT_CHARS = 20_000`。工具调用轮次无上限（原 `MAX_TOOL_ROUNDS` 已移除），每轮请求都携带 `tools`。
- 未实现的上限（需后续补）：子代理数量上限（建议 `SWARM_MAX_AGENTS`）、消息大小上限（建议 `SWARM_MAX_MESSAGE_CHARS`）、按会话权限模式拦截子代理工具调用。
- UI：只有工具卡片与子代理会话入口（点击跳转 `/chats/<childSessionId>`），没有 `/swarm` 入口、工作台、流程图或右侧 Swarm 页签。

## 4. 验证

```bash
npx vitest run tests/s18-swarm-mcp-docs.test.ts tests/s04-swarm-tools.test.ts tests/s12-swarm-toolcards.test.ts
npx tsc --noEmit -p frontend/tsconfig.json
```

## 5. 未覆盖

- 未将子代理工具包成真正的 MCP Server（无 `tools/list` / `tools/call` 的 JSON-RPC 传输），只保证 schema 与结果形状对应。
- 工具定义、执行器与 `SWARM_MAX_DEPTH` 以 master 代码为准。
