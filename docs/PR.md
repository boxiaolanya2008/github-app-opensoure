# Pull Requests Log

## Format

- `#`: GitHub pull request number (`gh pr create`, base `master`), or `local:<commit>` when `gh` is unavailable.
- `Status`: `open` | `merged` | `closed`.
- `Date`: `YYYY-MM-DD` (absolute date).
- `QA Score`: review score from `orchestrator_plan(action:"review")` (0–100), or `—` when not scored.
- `Notes`: linked issue, files/domains touched, verification commands and results.
- Workers record their own PR row; the coordinator records merged PRs for other workers after merge.

| # | Title | Branch | Status | Date | QA Score | Notes |
|---|---|---|---|---|---|---|
| #2 | T02: 将 30 个哈希 CSS 重命名为可读领域名并同步引用 | feat/t02-css-rename | merged | 2026-12-29 | — | Closes #1；30 CSS 重命名、index.css/README 更新，无规则内容改动。 |
| #4 | fix: T01 OnboardingWaveCanvas CSS variable color resolution | feat/t01-wave-fix | merged | 2026-12-29 | — | Closes #3；cssColor.ts 探针解析 + 主题监听，tsc 通过，tests/onboarding-wave.test.ts 19 passed。 |
| #6 | feat: T04 add standalone Get Started page from bundle | feat/t04-get-started | merged | 2026-12-29 | — | Closes #5；/get-started 独立页面、docs 42，tsc + vite build 通过。 |
| #9 | chore: T03 sync css-verify and CSS-REWRITE with CSS renames | feat/t03-css-tooling | merged | 2026-12-29 | — | Closes #7；css-verify 23/23 PASS，tests/css-verify.test.ts 11 passed。 |
| #10 | feat: T07 align design system assets and CSS docs | feat/t07-s03-design-system | merged | 2026-12-29 | — | Closes #8；资源 0 缺失，CSS 文档换新名，tsc 通过。 |
| #12 | T21: align S17 file viewers/editors with bundle | feat/t21-s17-viewers | merged | 2026-12-29 | — | Closes #11；shared/frontend tsc 通过。 |
| #17 | feat: T20 align repository browsing with bundle | feat/t20-s16-repositories | merged | 2026-12-29 | — | Closes #14；三包 tsc 通过。 |
| #18 | T26: S25 browser preview/media + S26 markdown/charts bundle alignment | feat/t26-s25-s26-browser-markdown | merged | 2026-12-29 | — | Closes #13；三包 tsc 通过。 |
| #20 | T23: Align extensions/MCP/skills/connectors with bundle | feat/t23-s20-extensions | merged | 2026-12-29 | — | Closes #16；三包 tsc 通过。 |
| #23 | feat: T22 align canvas and workflow views with bundle | feat/t22-s18-s19-canvas-workflows | merged | 2026-12-29 | — | Closes #15；三包 tsc 通过。 |
| #24 | feat: T19 align issues, my work and inbox with bundle | feat/t19-s15-work-items | merged | 2026-12-29 | — | Closes #19；三包 tsc 通过。 |
| #26 | T05: align app shell with original bundle | feat/t05-s01-shell | merged | 2026-12-29 | — | Closes #21；侧栏 Get started 入口，frontend tsc 通过。 |
| #28 | feat: T06 align routing and command palette with bundle | feat/t06-s02-routing | merged | 2026-12-29 | — | Closes #25；frontend tsc 通过。 |
| #30 | T29: align activity, github data, office canvases and spaces with bundle | feat/t29-s32-s35-activity-office-spaces | merged | 2026-12-29 | — | Closes #22；三包 tsc 通过；后续 05b2913 图标修复已 cherry-pick。 |
| #31 | feat: T09 align state layer and hooks with bundle | feat/t09-s05-state | merged | 2026-12-29 | — | Closes #27；frontend tsc 通过。 |
| #32 | feat: T18 align pull requests views with bundle | feat/t18-s14-pulls | merged | 2026-12-29 | — | Closes #29；三包 tsc 通过。 |
| #35 | feat: T16 align terminal and right panel with bundle | feat/t16-s12-terminal | merged | 2026-12-29 | — | Closes #33；三包 tsc 通过。 |
| #36 | T12: S08 会话列表/Grid/会话 RPC 对照 bundle 补齐 | feat/t12-s08-chats | merged | 2026-12-29 | — | Closes #34；三包 tsc 通过；后续 5e61cd3 事件修正已 cherry-pick。 |
| #38 | feat: T17 align git diff views with bundle | feat/t17-s13-git-diff | merged | 2026-12-29 | — | Closes #37；三包 tsc 通过。 |
| #41 | feat: T25 align home, search, diagnostics and dashboard with bundle | feat/t25-s23-s24-home-diagnostics | merged | 2026-12-29 | — | Closes #39；三包 tsc 通过。 |
| #42 | feat: T08 align WS flat protocol with bundle | feat/t08-s04-protocol | merged | 2026-12-29 | — | Closes #40；protocol 测试 26 passed。 |
| #44 | feat: T24 align voice, dispatch and notifications with bundle | feat/t24-s21-s22-voice-notifications | merged | 2026-12-29 | — | Closes #43；三包 tsc 通过。 |
| #46 | chore: T30 align native layer, UI kit, docs audit and repo conventions | feat/t30-s36-s40-docs-qa | merged | 2026-12-29 | — | Closes #45；合并时解决 README add/add 冲突；后续 5da87ab 已 cherry-pick。 |
| #48 | feat: T15 align workspaces with bundle | feat/t15-s11-workspaces | merged | 2026-12-29 | — | Closes #47；三包 tsc 通过。 |
| #50 | feat: T11 align auth and onboarding with bundle | feat/t11-s07-auth | merged | 2026-12-29 | — | Closes #49；三包 tsc 通过。 |
| #52 | T28: align backend core, command surface and session engine with bundle | feat/t28-s29-s31-backend | merged | 2026-12-29 | — | Closes #51；合并时保留 T28 后端 README；backend/test 24 passed。 |
| #54 | feat: T13 align conversation timeline with bundle | feat/t13-s09-conversation | merged | 2026-12-29 | — | Closes #53；frontend tsc 通过。 |
| #56 | feat: T14 align composer and new session page with bundle | feat/t14-s10-composer | merged | 2026-12-29 | — | Closes #55；frontend tsc 通过。 |
| #58 | feat: T27 align i18n, flags and LLM providers with bundle | feat/t27-s27-s28-i18n-llm | merged | 2026-12-29 | — | Closes #57；三包 tsc 通过，llm 测试 18 passed。 |
| #60 | feat: T10 align settings views and RPC with bundle | feat/t10-s06-settings | merged | 2026-12-29 | — | Closes #59；三包 tsc 通过。 |
| #72 | chore: R2-30 register S43-S47, update changelog/readme and repo conventions | feat/r2-30-conventions | merged | 2026-12-29 | — | Closes #70；audit S01–S47 全部 complete，CHANGELOG 3.2.0，vitest 别名。 |
| #62 | fix: R2-01 render composer menus outside the input bar | feat/r2-01-composer-popup | merged | 2026-12-29 | — | Closes #61；portal 定位，tsc 通过。 |
| #64 | feat: R2-09 add cloud auth and cloud data shared contracts | feat/r2-09-cloud-shared | merged | 2026-12-29 | — | Closes #63；增量 6ac4697 适配 https / myapp://auth/callback / state。 |
| #66 | fix: R2-08 keep home focused and link to standalone onboarding/sign-in | feat/r2-08-home-clean | merged | 2026-12-29 | — | Closes #65；frontend tsc 通过。 |
| #68 | test: R2-26 add auth pages tests and smoke script | feat/r2-26-auth-tests | merged | 2026-12-29 | — | Closes #67；smoke 4/4。 |
| #73 | feat: R2-12 add browser cloud login flow and myapp deep-link handling | feat/r2-12-cloud-frontend | merged | 2026-12-29 | — | Closes #69；增量 6974e80 适配 /auth/callback + state。 |
| #74 | feat: R2-04 adopt styled Select across settings and model providers | feat/r2-04-select-views | merged | 2026-12-29 | — | Closes #71；tsc 通过。 |
| #76 | feat: R2-05 add standalone sign-in page | feat/r2-05-signin-page | merged | 2026-12-29 | — | Closes #75；tsc 通过。 |
| #78 | test: R2-13 add kcool.work dev fake server and cloud auth flow tests | feat/r2-13-cloud-fake | merged | 2026-12-29 | — | Closes #77；增量 67a6eb3，smoke 14 checks。 |
| #80 | feat: R2-10 add cloud OAuth client for kcool.work | feat/r2-10-cloud-backend | merged | 2026-12-29 | — | Closes #79；增量 d37f6d1，36 tests。 |
| #82 | feat: R2-29 add account menu and cloud account section components | feat/r2-29-account-menu | merged | 2026-12-29 | — | Closes #81；协调者修正 cloudStore action 调用。 |
| #86 | docs: R2-23 add cloud UI research and subsystem docs | feat/r2-23-cloud-docs | merged | 2026-12-29 | — | Closes #85。 |
| #87 | feat: R2-07 register sign-in, onboarding and cloud routes with shell entries | feat/r2-07-router-shell | merged | 2026-12-29 | — | Closes #83；挂载 OnboardingEntryRedirect。 |
| #89 | test: R2-24 add cloud deeplink and store tests | feat/r2-24-cloud-tests | merged | 2026-12-29 | — | Closes #84；增量 420b480，39 passed。 |
| #91 | feat: R2-14 add cloud store and shared cloud UI components | feat/r2-14-cloud-store | merged | 2026-12-29 | — | Closes #90；增量 e737334。 |
| #92 | feat: R2-03 add GitHub-style Select and use it in SettingsSelect | feat/r2-03-ui-select | merged | 2026-12-29 | — | Closes #88；tsc 通过。 |
| #94 | feat: R2-19 complete cloud project shell UI | feat/r2-19-cloud-project | merged | 2026-12-29 | — | Closes #93。 |
| #98 | feat: R2-22 add backend cloud data store and proxy | feat/r2-22-cloud-backend-data | merged | 2026-12-29 | — | Closes #95；19 tests。 |
| #100 | feat: R2-18 complete Dreaming cloud UI | feat/r2-18-cloud-dream | merged | 2026-12-29 | — | Closes #96。 |
| #101 | feat: R2-15 complete cloud projects UI | feat/r2-15-cloud-projects | merged | 2026-12-29 | — | Closes #97。 |
| #102 | feat: R2-17 complete Takeoff cloud project UI | feat/r2-17-cloud-takeoff | merged | 2026-12-29 | — | Closes #99。 |
| #105 | feat: R2-21 complete workflows page with cloud connection gate | feat/r2-21-cloud-workflows-shell | merged | 2026-12-29 | — | Closes #103。 |
| #106 | fix: R2-06 restore standalone onboarding flow | feat/r2-06-onboarding-page | merged | 2026-12-29 | — | Closes #104。 |
| #109 | feat: R2-20 complete software factories cloud UI | feat/r2-20-cloud-factories | merged | 2026-12-29 | — | Closes #107。 |
| #110 | test: R2-28 add composer menu and select control tests | feat/r2-28-ui-tests | merged | 2026-12-29 | — | Closes #108；42 passed。 |
| #112 | feat: R2-11 add backend cloud auth and cloud data commands | feat/r2-11-cloud-commands | merged | 2026-12-29 | — | Closes #111；增量 bf12e91（state 校验/深链自动完成），18 passed。 |
| #114 | fix: R2-02 make settings dialog scrollable with auto-hiding scrollbar | feat/r2-02-settings-scroll | merged | 2026-12-29 | — | Closes #113；无头 Edge 实测滚动正常。 |
| #116 | feat: R2-16 complete cloud workflow run UI | feat/r2-16-cloud-workflow | merged | 2026-12-29 | — | Closes #115。 |
| #118 | docs: R2-27 round-2 visual QA checklist and screenshots | feat/r2-27-visual-qa | merged | 2026-12-29 | — | Closes #117。 |
| #120 | feat: R2-25 add sign-in, onboarding and cloud UI i18n strings | feat/r2-25-auth-i18n | merged | 2026-12-29 | — | Closes #119；catalog 690。 |
| #138 | chore: R3-19 register S49-S52 and document OAuth configuration | feat/r3-19-conventions | merged | 2026-12-30 | — | Closes #135；audit S01–S53 全部 complete。 |
| #123 | feat: R3-08 add native folder picker backend command | feat/r3-08-folder-picker-backend | merged | 2026-12-30 | — | Closes #122；backend/test/folder-picker 16 passed。 |
| #125 | feat: R3-01 centralize GitHub OAuth config and status command | feat/r3-01-oauth-backend | merged | 2026-12-30 | — | Closes #121；17 tests。 |
| #126 | feat: R3-03 add login route guard requiring sign-in before chat | feat/r3-03-auth-gate | merged | 2026-12-30 | — | Closes #124；10 tests。 |
| #129 | fix: R3-02 remove hardcoded OAuth client display from GitHub settings | feat/r3-02-settings-oauth | merged | 2026-12-30 | — | Closes #127。 |
| #130 | feat: R3-06 add auth state helpers to account store | feat/r3-06-account-store | merged | 2026-12-30 | — | Closes #128；12 tests。 |
| #133 | feat: R3-09 use native folder picker for Open folder | feat/r3-09-folder-picker-frontend | merged | 2026-12-30 | — | Closes #131。 |
| #136 | test: R3-14 add login gate and OAuth config tests | feat/r3-14-auth-tests | merged | 2026-12-30 | — | Closes #134；smoke 8/8。 |
| #137 | feat: R3-05 make browser GitHub OAuth the primary sign-in flow | feat/r3-05-signin-page | merged | 2026-12-30 | — | Closes #132。 |
| #141 | feat: R3-07 connect sign-in, onboarding and app entry flow | feat/r3-07-onboarding-flow | merged | 2026-12-30 | — | Closes #139。 |
| #142 | feat: R3-04 gate shell UI behind GitHub sign-in state | feat/r3-04-auth-gate-ui | merged | 2026-12-30 | — | Closes #140；后续修复 PR #163。 |
| #144 | fix: R3-12 fix pull requests heading overlapping icon | feat/r3-12-pr-overlap | merged | 2026-12-30 | — | Closes #143。 |
| #146 | test: R3-20 add fake GitHub OAuth server and flow tests | feat/r3-20-oauth-flow-fake | merged | 2026-12-30 | — | Closes #145；smoke 8 checks。 |
| #149 | docs: R3-17 document OAuth login design, gate and folder picker | feat/r3-17-docs-oauth | merged | 2026-12-30 | — | Closes #147。 |
| #150 | feat: R3-13 add round-3 auth gate, OAuth and folder picker i18n strings | feat/r3-13-i18n | merged | 2026-12-30 | — | Closes #148。 |
| #153 | feat: R3-16 unify cloud auth entry with GitHub OAuth sign-in | feat/r3-16-cloud-auth-unify | merged | 2026-12-30 | — | Closes #151。 |
| #154 | feat: R3-10 build workspace picker dialog for new sessions | feat/r3-10-workspace-picker-ui | merged | 2026-12-30 | — | Closes #152；后续 #156。 |
| #156 | feat: R3-10 integrate native folder picker into WorkspacePickerPanel | feat/r3-10-workspace-picker-ui | merged | 2026-12-30 | — | Closes #155。 |
| #159 | fix: R3-11 make composer menus visible and wire New session picker | feat/r3-11-newsession-menu | merged | 2026-12-30 | — | Closes #157。 |
| #160 | test: R3-15 add round-3 UI regression tests | feat/r3-15-ui-tests | merged | 2026-12-30 | — | Closes #158；23 tests。 |
| #161 | docs: R3-09 document WorkspacePickerDialog and WorkspacePickerPanel | feat/r3-09-folder-picker-frontend | merged | 2026-12-30 | — | README 补充。 |
| #163 | fix: R3-04 let RequireAuth redirect unauthenticated shell routes to /sign-in | fix/r3-04-auth-gate-redirect | merged | 2026-12-30 | — | AppShell 未登录时渲染 children，由 RequireAuth 地址栏重定向。 |
| #165 | docs: R3-18 round-3 visual QA checklist and screenshots | feat/r3-18-visual-qa | merged | 2026-12-30 | — | Closes #164；跨轮逐项复测通过。 |
| #167 | feat: R4-01 embed default GitHub OAuth app credentials with env override | feat/r4-01-oauth-hardcode | merged | 2026-12-30 | — | Closes #166；oauthConfig 内置默认 Client ID/Secret，优先级 env > settings > builtin，`github_oauth_config` 仅返回状态与来源；tsc、vitest 43 passed、smoke-login-gate 11/11。 |
| #170 | feat: R4-19 conversation tool registry and barrel exports | feat/r4-19-conv-index | merged | 2026-12-30 | — | Closes #169；对话工具卡片注册表与统一导出。 |
| #171 | chore: R4-30 register conversation UI domains and update conventions | feat/r4-30-conventions | merged | 2026-12-30 | — | Closes #168；audit-coverage 登记 S54/S55 并兼容 54-conv-*.md，CHANGELOG 3.4.0，README OAuth 默认凭据说明，COVERAGE/INDEX 重生成；`node tools/audit-coverage.mjs --write --write-index` 通过。 |
| #173 | test: R4-25 conversation component and tool card regression tests | feat/r4-25-conv-tests | merged | 2026-12-30 | — | Closes #172；对话组件与工具卡片回归测试。 |
| #175 | feat: R4-07 restore read/write/edit/delete file tool cards | feat/r4-07-conv-tool-files | merged | 2026-12-30 | — | Closes #174；Read/Write/Edit/Delete 文件工具卡片。 |
| #177 | feat: R4-12 restore model change and system error rows | feat/r4-12-conv-model-change | merged | 2026-12-30 | — | Closes #176；模型切换行与系统错误行。 |
| #180 | feat: R4-21 restore conversation status bar and usage summary | feat/r4-21-conv-status | merged | 2026-12-30 | — | Closes #178；ConversationStatusBar 与 UsageSummary，docs 54-conv-status。 |
| #181 | feat: R4-05 restore reasoning/thinking blocks | feat/r4-05-conv-thinking | merged | 2026-12-30 | — | Closes #179；ThoughtRow / ReasoningBlock。 |
| #184 | feat: R4-08 restore bash/terminal tool card | feat/r4-08-conv-tool-bash | merged | 2026-12-30 | — | Closes #182；Bash/终端工具卡片。 |
| #186 | feat: R4-16 restore tool approval card and permission prompt | feat/r4-16-conv-approvals | merged | 2026-12-30 | — | Closes #183；工具审批卡片与权限提示。 |
| #188 | feat: R4-18 extend conversation types, ingest and formatters | feat/r4-18-conv-types | merged | 2026-12-30 | — | Closes #187；对话数据模型、事件 ingest 与格式化纯函数。 |
| #189 | feat: R4-06 restore tool call row and hook tool registry | feat/r4-06-conv-toolcall | merged | 2026-12-30 | — | Closes #185；ToolCallRow 分发器接入工具注册表。 |
| #192 | docs: R4-02 catalog original conversation UI components | feat/r4-02-conv-catalog | merged | 2026-12-30 | — | Closes #190；原版对话区组件调研清单。 |
| #193 | feat: R4-17 expand conversation and tool icons | feat/r4-17-conv-icons | merged | 2026-12-30 | — | Closes #191；对话与工具图标扩展。 |
| #196 | feat: R4-15 restore plan/todo tool card | feat/r4-15-conv-todo-plan | merged | 2026-12-30 | — | Closes #194；Plan/Todo 工具卡片，docs 54-conv-todo-plan。 |
| #198 | feat: R4-04 restore message bubble presentation | feat/r4-04-conv-message-bubble | merged | 2026-12-30 | — | Closes #195；消息气泡与悬停操作行。 |
| #199 | feat: R4-20 add conversation file preview and open-file hook | feat/r4-20-conv-file-preview | merged | 2026-12-30 | — | Closes #197；对话内文件预览与打开文件 hook。 |
| #202 | feat: R4-29 restore message actions row and clipboard hook | feat/r4-29-conv-message-actions | merged | 2026-12-30 | — | Closes #200；消息操作行与剪贴板 hook。 |
| #203 | feat: R4-03 restore conversation timeline and loading rows | feat/r4-03-conv-timeline | merged | 2026-12-30 | — | Closes #201；时间线容器、工具调用分组、空态与加载组件，docs 54-conv-timeline。 |
| #206 | R4-14: 还原消息附件与资源引用芯片 | feat/r4-14-conv-attachments | merged | 2026-12-30 | — | Closes #204；附件与资源引用芯片。 |
| #207 | feat: R4-24 restore chat detail page and conversation empty state | feat/r4-24-conv-chat-page | merged | 2026-12-30 | — | Closes #205；对话详情页与空态。 |
| #209 | feat: R4-09 restore search and web tool cards | feat/r4-09-conv-tool-search | merged | 2026-12-30 | — | Closes #208；搜索与 Web 工具卡片，docs 54-conv-tool-search。 |
| #212 | feat: R4-23 restore conversation error row and retry state | feat/r4-23-conv-errors | merged | 2026-12-30 | — | Closes #211；ConversationErrorRow 与重试状态。 |
| #213 | feat: R4-13 restore conversation markdown rendering | feat/r4-13-conv-markdown | merged | 2026-12-30 | — | Closes #210；MarkdownLite 流式渲染。 |
| #215 | feat: R4-28 align session events for reasoning, tool lifecycle and plan updates | feat/r4-28-conv-backend-events | merged | 2026-12-30 | — | Closes #214；后端 session_event 对齐 reasoning、工具生命周期与 plan/todo 更新。 |
| #219 | docs: R4-26 add round-4 visual QA for conversation components | feat/r4-26-conv-qa | merged | 2026-12-30 | — | Closes #216；docs/qa/round4 清单与截图，docs 55。 |
| #220 | feat: R4-27 add conversation and tool card i18n strings | feat/r4-27-conv-i18n | merged | 2026-12-30 | — | Closes #217；对话区与工具卡片 i18n 文案。 |
| #221 | feat: R4-10 restore MCP tool card and elicitation dialog | feat/r4-10-conv-tool-mcp | merged | 2026-12-30 | — | Closes #218；MCP 工具卡片与 elicitation 交互，docs 54-conv-tool-mcp。 |
| #223 | feat: R4-22 restore question/ask-user tool card | feat/r4-22-conv-questions | merged | 2026-12-30 | — | Closes #222；ask_user 提问工具卡片。 |
| #225 | feat: R4-11 restore diff and file changes tool cards | feat/r4-11-conv-tool-diff | merged | 2026-12-30 | — | Closes #224；diff 与文件变更卡片，docs 54-conv-tool-diff。 |
| #233 | chore: R5-20 register desktop and conversation tool domains, update changelog | feat/r5-20-conventions5 | merged | 2026-12-30 | — | Closes #232；audit S56–S58 登记，CHANGELOG 3.5.0，README/README-ZH 桌面端默认运行说明。 |
| #280 | fix: R5-23 keep conversation content above composer and auto-scroll | feat/r5-fix-chat-scroll | merged | 2026-12-30 | — | 第五轮合并。 |
| #278 | fix: R5-22 prevent slash menu option rows from shrinking/overlapping | feat/r5-fix-slash | merged | 2026-12-30 | — | 第五轮合并。 |
| #276 | fix: R5-24 list_dir falls back to generic List dir card | feat/r5-fix-view-alias | merged | 2026-12-30 | — | 第五轮合并。 |
| #274 | docs: R5-19 add round-5 visual QA for slash menu, tool cards and desktop | feat/r5-19-visual-qa5 | merged | 2026-12-30 | — | 第五轮合并。 |
| #272 | test: R5-21 reconcile round-5 tests with merged implementations | feat/r5-fix-tests | merged | 2026-12-30 | — | 第五轮合并。 |
| #270 | fix: R5-14 delegate desktop.mjs --dev to scripts/dev.mjs (avoid recursive Electron launch) | feat/r5-14-desktop-electron | merged | 2026-12-30 | — | 第五轮合并。 |
| #269 | feat: R5-14 add Electron desktop shell as default app runtime | feat/r5-14-desktop-electron | merged | 2026-12-30 | — | 第五轮合并。 |
| #267 | fix: R5-08 restore MCP, plan, approval and question cards per bundle | feat/r5-08-mcp-plan-cards | merged | 2026-12-30 | — | 第五轮合并。 |
| #265 | docs: R5-13 audit conversation CSS classes against original styles | feat/r5-13-conv-css-audit | merged | 2026-12-30 | — | 第五轮合并。 |
| #263 | fix: R5-11 align message and thinking rows with original bundle styling | feat/r5-11-message-polish | merged | 2026-12-30 | — | 第五轮合并。 |
| #261 | fix: R5-01 restore slash command menu layout per original bundle | feat/r5-01-slash-menu | merged | 2026-12-30 | — | 第五轮合并。 |
| #259 | fix: R5-03 restore list_dir/view/read file tool rendering per bundle | feat/r5-03-view-tool | merged | 2026-12-30 | — | 第五轮合并。 |
| #257 | fix: R5-05 restore bash tool card per original bundle | feat/r5-05-bash-card | merged | 2026-12-30 | — | 第五轮合并。 |
| #255 | fix: R5-04 restore write/edit/delete file tool cards per bundle | feat/r5-04-write-tools | merged | 2026-12-30 | — | 第五轮合并。 |
| #253 | fix: R5-02 restore tool card shell and generic row per original bundle | feat/r5-02-tool-card-shell | merged | 2026-12-30 | — | 第五轮合并。 |
| #252 | fix: R5-12 align markdown code blocks and typography with original bundle | feat/r5-12-markdown-polish | merged | 2026-12-30 | — | 第五轮合并。 |
| #250 | feat: R5-18 add round-5 slash menu, tool card and desktop strings | feat/r5-18-i18n-round5 | merged | 2026-12-30 | — | 第五轮合并。 |
| #247 | fix: R5-06 restore search and web tool cards per original bundle | feat/r5-06-search-web | merged | 2026-12-30 | — | 第五轮合并。 |
| #245 | test: R5-17 add slash menu, tool card and desktop shell contract tests | feat/r5-17-tests-round5 | merged | 2026-12-30 | — | 第五轮合并。 |
| #243 | fix: R5-10 restore slash command definitions from original bundle | feat/r5-10-slash-data | merged | 2026-12-30 | — | 第五轮合并。 |
| #242 | fix: R5-07 restore diff and file changes tool cards per bundle | feat/r5-07-diff-cards | merged | 2026-12-30 | — | 第五轮合并。 |
| #239 | feat: R5-15 桌面端构建配置与资源路径校验 | feat/r5-15-desktop-build | merged | 2026-12-30 | — | 第五轮合并。 |
| #238 | fix: R5-09 fix chat layout so composer never covers conversation content | feat/r5-09-chat-layout | merged | 2026-12-30 | — | 第五轮合并。 |
| #235 | feat: R5-16 make desktop the default dev/start runtime | feat/r5-16-desktop-dev-scripts | merged | 2026-12-30 | — | 第五轮合并。 |
| #231 | docs: R4-33 record round-4 issues, PRs and regenerate index | feat/r4-fix-docs | merged | 2026-12-30 | — | 第五轮合并。 |
| #282 | chore: R6-19 register round-6 domains and update changelog/conventions | feat/r6-19-conventions | open | 2026-12-30 | — | Closes #281；audit-coverage 登记 S59–S65 并重生成 COVERAGE/INDEX，CHANGELOG 3.6.0，README/README-ZH 第六轮说明，package.json 3.6.0；`node tools/audit-coverage.mjs --write --write-index` 通过。 |
| #336 | chore: R7-10 register round-7 domains, i18n and docs conventions | feat/r7-10-conventions | open | 2026-12-30 | — | Closes #335；audit-coverage 登记 S66–S73 并重生成 COVERAGE/INDEX；CHANGELOG 3.7.0；README/README-ZH 第七轮说明；i18n 新增 28 条（21 条 bundle 逐字 + 7 条注明）；docs/research/27-i18n.md §14；tests/r7-conventions.test.ts 通过。 |
| #346 | feat: R7-07 extract original system prompt and use it in agent requests | feat/r7-07-system-prompt | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #344 | fix: R7-04 display thinking/reasoning blocks from streamed events | feat/r7-04-thinking | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #342 | fix: R7-01 persist GitHub login session across restarts | feat/r7-01-login-persist | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #340 | feat: R7-08 default every launch to Electron desktop app | feat/r7-08-desktop-default | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #338 | fix: R7-05 stop rendering duplicate tool result rows below tools | feat/r7-05-tool-results | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #334 | fix: R7-02 open account menu upward from sidebar footer | feat/r7-02-account-menu | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #332 | feat: R7-06 composer footer clickable controls and workspace preselect | feat/r7-06-composer-controls | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #330 | feat: R7-03 remove Projects section and project entries from sidebar | feat/r7-03-remove-projects | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #328 | docs: R6-18 round-6 visual QA (clean cards, workspace grouping, composer, mode, context, SSE) | feat/r6-18-visual-qa | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #326 | chore: R7-09 safe worktree cleanup script | feat/r7-09-worktree-cleanup | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #322 | test: R6-21 align CSS and SSE tests with merged implementation | feat/r6-fix-tests | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #320 | feat: R6-13 restore composer footer with model, mode and context | feat/r6-13-composer-footer | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #318 | fix: R6-14 align chat layout density and width with original bundle | feat/r6-14-chat-layout | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #316 | feat: R6-07 follow-up consume R6-08 workspace fields in sidebar tree | feat/r6-07-sidebar-workspaces-r608 | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #314 | feat: R6-16 add round-6 workspace, sidebar, mode, context and SSE strings | feat/r6-16-i18n | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #312 | feat: R6-20 restore workspace picker dialog per original bundle | feat/r6-20-workspace-picker | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #311 | docs: R6-15 full audit of original JS/CSS/HTML against rebuilt UI | feat/r6-15-full-audit | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #308 | feat: R6-09 workspace switcher and new-session-in-workspace in composer | feat/r6-09-new-session-workspace | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #307 | feat: R6-12 add composer context usage indicator and popover | feat/r6-12-context-ui | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #304 | fix: R6-03 clean bash/search/web/mcp tool cards per original bundle | feat/r6-03-bash-search-clean | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #302 | fix: R6-04 clean diff/plan/approval/question cards per original bundle | feat/r6-04-misc-cards-clean | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #300 | feat: R6-06 add SSE client and merge events with WS transport | feat/r6-06-sse-frontend | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #298 | fix: R6-02 strip raw arguments and show only original tool output | feat/r6-02-generic-clean | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #296 | feat: R6-07 group sidebar sessions by workspace per original bundle | feat/r6-07-sidebar-workspaces | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #294 | feat: R6-05 add SSE event stream endpoint bridging server events | feat/r6-05-sse-backend | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #292 | feat: R6-08 add workspace-grouped session data and create-in-workspace RPC | feat/r6-08-sidebar-data | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #291 | feat: R6-11 add context window usage computation and commands | feat/r6-11-context-usage | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #290 | fix: R6-01 render file write/edit cards as clean diffs per original bundle | feat/r6-01-write-diff | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #286 | test: R6-17 round-6 workspace, mode, context, SSE and tool card tests | feat/r6-17-tests | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #284 | feat: R6-10 add composer mode switch control per original bundle | feat/r6-10-mode-switch | merged | 2026-12-30 | — | 第六/七轮合并。 |
| #349 | chore: R8-16 register round-8 streaming/tool domains and update conventions | feat/r8-16-conventions | open | 2026-12-30 | — | Closes #349；audit-coverage 登记 S74–S89 并修复 slug 归属冲突，重生成 COVERAGE/INDEX，CHANGELOG 3.8.0，README/README-ZH 第八轮说明，package.json 3.8.0，tests/r8-conventions.test.ts 通过。 |
| #369 | fix: R8-24 unify tool card started format and add create copy button | feat/r8-24-fix-format | merged | 2026-12-31 | — | 第八轮合并。 |
| #367 | fix: R8-23 tool card Duration/Started meta and running group auto-expand | feat/r8-23-fix-duration | merged | 2026-12-31 | — | 第八轮合并。 |
| #365 | fix: R8-22 preserve session history message timing and tool metadata | feat/r8-22-fix-history | merged | 2026-12-31 | — | 第八轮合并。 |
| #363 | fix: R8-25 proxy /events and /sse in Vite dev server | feat/r8-25-fix-proxy | merged | 2026-12-31 | — | 第八轮合并。 |
| #361 | docs: R8-15 add round-8 visual QA for streaming diff and tool cards | feat/r8-15-qa | merged | 2026-12-31 | — | 第八轮合并。 |
| #359 | chore: R8-16 register round-8 streaming/tool domains and update conventions | feat/r8-16-conventions | merged | 2026-12-31 | — | 第八轮合并。 |
| #357 | perf: R8-13 smooth token rendering in message bubbles per frame | feat/r8-13-smooth-message | merged | 2026-12-31 | — | 第八轮合并。 |
| #356 | perf: R8-04 stream SSE tokens smoothly at upstream speed | feat/r8-04-sse-smooth | merged | 2026-12-31 | — | 第八轮合并。 |
| #354 | feat: R8-14 add round-8 streaming and tool card strings | feat/r8-14-i18n | merged | 2026-12-31 | — | 第八轮合并。 |
| #351 | feat: R8-19 add line diff and streaming diff helpers | feat/r8-19-line-diff | merged | 2026-12-31 | — | 第八轮合并。 |
| #348 | test: R8-05 streaming diff and smooth SSE contract tests | feat/r8-05-stream-tests | merged | 2026-12-31 | — | 第八轮合并。 |
| #371 | chore: R9-A-11 register round-9 domains S94-S96 and conventions test | feat/r9a-11-conventions | merged | 2026-12-30 | — | Closes #370；audit DOMAINS S94–S96，重生成 INDEX/COVERAGE，r9a-conventions 5 passed。 |
| #373 | R9-A-07: Align model provider form and add Refresh catalog model selection dialog | feat/r9a-07-model-providers | merged | 2026-12-30 | — | Closes #372；ModelCatalogDialog + catalogSelection + 表单对齐，r9a-model-providers tests。 |
| #375 | feat: R9-B-04 animate tool card and group disclosure panels | feat/r9b-04-animation | merged | 2026-12-30 | — | Closes #374；grid-template-rows 折叠动画。 |
| #377 | test: R9-B-10 verify B-domain i18n catalog coverage and source copy | feat/r9b-10-i18n | merged | 2026-12-30 | — | Closes #376；r9b-i18n tests 与文档 95-r9b-i18n-check。 |
| #380 | R9-C-02: 修复桌面端标题栏双击最大化/还原 (#378) | feat/r9c-02-titlebar | merged | 2026-12-30 | — | Closes #378；标题栏拖拽区 dblclick 切换最大化/还原，r9c-titlebar tests。 |
| #381 | R9-B-11 docs: 第九轮 B 域 S95 文档、模块 README 与 CHANGELOG 3.9.0 | feat/r9b-11-docs | merged | 2026-12-30 | — | Closes #379；docs 95、模块 README、CHANGELOG 3.9.0、r9b-conventions。 |
| #383 | test: R9-D-02 round9 global regression baseline and contract inventory | feat/r9d-02-regression | merged | 2026-12-30 | — | Closes #382；docs/qa/round9/regression.md 与 r9d-regression tests。 |
| #385 | R9-A-06: 后端设备码默认流程与浏览器 OAuth redirect_uri 配置/错误映射 | feat/r9a-06-oauth-backend | merged | 2026-12-30 | — | Closes #384；设备码无 redirect_uri、redirect_uri 配置与错误映射。 |
| #388 | feat: R9-A-09 conversation status bar (context ring popover, model menu, clean copy) | feat/r9a-09-status-bar | merged | 2026-12-30 | — | Closes #386；状态栏圆环/模型菜单与 useComposerModels 刷新。 |
| #389 | feat: R9-B-03 directory tree for list tools and Create card +N | feat/r9b-03-dirtree | merged | 2026-12-30 | — | Closes #387；DirectoryTree 与 Create +N。 |
| #392 | docs: R9-A-01 登录/设备码重做设计规范 | feat/r9a-01-design | merged | 2026-12-30 | — | Closes #390；docs 94-login-redesign。 |
| #393 | fix(R9-A-08): 设置侧栏图标间距与行节奏统一 | feat/r9a-08-settings-sidebar | merged | 2026-12-30 | — | Closes #391；设置侧栏行节奏与图标归一化。 |
| #395 | R9-B-01: guard conversation scroll and restore bottom status row | feat/r9b-01-scroll | merged | 2026-12-30 | — | Closes #394；useConversationScroll 与 ChatDetailPage 底栏。 |
| #397 | docs: R9-A-02 login redesign visual review (layout/asset/class audit) | feat/r9a-02-review | merged | 2026-12-30 | — | Closes #396；docs 94-login-review-1。 |
| #399 | feat: R9-B-05 composer mention trigger, Library menu and file type icons | feat/r9b-05-mentions | merged | 2026-12-30 | — | Closes #398；@ 触发、LibraryMenu 与 fileTypeIcons。 |
| #401 | R9-A-10: i18n catalog 同步（A/B 域第九轮文案） | feat/r9a-10-i18n | merged | 2026-12-30 | — | Closes #400；catalog 与 en/zh-CN 登记本轮文案。 |
| #404 | test: R9-B-12 B-domain integration contracts and round-9 QA checklist | feat/r9b-12-qa | merged | 2026-12-30 | — | Closes #402；r9b-integration 与 docs/qa/round9/README.md。 |
| #406 | fix: R9-B-09 preserve files pane scroll and fix session list detail labels | feat/r9b-09-chats-workspaces | merged | 2026-12-30 | — | Closes #403；会话列表/工作区文件面板滚动与展示。 |
| #408 | test: R9-D-01 verify model catalog dialog and status bar contracts | feat/r9d-01-provider | merged | 2026-12-30 | — | Closes #405；r9d-provider-checks 与 docs 97-r9d-verification。 |
| #410 | docs: R9-A-03 login interaction/a11y review and final decisions | feat/r9a-03-review | merged | 2026-12-30 | — | Closes #407；docs 94-login-review-2。 |
| #412 | fix: R9-B-02 conversation row fidelity, copy, blank lines and icon sizes | feat/r9b-02-rows | merged | 2026-12-30 | — | Closes #409；唯一复制按钮/时间、空行归一、Thought for Ns、图标 ≥14。 |
| #413 | R9-A-05: 登录页默认 device code 流程与次要路径 | feat/r9a-05-login-flow | merged | 2026-12-30 | — | Closes #411；SignInPage 默认设备码主 CTA 与 Other sign-in options。 |
| #415 | feat: R9-B-08 restore diff card headers and DiffStat stats | feat/r9b-08-diff-tools | merged | 2026-12-30 | — | Closes #414；diff 卡片头 DiffStat 与单一复制/展开控件。 |
| #417 | feat: R9-A-04 登录与设备码视觉实现 A（品牌壳/波浪/Octocat/设备码三步） | feat/r9a-04-login-ui | merged | 2026-12-30 | — | Closes #416；AuthBrandShell/AuthWaveBackdrop/OctocatMark/设备码三步。 |
| #418 | R9-B-01 integration: mount ConversationStatusBar in ChatDetailPage | feat/r9b-01-status-integrate | merged | 2026-12-30 | — | 集成 ConversationStatusBar 到 ChatDetailPage 底栏。 |
| #420 | feat: R9-B-06 restore composer UI with @ Library, chips and voice controls | feat/r9b-06-composer-ui | merged | 2026-12-30 | — | Closes #419；输入栏 @ Library、chips、麦克风与发送按钮。 |
| #422 | fix: R9-C-01 separate PR list search, state tabs and top action zones | feat/r9c-01-pr-tabs | merged | 2026-12-30 | — | Closes #421；PR 列表搜索/页签/顶部按钮分区不重叠。 |
| #424 | R9-A-05 follow-up: SignInPage 接入 AuthBrandShell 按态 title 与焦点目标 | feat/r9a-05-auth-shell | merged | 2026-12-30 | — | Closes #423；SignInPage 接入 AuthBrandShell。 |
| #425 | fix: R9-A-04 登录品牌壳对齐 review-2 裁决（pageTestId/subtitle/波浪去死类） | feat/r9a-04-login-ui | merged | 2026-12-30 | — | R9-A-04 follow-up；AuthBrandShell pageTestId 与 subtitle。 |
| #427 | test: R9-B-12 align integration assertions with merged B-domain implementations | feat/r9b-12-qa | merged | 2026-12-30 | — | R9-B-12 follow-up；集成断言对齐已合并实现。 |
| #428 | R9-A-05 integration fix: AuthBrandShell pageTestId root + no subtitle | feat/r9a-05-shell-fix | open | 2026-12-30 | — | Closes #426；SignInPage 根 testid 走 pageTestId 并去掉 subtitle 依赖。 |
| #430 | docs: R9-D-03 record round-9 changes, issues, PRs and summary | feat/r9d-03-docs | open | 2026-12-30 | — | Closes #429；README/README-ZH、ISSUES/PR、docs 97-round9-summary（research+subsystems）。 |
| #574 | feat(shared): S01 swarm domain contracts | feat/s01-swarm-shared | merged | 2027-01-01 | — | Closes #572；shared/src/domain/swarm.ts 契约、命令/事件常量、buildSwarmGraph。 |
| #576 | feat(swarm): S04 subagent swarm tools for the main agent | feat/s04-swarm-tools | merged | 2027-01-01 | — | Closes #575；5 个 swarm 工具定义/执行器，引擎 resultPayload 保留 metadata。 |
| #578 | S11: /swarm i18n catalog group and tests | feat/s11-swarm-i18n | merged | 2027-01-01 | — | Closes #577；catalog.swarm 分组与 s11 i18n 测试。 |
| #580 | S14: swarm 子系统文档登记 | feat/s14-swarm-docs | merged | 2027-01-01 | — | Closes #579；docs 102/103、DOMAINS S102、CHANGELOG 3.13.0、README Swarm 模式。 |
| #582 | feat(s02): backend swarm store and lifecycle manager | feat/s02-swarm-store | merged | 2027-01-01 | — | Closes #581；store/manager、syncSwarmStatus、队列 flush。 |
| #584 | feat(s09): swarm graph layout and SVG visualization | feat/s09-swarm-graph | merged | 2027-01-01 | — | Closes #583；SwarmGraph 布局/SVG/缩放与图例。 |
| #586 | feat(swarm): S05 bridge session events to swarm messages and parent reports | feat/s05-swarm-bridge | merged | 2027-01-01 | — | Closes #585；bridge 事件桥接、父代理汇报、完成时 flush。 |
| #588 | S06: /swarm 与 /swarm-stop 斜杠命令 | feat/s06-swarm-slash | merged | 2027-01-01 | — | Closes #587；SLASH_COMMANDS、parseSwarmCommand、MessageComposer 提交。 |
| #590 | feat(s03): swarm RPC commands and broadcasts | feat/s03-swarm-commands | merged | 2027-01-01 | — | Closes #589；9 个 RPC 命令、runtime、swarm 工具接线与广播。 |
| #592 | feat(swarm): render swarm tool cards in conversation timeline | feat/s12-swarm-toolcards | merged | 2027-01-01 | — | Closes #591；SwarmTools 五类卡片、文本结果解析 View sub-agent。 |
| #594 | feat(swarm): SwarmPanel agent list and per-agent chat view (S08) | feat/s08-swarm-panel | merged | 2027-01-01 | — | Closes #593；SwarmPanel/SwarmAgentList/SwarmAgentChat。 |
| #598 | feat(s20): swarm visual QA capture script and round19 report | feat/s20-swarm-visual | merged | 2027-01-01 | — | Closes #595；capture-swarm.mjs、docs/qa/round19/report.json 与截图。 |
| #599 | S10: wire /swarm into ChatDetailPage, RightPanel and SwarmDrawer | feat/s10-swarm-wire | merged | 2027-01-01 | — | Closes #596；/swarm 处理、SwarmDrawer、右侧 Swarm 页签、事件监听。 |
| #600 | feat(S18): swarm tools as MCP-style tool protocol (docs 103) | feat/s18-swarm-mcp | merged | 2027-01-01 | — | Closes #597；docs/research+subsystems 103。 |
| #602 | test(s15): swarm cross-module integration contracts and round19 manual QA checklist | feat/s15-swarm-integration | merged | 2027-01-01 | — | Closes #601；tests/s15-swarm-integration.test.ts。 |
| #604 | feat(s13): swarm subagent sessions in sidebar + View in swarm | feat/s13-swarm-sidebar | merged | 2027-01-01 | — | Closes #603；侧栏子代理嵌套、SessionRow 缩进、右键 View in swarm。 |
| #606 | docs(swarm): unify features/swarm README from S14 | feat/s09-swarm-readme-unified | merged | 2027-01-01 | — | Closes #605；统一 frontend/src/features/swarm/README.md。 |
| #608 | test(swarm): S17 end-to-end swarm flow with fake LLM tool calls | feat/s17-swarm-e2e | merged | 2027-01-01 | — | Closes #607；tests/s17-swarm-e2e.test.ts。 |
| #610 | docs(s16): round19 /swarm review report and live probe | feat/s16-swarm-review | merged | 2027-01-01 | — | Closes #609；docs/qa/round19/review.md、live-probe.mjs 与探针报告/截图。 |
| #661 | feat(sidebar): drop Swarm panel tab, open sub-agent chat from menu and tree | feat/sw6-w9 | open | 2027-01-02 | — | Closes #658；RightPanel/SessionWorkspaceTree/SessionContextMenu 子代理直达入口与测试。 |
| #681 | feat(ui): remove status bar Stop, show Retry only on connection errors | feat/ui-status-retry | merged | 2027-01-02 | 85 | Closes #682；新增 `connectionError.ts`（`isConnectionError`）；`ConversationStatusBar` 移除 Stop；时间线/错误行/发送错误仅在连接异常显示 Retry；`tests/round18-remove-retry.test.ts`、`tests/r9a-status-bar.test.ts`。 |
| #683 | feat(sessions): remove tool round cap, persist mode prefs, revertible files + session_revert_files | feat/backend-contract | merged | 2027-01-02 | 85 | Closes #684；引擎移除 `MAX_TOOL_ROUNDS`；`session_set_preferences`/`update_session` 保存 model/effort/context/mode；`session_edit_message` 返回 `revertible_files` 并暂存 `sessions:pending-revert`；新增 `session_revert_files`；`tests/sw4-swarm-errors.test.ts`、`tests/s18-swarm-mcp-docs.test.ts`、`tests/round18-edit-backend.test.ts`、`tests/round10-session-prefs.test.ts`。 |
| #686 | feat(conversation): T4 user message attachments rendering and text segment settling | feat/message-stream-attachments | merged | 2027-01-02 | 85 | Closes #685；`chatEvents.ts` 附件规范化与分段/结算修复；`MessageBubble` 渲染附件；`tests/sw7-message-attachments.test.ts`；frontend tsc 干净。 |
| #687 | test(edit): align R18 edit-message page assertions with inline edit + RevertCodeFilesDialog | feat/backend-contract-edit-flow | merged | 2027-01-02 | 85 | 无独立 issue（ISSUES 占位行）；`tests/round18-edit-message.test.ts` 对齐 T2 页面流程（无 `EditMessageDialog`，有 `RevertCodeFilesDialog`）。 |
| #688 | feat(frontend): T2 session preference persistence, inline edit revert dialog, connection-only retry | feat/frontend-page-prefs | merged | 2027-01-02 | 85 | Closes #689；`ChatDetailPage` 持久化并恢复模型/模式/effort/context；inline 编辑；`RevertCodeFilesDialog`；`sessionStore` 支持 `modelId`/`mode`、返回 `revertibleFiles`、新增 `revertFiles`；`tests/round18-edit-ui.test.ts`、`tests/round10-session-prefs.test.ts`。 |
