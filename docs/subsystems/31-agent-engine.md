# S31 子系统 — 后端会话流式引擎（Agent Engine）

实现文件：`backend/src/engine/index.ts`、`backend/src/engine/llmClient.ts`、`backend/src/engine/toolsFallback.ts`、
`backend/src/agent/tools.ts`（模块说明见 `backend/src/engine/README.md`、`backend/src/agent/README.md`）。
调研记录：`docs/research/31-agent-engine.md`。

## 1. 职责

- 驱动真实 LLM 流式回复（OpenAI 兼容 `/chat/completions` 与 Anthropic `/v1/messages`，均 `stream: true`），
  按原版 `session_event` 信封推送用户消息、回合开始、工具调用、流式增量、最终消息、回合结束、空闲/中止/错误事件。
- 多轮工具调用循环（无轮次上限）：执行工作区工具并把结果作为 tool 消息回传模型，直到模型不再返回 toolCalls（或取消/失败/销毁）。
- 将 user / assistant / tool / error 消息持久化到 SQLite `records`（collection `messages`），供会话域读取。
- 提供模型目录查询、取消、状态查询与随服务关闭释放运行的能力；不注册 RPC 命令，不改 `sessions` 集合。

## 2. 导出契约

```ts
createAgentEngine(deps: {
  db: DatabaseSync;
  broadcast: (payload: unknown) => void;
  onRunStateChange?: (change: AgentRunStateChange) => void;
}): AgentEngine
```

| 成员 | 签名 | 说明 |
|---|---|---|
| `startRun` | `(sessionId, userText, options?) => RunStartResult` | 启动一轮运行；参数非法抛 `AgentEngineError`（`code='bad_request'`）；同会话已有活动运行时以 `reason: 'replaced'` 中止旧运行 |
| `cancelRun` | `(sessionId) => boolean` | 取消活动运行（`AbortController.abort()`），持久化部分文本为 `interrupted`/`cancelled`，广播 `session.abort` + `session.idle`；无活动运行返回 `false` |
| `isRunning` | `(sessionId) => boolean` | 是否存在未结束的运行 |
| `listModels` | `() => AgentModelInfo[]` | 从 `records.model_providers` 读取已启用且配置了 API key 的 provider 模型（`{ id: 'providerId::model', name, provider, description }`） |
| `dispose` | `() => void` | 中止并释放全部运行；之后 `startRun` 抛 `AgentEngineError('conflict')` |

其他导出：`AgentEngineError`、`AgentModelInfo`、`AgentRunPhase`（`'start' | 'completed' | 'failed' | 'aborted'`）、
`AgentRunStateChange`、`AgentEngineDeps`、`StartRunOptions`、`RunStartResult`、`StoredMessage`、`AgentEngine`，
以及历史兼容常量 `DEFAULT_AGENT_MODEL = ''`、`AGENT_MODELS = []`。

- `StartRunOptions`：`{ modelId?: string; attachments?: unknown[]; workspaceId?: string; workspacePath?: string }`。
- `RunStartResult`：`{ runId, sessionId, userMessageId, assistantMessageId, modelId }`。
- `resolveModelForRun(db, modelId?)` 先尝试 `backend/src/llm/index.ts` 的 `resolveProviderForModel`，否则使用引擎内置解析
  （`records.model_providers` + `kv['active_model']`，默认取第一个可用 provider 的第一个模型）；无可用 provider 时异步以
  `session.error`（`errorType: 'model_call'`, `code: 'no_model_provider'`,
  文案 `No model provider configured. Add an API key in Settings → Model providers.`）结束并通知 `failed`。

## 3. 事件协议（`session_event`）

信封：

```json
{
  "type": "session_event",
  "session_id": "<sessionId>",
  "event": {
    "id": "<uuid>",
    "type": "<RUNTIME-SPEC alias>",
    "source_type": "<original dot name>",
    "timestamp": "<ISO-8601>",
    "kind": "message | delta | status",
    "data": { "...": "..." }
  }
}
```

`event.type` 使用 `docs/RUNTIME-SPEC.md` §4 的别名（前端 conversation/chat reducer 直接消费），`event.source_type`
保留原版点分事件名（bundle `useWebSocketTransport` 归约器使用的名字）；`assistant.message_delta` 事件额外带
`ephemeral: true`（原版 ephemeral 集合，不进入历史回放）。

| `event.type` | `source_type` | `kind` | `data` 字段 |
|---|---|---|---|
| `user_message` | `user.message` | `message` | `messageId`、`content`、`transformedContent`、`attachments`、`turnId` |
| `status` | `assistant.turn_start` | `status` | `phase: 'turn_start'`、`turnId`、`modelId`、`modelName` |
| `tool_call` | `tool.execution_start` | `message` | `toolCallId`、`toolName`、`arguments`、`turnId` |
| `tool_result` | `tool.execution_complete` | `message` | `toolCallId`、`toolName`、`turnId`、`success`、`result: { content, error?, exitCode? }`、`exitCode?`、`error?`（失败时） |
| `message_delta` | `assistant.message_delta` | `delta` | `messageId`、`deltaContent`、`turnId`（`event.ephemeral = true`） |
| `message_completed` | `assistant.message` | `message` | `messageId`、`content`、`status: 'complete'`、`modelId`、`turnId` |
| `status` | `assistant.turn_end` | `status` | `phase: 'turn_end'`、`turnId` |
| `status` | `session.abort` | `status` | `phase: 'aborted'`、`reason: 'user' \| 'replaced'`、`turnId` |
| `error` | `session.error` | `status` | `errorType: 'model_call' \| 'engine'`、`code`、`message`、`turnId` |
| `status` | `session.idle` | `status` | `phase: 'idle'`、`turnId`，中止时附 `interrupted: true` |

`session.error` 的 `errorType` 对齐原版：模型调用失败（无 provider、LLM HTTP/流错误）为 `model_call`（原版
`Rg(e)` 以 `errorType === 'model_call' && turnEnded !== true` 识别终止回合的模型错误）；引擎内部错误为 `engine`。

正常一轮事件顺序：`user_message` → `assistant.turn_start` → [`tool_call` → `tool_result`]* → `message_delta`×N →
`message_completed` → `assistant.turn_end` → `session.idle`。

## 4. 持久化（records / collection `messages`）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | `msg_<uuid>` |
| `sessionId` | string | 所属会话 |
| `role` | `'user' \| 'assistant' \| 'tool'` | 消息角色 |
| `content` | string | user 原文；assistant 流式累积文本；tool 为 arguments 的 JSON 字符串 |
| `kind` | `'text' \| 'tool_call' \| 'error'` | 失败时写入 `kind: 'error'`、`status: 'error'` 的 assistant 消息 |
| `status` | string | `streaming` → `complete` / `interrupted` / `cancelled` / `error`；工具 `running` → `complete` / `failed` / `cancelled` |
| `toolName`、`toolCallId`、`arguments`、`result`、`success` | 混合? | 仅工具消息 |
| `modelId` | string? | assistant 消息 |
| `createdAt` | string | 单调递增的 ISO 时间（同一轮内保持次序稳定） |

执行期间每条 delta 都 upsert 当前 assistant 快照；完成时写最终 `content` + `status: 'complete'`；取消/失败时保留已累积内容。
工具结果 `result` 为 `{ content, error?, exitCode? }`。

## 5. 模型与工具

- 模型解析：`records.model_providers`（`{ id, name, kind: 'openai'|'anthropic', baseUrl, apiKey, models[], enabled }`）。
  `modelId` 形如 `providerId::model`，也接受唯一/首个匹配的裸模型名。
- 流式实现（`engine/llmClient.ts`）：OpenAI 兼容 `POST {baseUrl}/chat/completions`（解析 `choices[0].delta.content`、
  分片 `tool_calls`、非 SSE JSON 兜底、`[DONE]`）；Anthropic `POST {baseUrl}/v1/messages`（`text_delta`、`input_json_delta`、
  `tool_use`、`message_delta.stop_reason`）。错误响应体解析 `error.message` / `message`；中止抛 AbortError 并静默结束。
- 工具定义与执行：动态加载 `backend/src/agent/tools.ts` 的 `TOOL_DEFINITIONS` 与 `executeTool`，缺失时回退
  `engine/toolsFallback.ts`。7 个工具：`read_file`、`write_file`、`list_dir`、`search_files`、`run_command`（60s 超时）、
  `git_status`、`git_diff`。工作区解析顺序：`options.workspacePath` → `options.workspaceId` / 会话 `workspaceId` 对应
  `records.workspaces.path` → 会话 `cwd`；路径越界/符号链接逃逸一律拒绝。
- 历史：读取该会话已完成的 user / assistant text 消息（最多 40 条）+ system prompt，system prompt 附带 `Workspace root` 或
  “无工作区则工具不可用”的说明。
- 轮次：工具调用无轮次上限（`for (;;)`，原 `MAX_TOOL_ROUNDS` 已移除）；每轮请求都带 `tools`，直到模型返回 `toolCalls.length === 0` 时正常完成（`turn_end` + `session.idle` + `completed`），取消/失败/销毁时退出循环。

## 6. 与 bundle 的边界

- 只重建 `user.message`、`assistant.turn_start/turn_end/message_delta/message`、`tool.execution_start/complete`、
  `session.abort/error/idle` 等本引擎实际产生的事件；reasoning / permission / elicitation / subagent / fusion /
  `session.model_change` / `session.task_complete` / `session_history*` 不在重建范围内。
- 不实现 `history_request_id` 历史分片回放与 `runtime_generation`/`runtime_binding_id` 绑定字段（单进程本地会话）。
- 不写 `sessions` 集合；会话状态（`working`/`completed`/`failed`/`interrupted`）由 `commands/sessions.ts` 通过
  `onRunStateChange` 回调更新。
- 会话标题/元数据事件（原版 `session_title_updated`、`session_metadata_updated`）由 `commands/sessions.ts` 发出，见
  `docs/subsystems/30-command-surface.md` §5.3。

## 7. 验证

- `npx tsc --noEmit -p shared/tsconfig.json && npx tsc --noEmit -p backend/tsconfig.json`：0 错误。
- `npx vitest run backend/test`：24 项通过（协议 15 + LLM 客户端 9）。
- 内存库冒烟（无 provider）：`startRun('s1','hello')` 依次广播 `user_message/user.message`（含 `transformedContent`）、
  `error/session.error`（`errorType: 'model_call'`, `code: 'no_model_provider'`）、`status/session.idle`；
  `records.messages` 写入 user 消息与 `assistant/error/error` 消息。
