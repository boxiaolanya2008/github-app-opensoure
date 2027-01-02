# S98 子系统 — 第十轮（R10）：状态栏菜单与上下文用量、会话偏好、`@` 与 OAuth 设置

调研记录：`docs/research/98-round10.md`。登记 slug：`r10-status-effort-context`。范围：只汇总本轮需求、契约与
落盘位置，不改 `frontend/`、`backend/`、`shared/`、`desktop/` 源码。

## 1. 职责

- 会话底部状态栏：模型菜单重构为 `Model` / `Effort` / `Context` 一级项 + 右侧子菜单（模型搜索、思考强度
  Low/High/Max、上下文长度 128K/200K/1M），上下文用量弹层改到右侧且 `Context` 标签左对齐。
- 上下文用量：`UsageSummary` 增加 `Tokens` 区块（`↑ input (cached cached)`、`↓ output (reasoning reasoning)`）
  与缓存命中率（`cachedTokens / inputTokens`，输入为 0 时回退）。
- 会话偏好：`reasoningEffort` 与 `contextWindow` 作为会话级偏好持久化、广播并透传到 LLM 请求选项。
- 输入栏：点击 `@` 按钮不预置 `@`，直接打开 Library 文件选择；手动输入 `@` 仍触发 mention。
- 设置页：`Use a custom GitHub OAuth App` 区块默认展开、去掉折叠开关、统一间距。
- i18n、跨模块集成契约测试、QA 清单、评审与视觉采集。

## 2. 交付边界

| 层 | 主要位置 |
|---|---|
| 前端状态栏/上下文 | `frontend/src/features/conversation/ConversationStatusBar.tsx`、`frontend/src/features/conversation/UsageSummary.tsx`、`frontend/src/features/composer/ComposerContextMenu.tsx` |
| 前端会话/模型选项 | `frontend/src/pages/ChatDetailPage.tsx`、`frontend/src/stores/sessionStore.ts`、`frontend/src/features/composer/useComposerModels.ts` |
| 共享/后端偏好与 LLM 透传 | `shared/src/domain/sessions.ts`、`shared/src/domain/llm.ts`、`backend/src/commands/sessions.ts`、`backend/src/llm/client.ts`、`backend/src/llm/storage.ts`、`backend/src/commands/providers.ts` |
| 输入栏与设置 | `frontend/src/features/composer/MessageComposer.tsx`、`frontend/src/features/settings/views/GitHubSettingsView.tsx`、`frontend/src/features/settings/README.md` |
| i18n | `frontend/src/i18n/catalog.ts`、`frontend/src/i18n/locales/en.ts`、`frontend/src/i18n/locales/zh-CN.ts` |
| 测试与 QA | `tests/round10-*.test.ts`、`docs/qa/round10/README.md`、`docs/qa/round10/review-status.md`、`docs/qa/round10/review-ui.md`、`docs/qa/round10/report.json`、`docs/qa/round10/screens/**`、`docs/qa/round10/capture-round10.mjs` |
| 文档登记（本任务 R10-09） | `docs/research/98-round10.md`、`docs/subsystems/98-round10.md`、`tools/audit-coverage.mjs`（DOMAINS S98）、`docs/INDEX.md`、`docs/COVERAGE.md`、`CHANGELOG.md`（3.10.0）、`README.md`、`README-ZH.md`、`tests/round10-conventions.test.ts` |

## 3. 关键契约

- 状态栏菜单 data-testid：`conversation-status-menu`、`conversation-status-menu-model`、
  `conversation-status-menu-effort`、`conversation-status-menu-context`、`conversation-status-model-search`、
  `conversation-status-model-submenu`、`conversation-status-effort-submenu`、
  `conversation-status-context-submenu`、`conversation-status-effort-option`、
  `conversation-status-context-option`；保留 `conversation-status-model-button`、
  `conversation-status-model-menu`、`status-context-ring`、`status-context-popover`。
- 会话偏好：`SESSION_REASONING_EFFORTS = ['low','high','max']`、`SessionReasoningEffort`、
  `SESSION_COMMANDS.setSessionPreferences = 'session_set_preferences'`、`SessionRecord.reasoningEffort`、
  `SessionRecord.contextWindow`；发送选项 `reasoningEffort` / `contextWindow` 透传到 LLM 请求。
- 用户选择持久化：`SetSessionPreferencesParams` / `UpdateSessionParams` 支持 `model`、`reasoningEffort`、
  `contextWindow`、`mode`（写入 `currentMode`）；`session_set_preferences` / `update_session` 保存后返回更新后的会话，
  并广播 `session_updated`，带 `mode` 时额外广播 `session_mode_changed`（`SESSION_EVENTS.modeChanged`）。
- 菜单键盘语义：`role=menu` / `menuitemradio` / `aria-checked`，↑↓ Enter Esc，Esc/外点关闭并归还焦点。
- 原版 CSS 约束：不新增失效 class，不改 `frontend/src/styles/original/**`，`tests/conversation-css.test.ts` 通过。

## 4. 验证命令

```bash
npx vitest run tests/round10-conventions.test.ts
node tools/audit-coverage.mjs --write --write-index
npx vitest run tests/r9a-conventions.test.ts
```

各实现任务命令见 `docs/research/98-round10.md` 第 2 节表格。

## 5. 状态

实现分支与本任务并行开发；截至本文件写入时远程尚无 `feat/r10-*` 提交，未合并项与快照详见
`docs/research/98-round10.md` 第 5 节。
