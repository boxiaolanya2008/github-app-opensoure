# 38 — Mock 数据与种子工厂调研

> 现状（2027-01-02，看板 #61 与 `docs/RUNTIME-SPEC.md` §6）：本文只记录原版 bundle 中的演示数据证据与设计对照；
> `shared/src/mock/**` 的工厂与 `backend/src/github/demo-data.ts` 已全部删除，`backend/src/seed.ts` 为无操作空种子。
> 下列「本工程中的对应」均为历史设计记录，**当前仓库不包含任何 mock / demo / sample / 硬编码占位数据**，产品页面使用
> 真实 GitHub / 真实 LLM / 本地 SQLite 数据或真实空态（现状见 `docs/subsystems/38-mock-data.md`）。

来源切片（只读）：`github-app-no-soure/files/github-exe-extracted/assets/*.js` 与
`github-app-no-soure/files/ui-*.png`、`files/transcript-images/*.png`。bundle 内容只作为数据证据，
不复制混淆标识符；所有重建类型与字段使用 `shared/src/domain/` 与 SPEC v2 的可读领域命名。

## 1. 原版中的演示数据证据

| 来源 | 证据 | 本工程中的对应 |
|---|---|---|
| `App-CadoFbyw.js` |  onboarding 仓库样例数组 `bR`：`octocat/hello-world`（`https://github.com/octocat.png?size=40`，`cloneUrl .../hello-world.git`）与 `github/hub`；描述 `Loads two GitHub repository suggestions` | `repositories`：`octocat/hello-world`、`octocat/copilot-desktop`、`github/hub`，字段保留 `fullName/ownerLogin/cloneUrl/htmlUrl/updatedAt` 语义并扩展为 `Repository` 领域形状 |
| `CopilotRefStatusProvider-DFnc2lLY.js` |  Google Drive 连接器内嵌 mock 文件树：`Launch planning` 目录（`Launch checklist.xlsx`、`Messaging brief.docx`、`Launch review.pptx`），`Design assets`（`Product brief.docx`、`Customer journey.pptx`），`Research`（`Interview notes.docx`、`Survey results.xlsx`）；每个文件带 `path/kind/parentId/detail/mediaType/mockContent`（`children/sheets/columns/sections/slides`） | `officeDocuments`（10 个节点）与 `canvases` 中 word/excel/powerpoint/documentId 状态保持一致 |
| `useAppFeatureHighlightCampaigns-DGc67UNh.js` |  `Your 2026 had range`、`Look back on your year, revisit your favorite models, and share your results.`、`Get GitHub App'd`、`New Auto tiers`、`Steer how Auto balances cost and quality for your task, without switching models manually.`、`Make Copilot yours`、`Add MCP servers, skills, plugins, and canvases for the way you work.` | `yearInReview`（2026 回顾）、`notifications`（update 类）、`templates`、`extensions` 的演示文案 |
| `YearInReviewDialog-B4L8nVgT.js` |  响应字段 `year/sessions/days_with_sessions/busiest_day{name,sessions}/deepest_conversation{status,title,turns}/longest_streak/favorite_weekday/favorite_hour/repository_count/repositories/models`；文案 `Big day energy`、`You were on a roll`、`Your model lineup`、`Your most-used repositories` | `YearInReview` 接口与 `createYearInReviewMock()` 逐字段保留 snake_case 原版字段名 |
| `useWebSocketTransport-B_zITPWP.js` |  模型 ID 集合：`gpt-5.3-codex`、`gpt-5.4`、`gpt-5.5`、`gpt-5.6-luna`、`gpt-5.6-sol`、`gpt-5.6-sol-fast`、`gpt-5.6-terra`、`gpt-6.1-sol`、`claude-opus-4.5/4.6/4.6-fast/4.6-1m/4.7/4.8/4.8-fast/5`、`claude-sonnet-4.6`、`gemini-3.5-flash`、`gemini-3.6-flash`、`gemini-4-neon`；`ABe` 倍率表：`claude-opus-4.5:3`、`claude-opus-4.6:3`、`claude-opus-4.6-fast:30`、`claude-opus-4.7:7.5`、`claude-opus-4.8:15`、`claude-opus-4.8-fast:30`、`claude-opus-5:15`、`gemini-3.5-flash:14`、`gemini-3.6-flash:14`、`gpt-5.5:7.5`；默认模型常量 `OBe = claude-opus-4.8` | `models`（16 个）使用相同 ID、倍率与 `billing` 语义，`icon` 指向 `public/model-icons/*-light.svg` |
| `WorkflowTemplatesRoute-DHt8ictz.js` / `WorkflowTemplatesContent-2nSB-Tno.js` |  自动化模板名称与描述：`Accessibility audit`、`Changelog draft`、`Cost tips`、`Issue triage`、`Performance improvements`、`Repo audit`、`Telemetry review` | `workflows`（8 个）与 `templates`（automation 类 7 个）逐字使用这些名称和描述 |
| `WorkflowGalleryRoute-*.js` / `WorkflowsView-BLZNlPnx.js` |  `Chief of staff`、`Bug reporter`、`CI fixer`、`CI speedup`、`EPIC builder`、`KPI watch`、`Product demos`、`Test cleanup`、`Flag retirement`、`Autonomous`、`Supervised`、`Draft`、`Propose`、`Self-manage`、`Suggest` 等自动化/自治层级文案 | `workflows` 的 `CI fixer`，`cloudProjects` 的 `autonomy`/`codeShipping` 枚举（`supervised`/`autonomous`、`propose`/`self_manage`/`autonomous`） |
| `PullRequestDetailView-Bat20_JB.js` |  检查状态、评审决策、`Checks`、`Reviewers`、`Assignees`、`Linked issues`、`Merge blocked`/`Merge in progress`/`Ready to merge` 等字段与文案；PR/issue 编号示例（`#12121` 等） | `pullRequests` 使用 `shared/src/domain/pullRequests.ts` 的 `PullRequestDetail` 形状：`checks`、`reviews`、`comments`（含 review comment 的 `path/line/diffHunk/replies`）、`files`、`commits`、`linkedIssues`、`mergeability`、`tour`、`autoMergeRequest` |
| `ExtensionsView-Bttbjh8Y.js`、`extensions` 领域 |  MCP/插件/技能/连接器条目；`FEATURED_ITEMS` 中的 `Azure DevOps`、`Figma`、`Playwright`、`Power BI`、`Azure`、`WorkIQ`、`Impeccable Design`、`Grill Me by Matt Pocock`、`Web Design Guidelines`；`skillName: grill-me / impeccable / web-design-guidelines` | `extensions`（12）、`mcpServers`（7）、`skills`（5）、`connectors`（6）、`marketplaces`（3）；图标引用现有 `public/mcp-icons`、`connector-icons`、`featured-assets`、`canvas-icons` |
| `public/` 资产目录 |  `model-icons/{anthropic,openai,google,github}-light.svg`、`mcp-icons/*.png`、`connector-icons/*.svg`、`featured-assets/*`、`canvas-icons/{browser,editor,terminal,gists,word,excel,powerpoint}` | 所有 mock 条目 `icon` 字段只引用这些已存在的静态路径，避免 404 |
| `ui-ws-chat.png` / `ui-ws-conversation.png` |  侧栏：`New`、`Pull requests`、`Automations`、`Customize`、`More`、`Projects`、`Sessions`；占位提示 `Ask anything or paste a URL. Use / for commands, & sessions, # issues...`、`Steer this session...`；会话标题 `1t-code Project Overview`；底部 `GitHub Copilot uses AI. Check for mistakes.` | `sessions` 标题风格（`Add streaming diff viewer for pull requests` 等英文任务标题）、`notifications` 与 `inboxItems` 的页面级交互对象 |
| `shared/src/domain/workItems.ts`（同批成员） |  `INBOX_KIND_LABELS`：`Approval needed`、`Failing check`、`Question`、`Missing secret`、`Waiting on a dependency`、`Permission`；内置 My Work 视图 query：`state:open assignee:@me`、`state:open author:@me`、`state:open mentions:@me`、`state:closed assignee:@me` | `inboxItems` 的 `kind`/`kindLabel`/`choices`/`allowFreeform`/`resolution` 与 `workItems`、`savedWorkViews` 对齐 |
| `shared/src/domain/spaces.ts`（同批成员） |  `DEFAULT_SPACE_ID='default'`、`DEFAULT_SPACE_NAME='My Work'`、`BUILTIN_WIDGET_KINDS`（`ci-speed`、`issue-flow`、`backlog-aging`、`pr-volume`、`automations`、`merge-queue`、`actions`、`deployments`、`visual-timeline`、`code-scanning`、`trending-repositories`、`trending-developers`、`contributions`） | `spaces`（`default`/`My Work` 与 `release`/`Release`）的 `widgets`/`builtinWidgets`/`layout` 使用同一 kind 与 id 约定 |
| `shared/src/domain/canvases.ts`（同批成员） |  `BUILTIN_CANVAS_IDS = ['browser','terminal','gists','editor','word','excel','powerpoint']`；`CanvasInstance` 字段 `instanceId/canvasId/extensionId/scope/presentation/lifetime/status/generation/state` | `canvases`（8 个实例）与 `officeDocuments`、`gists` 通过 `state.documentId` / `state.gistId` 关联 |

## 2. 命名与形状约定

- 文件位于 `shared/src/mock/`，按领域一文件，全部为纯数据工厂：无 `Date.now()`、无 `Math.random()`、
  无外部依赖、无跨文件运行时依赖（只依赖本目录 `types.ts` 的类型）。
- 所有 `createXxxMock()` 每次调用返回全新对象/数组，调用方修改不会污染后续调用。
- `createSeedBundle()` 汇总为 `SeedBundle`，顶层键：`accounts`、`repositories`、`workspaces`、`sessions`、
  `pullRequests`、`issues`、`workItems`、`inboxItems`、`notifications`、`extensions`、`mcpServers`、`skills`、
  `connectors`、`marketplaces`、`workflows`、`workflowRuns`、`cloudProjects`、`spaces`、`canvases`、`flags`、
  `templates`、`models`、`yearInReview`、`activityFeed`、`securityAlerts`、`gists`、`officeDocuments`。
- 字段名与同批成员已落地的领域类型保持一致（`Account`、`RepositorySummary`、`PullRequestDetail`、
  `IssueDetail`、`InboxItem`、`NotificationRecord`、`ExtensionItem`、`Workflow`/`WorkflowRun`、
  `CloudProject`、`SpaceRecord`、`CanvasInstance` 等），另在 mock `Repository` 上同时提供 `RepositorySummary`
  与 `github.Repository` 共同使用的字段（`isPrivate`/`private`、`isArchived`/`archived`、`githubAccountId`）。
- 为保持"无依赖"，mock 不 `import` 同伴的 `shared/src/domain/*` 类型；字段一致性由本文档的对照表和
  `npx tsc --noEmit -p shared` 保证。若后续领域字段调整，优先同步 `shared/src/mock/types.ts`。
- `yearInReview` 字段沿用原版响应中的 snake_case（`days_with_sessions`、`busiest_day`、`deepest_conversation`、
  `repository_count`、`longest_streak`、`favorite_weekday`、`favorite_hour`），因为原版
  `YearInReviewDialog` 直接按这些字段消费服务端响应。
- 所有日期固定在 2026-12-29 前后的时间线，`SEED_BUNDLE_GENERATED_AT = '2026-12-29T09:00:00.000Z'`。

## 3. 数据一致性设计

- 账号：`acc_octocat`（`octocat`，默认）与 `acc_mona`（`mona`）。
- 仓库：`repo_octocat_hello-world`（`octocat/hello-world`）、`repo_octocat_copilot-desktop`（`octocat/copilot-desktop`）、
  `repo_github_hub`（`github/hub`，属于 `acc_mona`，已归档 `archivedAt`）。
- 工作区 4 个，`activeSessionId` 指向真实会话，`pullRequestNumber` 指向同仓库真实 PR。
- 会话 8 个（本地/云端、运行中/完成/空闲、置顶/未读），每条消息 `sessionId` 一致，最后一条消息正文等于
  `lastMessagePreview`，`messageCount` 等于消息数；引用的 `model` 均存在于 `models`。
- PR 8 个、Issue 12 个：同一仓库内 PR 与 Issue 编号不冲突（hello-world PR `1/2/3`、issue `4/5/6/7`；
  copilot-desktop PR `7/9/12/14`、issue `8/10/11/13/15/16`；hub PR `31`、issue `25/26`）。
  PR 的 `additions/deletions` 等于 `files` 累加，`changedFiles` 等于文件数，`commentsCount` 等于 `comments.length`，
  `headSha` 等于最后一个 commit，`linkedIssues` 指向真实 issue。
- Work items 12 个覆盖 `assigned/created/review_requested/mentioned/authored` 五种原因，全部指向真实 Issue/PR。
- Inbox 7 个覆盖 6 种 kind，含 1 个已解决示例与 1 个已读未解决示例；`kindLabel` 与 `workItems` 领域表一致。
- Notifications 9 个覆盖 `pull_request/issue/mention/session/workflow/system/update` 分类与 5 种 toast tone。
- Workflow runs 11 个覆盖 `succeeded/failed/running/blocked/cancelled/queued/completed_with_blocked_actions`，
  引用真实 workflow、session（`sess_reconnect_backoff`）与 workspace。
- Spaces 2 个：`layout.columns` 恰好包含全部 widget id，`sizes`/`weights` 覆盖每个 widget。
- Canvases 8 个：`documentId` 均存在于 `officeDocuments`，`gistId` 存在于 `gists`，`sessionId` 存在于 `sessions`。

## 4. 后端 records 桥接（QA #401 对齐）

`backend/src/seed.ts`（redo-29）此前向 `records` 写入了旧形状的 `pull_requests`（缺 `comments/files/requestedReviewers/labels/owner/repo`）
与 `issues`（`labels` 为字符串数组），与 redo-14 / redo-15 的命令期望不一致。`shared/src/mock/backendRecords.ts` 提供
`createBackendSeedRecords()`：把本目录的完整领域形状转换为与 `records` 行完全兼容的 `{ id, ...data }`：
`pull_requests` / `issues` 的 id 为 `${owner}/${repo}#${number}`（与 `issueKey`、PR `recordId` 相同），
并附带 `work_items`、`inbox_items`、`notifications`、`extensions` 四个领域命令直接读取的集合。
在内存 SQLite 中写入后实测：`pulls_list` 正常返回（无 `.length` 异常）、`issues_list`/`issues_get` 的 `labels` 均为
`{name,color}` 对象、`notifications_list` 与 `list_inbox_issues` 正常；`extensions` 集合形状与
`backend/src/commands/extensions.ts` 的 `ExtensionItem` 一致。领域命令同时已由 redo-14 / redo-15 增加旧记录归一化，
但清理旧行并改用桥接数据可避免两套数据混用。

## 5. 验证

- `npx tsc --noEmit -p shared`：mock 文件零错误（同批其他成员文件中曾出现的 `flags.ts` 报错与本目录无关）。
- 使用临时 tsx 脚本对 `createSeedBundle()` 做运行时校验：两次调用 `JSON.stringify` 完全相等（确定性），
  上述所有交叉引用与计数不变量均通过（`errors: none`），产物约 134 KB。

## 6. T30 收敛说明（2026-12-29）

- v3（见 `CHANGELOG.md` [3.0.0]）已删除 `shared/src/mock/**` 的种子注入与 `backend/src/seed.ts` 的自动种子调用，默认空库启动；
  本目录保留的 mock 工厂仅作为确定性测试夹具与旧文档参考，`scripts/dev-fakes.mjs` 提供离线验证用的假 GitHub/LLM 服务。
- 本领域无新增资产映射：S38 覆盖资产数为 0，`.build-fingerprint` 与 `license-notices.json` 仍作为非代码元数据另列。
