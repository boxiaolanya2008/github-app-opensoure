# 103 — 子代理工具与 MCP 风格调用协议（调研）

任务：S18（原 worker `sw-mcp`）与 SW6 W16 文档改写。范围：`docs/research/103-swarm-tools-mcp.md`、
`docs/subsystems/103-swarm-tools-mcp.md`。`backend/src/commands/context.ts` 不在修改范围（原因见 §6）。

> 本文件描述五个子代理工具的协议（SW6 之后）：普通会话自动可用，无需 `/swarm` 或编排模式；
> 没有流程图、工作台或 UI 编排入口。第 4 节逐条说明已落地与未落地的边界，不把尚未实现的限制写成已完成。

## 1. 参照对象

| 特征 | 多代理委派 / 编排中的常见做法 | 本实现的对应 |
|---|---|---|
| 多代理并行 | 主任务拆成若干独立子任务，子代理各自在独立上下文执行 | 普通会话的主代理（`swarmRole: 'main'`）通过 `spawn_subagent` 派生子代理，每个子代理拥有独立 `sessionId` 与消息历史，子会话记录带 `parentSessionId` |
| 主代理作为编排者 | 主代理不亲自做全部工作，而是规划、委派、汇总 | 主代理根据用户消息自动决定是否/派多少子代理（提示词口径：默认 1–3 个、小任务自己做）；子代理任务来自 `prompt` 与 `send_agent_message` |
| 工具用于代理间通信 | 通过工具调用（而非共享内存）把指令投递给指定代理并取回状态 | `spawn_subagent` / `send_agent_message` / `list_agents` / `wait_agent` / `cancel_agent`；`send_agent_message` 支持 agent id、名称、`'main'`/`'root'`、`'all'` |
| 用户可查看每个子代理会话 | 每个子代理有自己的对话记录，可单独打开 | 子代理运行在独立会话，前端工具卡片、侧栏嵌套会话行、右键 `Open sub-agent` 点击直达 `/chats/<childSessionId>` |
| 代理间直接通话 | 子代理可向主代理或兄弟请求信息/汇报 | `send_agent_message` 主↔子、子↔兄弟、`'all'` 广播；运行中排队，空闲唤醒 |
| 触发方式 | 斜杠命令或模式开关 | 无手动命令：普通消息自动触发子代理；`/swarm` 与 `swarm_start` 不再有用户入口 |

## 2. 工具清单与协议（工具名 / JSON 参数 / 返回文本）

五个工具名构成固定的 `SWARM_TOOL_NAMES`（`shared/src/domain/swarm.ts`、`backend/src/engine/swarmTools.ts`）：

```text
spawn_subagent      send_agent_message      list_agents      wait_agent      cancel_agent
```

参数使用 OpenAI / Anthropic 通用的 JSON Schema（`type: 'object'`、`properties`、`required`），snake_case 键名与
其余内置工具（`read_file`、`write_file`、`git_diff`）保持一致。工具在主代理与子代理的每轮 LLM 请求中都可用
（自动注入，不需要用户先开启任何模式）。

### 2.1 `spawn_subagent`

| 项 | 内容 |
|---|---|
| 用途 | 为独立任务启动一个在独立会话中运行的新子代理，立即返回其 id 与会话 id，不阻塞调用方 |
| 参数 | `name`（必填，短名）、`prompt`（必填，详细且自包含的任务说明：目标、约束与范围、期望输出、相关文件/路径、注意点）、`role`（可选，如 `researcher` / `implementer`）、`description`（可选，一行说明）、`model_id`（可选，覆盖子代理模型） |
| 成功返回 | `Spawned agent <name> (<agentId>) session=<sessionId>`，`metadata: { agentId, sessionId }` |
| 失败返回 | `ok: false`，`error` 如 `spawn_subagent requires a "name" argument.` / `spawn_subagent requires a "prompt" argument.` |

```json
{ "name": "researcher", "role": "researcher", "prompt": "查清 auth 模块的调用方：目标=列出所有调用点，约束=只读不改文件，期望输出=文件:行号清单，注意=忽略测试夹具", "model_id": "p1::gpt-4o" }
```

### 2.2 `send_agent_message`

| 项 | 内容 |
|---|---|
| 用途 | 代理之间直接通话：主代理给子代理追加指令或追问；子代理向主代理（`'main'` / `'root'`）或兄弟子代理提问、汇报、协调；目标正在运行时进入队列，空闲时启动新一轮 |
| 参数 | `agent_id`（必填；可为 agent id、子代理名称、`'main'`、`'root'`、`'all'`）、`message`（必填）、`to`（可选别名，等价于 `agent_id`） |
| 成功返回 | `Sent message to agent <target>`；`'all'` 时为 `Sent message to all agents`；`metadata: { agentId }` |
| 失败返回 | `send_agent_message requires an "agent_id" argument (agent id, name, session or "all").` / `send_agent_message requires a "message" argument.` |

```json
{ "agent_id": "main", "message": "发现 login.ts 同时被 OAuth 与桌面端调用，是否只改 OAuth 分支？" }
```

`fromAgentId` 与父会话上下文取自当前工具调用上下文（`ToolContext.swarm` / `ToolContext.sessionId`），调用方无需也无法伪造来源。

### 2.3 `list_agents`

| 项 | 内容 |
|---|---|
| 用途 | 查看当前会话下主代理与全部子代理：名字、id、role、status、session、model |
| 参数 | 无（`{}`） |
| 返回文本 | 每行一个代理：`<name> (<id>) role=<role> status=<status> session=<sessionId> model=<modelId>`；空时 `No agents.` |
| metadata | `{ count }` |

### 2.4 `wait_agent`

| 项 | 内容 |
|---|---|
| 用途 | 等待某个子代理进入终态（`done` / `error` / `aborted`），用于收集结果后再继续 |
| 参数 | `agent_id`（必填）、`timeout_ms`（可选，默认 `DEFAULT_WAIT_TIMEOUT_MS` = 60000，上限 `MAX_WAIT_TIMEOUT_MS` = 600000） |
| 成功返回 | `Agent <name> (<id>) status=<status> session=<sessionId>`，`metadata: { agentId, status }` |
| 超时返回 | `ok: true`，文本 `Agent <name> (<id>) still running after <timeout>ms (status=<status>)`，`metadata: { agentId, status, timedOut: true }` |
| 失败返回 | 未知代理 `Unknown agent: <id>`；上下文中止 `wait_agent was aborted.` |

轮询间隔 `WAIT_POLL_INTERVAL_MS` = 200ms，受 `context.signal` 中断。

### 2.5 `cancel_agent`

| 项 | 内容 |
|---|---|
| 用途 | 中止不再需要的子代理运行（主代理决定放弃或结果作废时使用） |
| 参数 | `agent_id`（必填） |
| 成功返回 | `Cancelled agent <agentId>`，`metadata: { agentId }` |
| 失败返回 | `cancel_agent requires an "agent_id" argument.` / 管理端不支持时 `Sub-agent manager does not support cancelling agents.` |

## 3. 与 MCP `tools/list` / `tools/call` 形态的对应

本实现不引入 MCP 传输层（stdio / HTTP），工具以进程内函数暴露，但形状与 MCP 一一对应，后续若包成 MCP Server 无需改语义。

| MCP 概念 | MCP 原形 | 本实现落点 |
|---|---|---|
| `tools/list` | `{ tools: [{ name, description, inputSchema }] }` | `TOOL_DEFINITIONS`（`backend/src/agent/tools.ts`，OpenAI `{ type:'function', function:{ name, description, parameters } }[]`）、`ANTHROPIC_TOOL_DEFINITIONS` / `toAnthropicTools()`（`{ name, description, input_schema }[]`）、`FALLBACK_TOOL_DEFINITIONS`（`backend/src/engine/toolsFallback.ts`，`LlmToolDefinition`） |
| `inputSchema` | JSON Schema 对象 | `parameters`（`type:'object'`、`properties`、`required`、`additionalProperties:false`）；Anthropic 侧字段名 `input_schema` |
| `tools/call` | `{ name, arguments }` | `executeTool(name, args, context)`（`backend/src/agent/tools.ts`）与 `executeSwarmTool(name, args, context)` / `createSwarmToolExecutor(manager).execute`（`backend/src/engine/swarmTools.ts`）；引擎兜底 `executeFallbackTool` 也分发这五个名字 |
| `CallToolResult` | `{ content: [{ type:'text', text }], isError? }` | `ToolResult { ok, content?, error?, metadata? }`；`ok:false` 对应 `isError:true`，`error` 文本对应失败 text block，`metadata` 对应 `structuredContent` |
| 服务端推送进度 | notifications / progress token | 经 `SWARM_EVENTS`（`swarm_updated`、`swarm_agent_event`、`swarm_message`）与 `swarm_agent_message` 广播给前端 |
| 工具发现范围 | 每个 server 的工具表 | 主代理与子代理的每轮请求都带上 `tools`（普通会话自动挂载，无需 `/swarm`）；引擎不限制工具调用轮数 |

OpenAI 兼容线的线上形状（`backend/src/engine/llmClient.ts`）：

```json
{ "type": "function", "function": { "name": "spawn_subagent", "description": "...", "parameters": { "type": "object", "properties": {}, "required": [] } } }
```

Anthropic 线：

```json
{ "name": "spawn_subagent", "description": "...", "input_schema": { "type": "object", "properties": {}, "required": [] } }
```

工具结果归一化：`normalizeToolResult`（`backend/src/engine/index.ts`）把 `{ ok, content, error, metadata }` 与
`{ ok, output }` 两种返回统一成 `ToolResult`，`ok:false` 时把 `error` 文本回传给模型。

## 4. 权限与安全边界

| 边界 | 常量 / 机制 | 状态 |
|---|---|---|
| 递归深度上限 | `SWARM_MAX_DEPTH = 4`（`shared/src/domain/swarm.ts`）；`normalizeSwarmAgent` 把 `depth` 夹在 `0..SWARM_MAX_DEPTH` | 常量与归一化已定义；`SwarmManager.spawnAgent` 尚未在超限时拒绝 |
| 单次等待上限 | `MAX_WAIT_TIMEOUT_MS = 600_000`、`DEFAULT_WAIT_TIMEOUT_MS = 60_000`、`WAIT_POLL_INTERVAL_MS = 200`（`backend/src/engine/swarmTools.ts`） | 已生效，`timeout_ms` 被 `Math.min(Math.max(x, 0), MAX_WAIT_TIMEOUT_MS)` 夹取 |
| 工具输出上限 | `MAX_TOOL_OUTPUT_CHARS = 20_000`（`toolsFallback.ts` / `tools.ts`） | 已生效 |
| 单轮工具调用轮数 | 无上限（`backend/src/engine/index.ts` 的无限循环，原 `MAX_TOOL_ROUNDS` 已移除） | 已生效；每轮请求都带 `tools`，直到模型返回空 toolCalls 或取消/失败 |
| 工具调用输出顺序 | `backend/src/engine/index.ts` 分段持久化 + `chatEvents.ts` / `conversationApi.ts` 分段归并 + `ConversationTimeline.tsx` 保持顺序 | 已生效：工具前文本 → 工具调用 → 最终文本 |
| 子代理数量上限 | 建议常量 `SWARM_MAX_AGENTS`（含主代理，默认 16） | **未实现**：`spawnAgent` 未计数拒绝，`SwarmStartParams.maxAgents` 仅声明 |
| 消息大小上限 | 建议常量 `SWARM_MAX_MESSAGE_CHARS`（如 20000） | **未实现**：`sendMessage` 只做非空校验；仅 `lastMessage` 落库时被 `slice(0, 500)` 截断 |
| 会话权限控制 | 所有工具与内置工具走同一 `executeTool` / `ToolContext` 路径；是否允许调用应由会话权限模式决定 | **未实现**：当前引擎不按会话权限拦截工具调用，子代理工具也没有单独门控 |
| 工作区隔离 | 文件类工具受 `resolveInsideWorkspace` 约束 | 已生效；子代理工具不直接读写文件，子代理会话继承父会话的 `workspaceId` / `cwd` |

设计原则：子代理不能越权授予自己权限，继承派生时父会话的工作区与模型配置；`send_agent_message` /
`cancel_agent` / `list_agents` / `wait_agent` 的调用上下文来自 `ToolContext`（普通会话以 `context.sessionId` 为父会话），
调用方不能伪造来源；工具参数一律做类型与存在性校验，错误以 `ok:false` 文本返回而不抛给模型。

## 5. 能力对不上的地方（如实记录）

- 没有 MCP 资源与提示模板（resources / prompts）的对应物，只有工具。
- 没有跨进程的 MCP Server 注册与鉴权；`extension_mcp_servers` 配置的外部 MCP Server 与子代理工具是两套东西，未打通。
- `wait_agent` 采用 200ms 轮询而非事件订阅，`timeout_ms` 为 0 时立即返回当前状态。
- 子代理的 `model_id` 仅写入 agent 记录并传给 `engine.startRun`，未做模型存在性预校验。
- 前端 `SwarmTools.tsx` 的子代理工具卡片是普通时间线工具行的变体（沿用 `ToolCardShell` 现有样式），
  点击 `View sub-agent` / 目标名直接跳转到对应子代理会话 `/chats/<childSessionId>`；没有工作台、流程图或右侧 Swarm 页签。

## 6. 上下文工具计数（`backend/src/commands/context.ts`）

`readTools(params)` 在请求未显式携带 `tools` 时返回 `FALLBACK_TOOL_DEFINITIONS`，`computeContextUsage` 以
`estimateToolTokens` 逐条估算并计入 `breakdown.tools` → `toolDefinitionsTokens`。五个子代理工具已在
`FALLBACK_TOOL_DEFINITIONS` 中，因此 UI 的工具计数自动包含它们，无需在 `context.ts` 重复声明。

## 7. 落地状态与验证

| 产物 | 位置 | 状态 |
|---|---|---|
| 工具名常量 `SWARM_TOOL_NAMES` | `shared/src/domain/swarm.ts`、`backend/src/engine/swarmTools.ts` | 已在 master |
| 执行器 `createSwarmToolExecutor` / `executeSwarmTool` / `setSwarmToolHandler` | `backend/src/engine/swarmTools.ts` | 已在 master |
| 工具定义 | `backend/src/engine/toolsFallback.ts`、`backend/src/agent/tools.ts` | 已在 master |
| 深度上限 `SWARM_MAX_DEPTH` | `shared/src/domain/swarm.ts` | 已在 master（常量与归一化；超限拒绝未实现） |
| 等待上限 `DEFAULT_WAIT_TIMEOUT_MS` / `MAX_WAIT_TIMEOUT_MS` | `backend/src/engine/swarmTools.ts` | 已在 master |
| 引擎工具轮次（已取消上限，原 `MAX_TOOL_ROUNDS` 移除）、输出上限 `MAX_TOOL_OUTPUT_CHARS` | `backend/src/engine/index.ts`、`backend/src/engine/toolsFallback.ts` | 已在 master |

```bash
npx vitest run tests/s18-swarm-mcp-docs.test.ts tests/s04-swarm-tools.test.ts
npx tsc --noEmit -p frontend/tsconfig.json
```
