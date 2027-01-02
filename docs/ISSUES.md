# Issues Log

Tracked reconstruction issues. When GitHub access (`gh`) is unavailable, entries record local commit hashes and
stay in `open` status until pushed.

## Format

- `#`: GitHub issue number (`gh issue create`), or `local:<commit>` when `gh` is unavailable.
- `Status`: `open` | `fixed` | `closed`.
- `Priority`: `P0` | `P1` | `P2` | `P3`.
- `Created`: `YYYY-MM-DD` (absolute date).
- `Notes`: scope, files touched, fix/verification summary and PR link.
- One row per issue; append new rows at the bottom, keep the header table intact.

| # | Title | Status | Priority | Created | Notes |
|---|---|---|---|---|---|
| #1 | T02: 将 30 个哈希 CSS 重命名为可读领域名并同步引用 | closed | P1 | 2026-12-29 | 全部 30 个哈希 CSS `git mv` 为领域名，index.css 顺序不变，无旧名残留。PR #2。 |
| #3 | fix: T01 OnboardingWaveCanvas CSS variable color resolution | closed | P0 | 2026-12-29 | 探针 div 解析 `--true-color-*` 为 rgb + 主题属性监听重绘，19 个单测通过，消除 addColorStop 报错。PR #4。 |
| #5 | T04: Get Started 独立路由页面与入口 | closed | P0 | 2026-12-29 | 新增 `/get-started` 页面与 features/getStarted，文案逐字来自 HomeView/UnifiedProjectOnboarding，docs 42。PR #6。 |
| #7 | T03: CSS 校验工具与 CSS-REWRITE 文档同步重命名映射 | closed | P1 | 2026-12-29 | css-verify.mjs 增加旧→新映射，CSS-REWRITE.md 更新，tests/css-verify.test.ts 11 passed。PR #9。 |
| #8 | T07: S03 CSS/字体/媒体与 UI 基础件核对 | closed | P1 | 2026-12-29 | 资源 URL 核验 0 缺失，补齐 invertocat-wave .glb，CSS 文档换新名。PR #10。 |
| #11 | T21: S17 file viewers/editors aligned with bundle | closed | P1 | 2026-12-29 | CodeFileViewer / FileViewBanner / MarkdownFileEditor 对齐原版 DOM 与文案。PR #12。 |
| #13 | T26: S25 browser preview/media + S26 markdown/charts bundle alignment | closed | P1 | 2026-12-29 | BrowserPanel/ImagePreview 对齐，移除自创标签条，docs 25/26 更新。PR #18。 |
| #14 | T20: S16 仓库与代码浏览对照 bundle 核对与补齐 | closed | P1 | 2026-12-29 | RepositoryHeader/CodeView/FilePreview/Commits/RepoPicker 对齐 bundle。PR #17。 |
| #15 | T22: align canvas host and workflow/cloud/software-factory/takeoff views with bundle | closed | P1 | 2026-12-29 | Canvas 文案/图标规则、/templates 模板画廊、WorkflowDialog 预设对齐。PR #23。 |
| #16 | T23: Align extensions/MCP/skills/connectors with bundle | closed | P1 | 2026-12-29 | Customize header/三标签/筛选/McpServerDialog 对齐。PR #20。 |
| #19 | T19: S15 Issues/My Work/Inbox 对照 bundle 核对 | closed | P1 | 2026-12-29 | MyWorkDetailPane、data-testid、空态文案与命令面记录。PR #24。 |
| #21 | T05: S01 核心入口与壳层核对与补齐 | closed | P1 | 2026-12-29 | Sidebar 渐隐变量/滚动遮罩、默认隐藏项、Get started 入口。PR #26。 |
| #22 | T29: 对齐 S32 活动/安全/脉冲 + S33 GitHub 数据 + S34 办公画布 + S35 空间小组件 | closed | P1 | 2026-12-29 | Security/Pulse 重命名与重置、GistsCanvas 自动保存、Office 图标路径修复。PR #30。 |
| #25 | T06: S02 routing, navigation and command palette match bundle | closed | P1 | 2026-12-29 | F6 导航、navigation.get-started、快捷键双阶段、CommandPalette 对齐。PR #28。 |
| #27 | T09: S05 state layer and hooks alignment with bundle | closed | P1 | 2026-12-29 | store 持久化/水合 API、主题属性写入、uiStore 行为对齐。PR #31。 |
| #29 | T18: S14 Pull Requests 对照 bundle 核对 | closed | P1 | 2026-12-29 | 检查标签/阻塞文案/空态/ReviewComposer 对齐。PR #32。 |
| #33 | T16: S12 终端与右侧面板对照 bundle 核对 | closed | P1 | 2026-12-29 | TerminalPane 状态文案/字体回退、RightPanel 可访问性与缩放对齐。PR #35。 |
| #34 | T12: S08 会话列表/Grid/会话 RPC 对照 bundle 补齐 | closed | P1 | 2026-12-29 | 新增 resume/set_mode/remove 命令与事件，Grid 焦点逻辑，已读/标题事件形状。PR #36。 |
| #37 | T17 S13 Git/Diff 视图核对 | closed | P1 | 2026-12-29 | DiffSurface/DiffViewer/DiffFileHeader/DiffFileList 对齐。PR #38。 |
| #39 | T25: S23 首页/最近/搜索 + S24 年度回顾/产品更新/诊断/Dashboard 对照 bundle 核对与补齐 | closed | P1 | 2026-12-29 | Home checklist toast、Recent 空态、YearInReview 文案、诊断与 Dashboard 菜单/确认框。PR #41。 |
| #40 | T08: Align WS flat protocol with original bundle | closed | P1 | 2026-12-29 | 响应加 type:"command_result"、server_hello、requester_id、线性退避、命令清单 855 条。PR #42。 |
| #43 | T24: align voice, dispatch and notifications with bundle | closed | P1 | 2026-12-29 | Voice/Dispatch/toast 弹层对齐 bundle。PR #44。 |
| #45 | T30: S36–S40 原生/测试/Mock/文档审计/视觉 QA + 仓库约定收尾 | closed | P2 | 2026-12-29 | UI kit / window / native 收尾；audit-coverage 登记 S41/S42；README 路径修正；LF 修复。PR #46。 |
| #47 | T15: S11 align workspaces, workspace picker and RPC with bundle | closed | P1 | 2026-12-29 | WorkspaceView/Header/HoverPreview/WorkspacesPage/workspacePicker 与 RPC 对齐。PR #48。 |
| #49 | T11: S07 登录/引导/账户对照 bundle 核对 | closed | P1 | 2026-12-29 | 设备码流程、AccountDeviceCodeView 状态机、OnboardingPage 步骤文案对齐。PR #50。 |
| #51 | T28: 对齐后端核心、命令面与会话流式引擎（S29–S31） | closed | P1 | 2026-12-29 | get_websocket_info、session.error/delta/tool 事件语义、文档 29–31。PR #52。 |
| #53 | T13: S09 conversation timeline alignment with original bundle | closed | P1 | 2026-12-29 | 空态轮播提示、MessageBubble/ThoughtRow/ToolCallRow/ModelChangeRow 对齐。PR #54。 |
| #55 | T14: S10 Composer/NewSession 对照 bundle 核对与补齐 | closed | P1 | 2026-12-29 | home-glass 外壳、输入行 grid、footer、环境默认 Computer、文案对齐。PR #56。 |
| #57 | T27: align i18n, flags/telemetry/experiments and LLM providers with bundle | closed | P1 | 2026-12-29 | i18n catalog 513 条、实验页属性、LLM provider 文案与 docs 41。PR #58。 |
| #59 | T10: 设置与偏好（S06）对照原版核对与补齐 | closed | P1 | 2026-12-29 | SETTINGS_TABS 补齐排序、主题属性与 first-paint schema、zoom 范围、文案与 id 对齐。PR #60。 |
| #70 | R2-30: 仓库约定与文档登记收尾（S43–S47 登记、ISSUES/PR、CHANGELOG、README） | closed | P2 | 2026-12-29 | audit-coverage DOMAINS 登记 S43–S47 并重生成 INDEX/COVERAGE；CHANGELOG [3.2.0]；README/README-ZH 补 /sign-in /onboarding /get-started、云端页面与 CLOUD_API_BASE；package.json 3.2.0；LICENSE/AGENTS.md/CLAUDE.md 核对。PR #72。 |
| #61 | R2-01 fix: render composer menus outside the input bar | closed | P0 | 2026-12-29 | ComposerMenu 改 createPortal + fixed 锚点定位，向上展开不遮挡输入栏。PR #62。 |
| #63 | R2-09 add cloud auth and cloud data shared contracts | closed | P0 | 2026-12-29 | shared/domain/cloud.ts 19 条 cloud_* 命令与类型；6ac4697 适配 https + myapp://auth/callback + state。PR #64。 |
| #65 | R2-08 keep home focused and link to standalone onboarding/sign-in | closed | P1 | 2026-12-29 | 首页精简，入口链接到 /onboarding 与 /sign-in。PR #66。 |
| #67 | R2-26 add auth pages tests and smoke script | closed | P2 | 2026-12-29 | 路由/页面契约测试与 smoke-auth.mjs。PR #68。 |
| #69 | R2-12 add browser cloud login flow and myapp deep-link handling | closed | P0 | 2026-12-29 | CloudBrowserLogin、deepLink、cloudAuthStore；6974e80 适配 /auth/callback 与 state。PR #73。 |
| #71 | R2-04 adopt styled Select across settings and model providers | closed | P1 | 2026-12-29 | Active model 等改用 @/components/ui/Select。PR #74。 |
| #75 | R2-05 add standalone sign-in page | closed | P0 | 2026-12-29 | 独立 /sign-in 页面（设备码/企业/浏览器云端登录）。PR #76。 |
| #77 | R2-13 add kcool.work dev fake server and cloud auth flow tests | closed | P1 | 2026-12-29 | fake 服务器 + smoke-cloud 14 checks；67a6eb3 适配 /auth/callback、state、form。PR #78。 |
| #79 | R2-10 add cloud OAuth client for kcool.work | closed | P0 | 2026-12-29 | 后端 cloud client/store/browser/deepLink；d37f6d1 适配 form-urlencoded、state、单实例深链。PR #80。 |
| #81 | R2-29 add account menu and cloud account section components | closed | P2 | 2026-12-29 | features/accountMenu 组件，协调者修正为 cloudStore 模块级 action 调用。PR #82。 |
| #83 | R2-07 register sign-in, onboarding and cloud routes with shell entries | closed | P0 | 2026-12-29 | 路由常量/壳层入口/OnboardingEntryRedirect 挂载。PR #87。 |
| #84 | R2-24 add cloud deeplink and store tests | closed | P2 | 2026-12-29 | 深链/store 单测；420b480 适配 callback+state 契约。PR #89。 |
| #85 | R2-23 add cloud UI research and subsystem docs | closed | P2 | 2026-12-29 | docs 44 云端界面文档。PR #86。 |
| #88 | R2-03 add GitHub-style Select and use it in SettingsSelect | closed | P0 | 2026-12-29 | 自定义 Select（portal/键盘/ARIA/Primer 样式），SettingsSelect 委托。PR #92。 |
| #90 | R2-14 add cloud store and shared cloud UI components | closed | P0 | 2026-12-29 | cloudStore + CloudConnectionGate 等；e737334 支持 completeAuth(ticket, state?)。PR #91。 |
| #93 | R2-19 complete cloud project shell UI | closed | P1 | 2026-12-29 | ProjectShellView 头部/标签/空态与门禁。PR #94。 |
| #95 | R2-22 add backend cloud data store and proxy | closed | P1 | 2026-12-29 | backend/src/cloudData SQLite CRUD + kcool.work 代理与降级。PR #98。 |
| #96 | R2-18 complete Dreaming cloud UI | closed | P1 | 2026-12-29 | DreamRunView 列表/详情/启动。PR #100。 |
| #97 | R2-15 complete cloud projects UI | closed | P1 | 2026-12-29 | CloudProjectsView 列表/搜索/创建弹窗。PR #101。 |
| #99 | R2-17 complete Takeoff cloud project UI | closed | P1 | 2026-12-29 | Takeoff 列表/详情/阶段清单。PR #102。 |
| #103 | R2-21 complete workflows page with cloud connection gate | closed | P1 | 2026-12-29 | WorkflowsPage 接 CloudConnectionGate 与云端工作流。PR #105。 |
| #104 | R2-06 restore standalone onboarding flow | closed | P0 | 2026-12-29 | /onboarding 完整步骤、OnboardingEntryRedirect、?reset=1。PR #106。 |
| #107 | R2-20 complete software factories cloud UI | closed | P1 | 2026-12-29 | 工厂卡片/弹窗/详情视图。PR #109。 |
| #108 | R2-28 add composer menu and select control tests | closed | P2 | 2026-12-29 | 弹层定位与 Select 纯函数测试 42 passed。PR #110。 |
| #111 | R2-11 add backend cloud auth and cloud data commands | closed | P0 | 2026-12-29 | 19 条云命令；bf12e91 加 state 校验、form-urlencoded、深链自动完成。PR #112。 |
| #113 | R2-02 make settings dialog scrollable with auto-hiding scrollbar | closed | P0 | 2026-12-29 | 设置弹窗滚轮分发与按需滚动条。PR #114。 |
| #115 | R2-16 complete cloud workflow run UI | closed | P1 | 2026-12-29 | CloudWorkflowView 运行历史/时间线/日志。PR #116。 |
| #117 | R2-27 round-2 visual QA checklist and screenshots | closed | P2 | 2026-12-29 | 18 张截图与 QA 清单。PR #118。 |
| #119 | R2-25 add sign-in, onboarding and cloud UI i18n strings | closed | P2 | 2026-12-29 | catalog 690 条，删除旧 SignIn 键。PR #120。 |
| #135 | R3-19: 仓库约定与文档登记收尾（S48–S52、CHANGELOG 3.3.0、README OAuth 配置） | closed | P2 | 2026-12-30 | audit-coverage DOMAINS 登记 S48–S53，重生成 COVERAGE/INDEX；CHANGELOG [3.3.0]；README/README-ZH 补 OAuth 配置（.env，无硬编码凭据）；package.json 3.3.0；LICENSE/AGENTS.md/CLAUDE.md 核对。PR #138。 |
| #121 | R3-01 centralize GitHub OAuth config and status command | closed | P0 | 2026-12-30 | oauthConfig（env > settings，不暴露 secret）、github_oauth_config、logout 清理 oauthFlow；17 tests。PR #125。 |
| #122 | R3-08 add native folder picker backend command | closed | P0 | 2026-12-30 | pick_local_folder：Windows PowerShell FolderBrowserDialog、macOS osascript、Linux zenity/kdialog；16 tests。PR #123。 |
| #124 | R3-03 add login route guard requiring sign-in before chat | closed | P0 | 2026-12-30 | RequireAuth + SignInGate，非 /sign-in、/onboarding 路由受保护重定向 /sign-in；10 tests。PR #126。 |
| #127 | R3-02 remove hardcoded OAuth client display from GitHub settings | closed | P0 | 2026-12-30 | 设置页显示 github_oauth_config 只读状态，自定义覆盖默认折叠。PR #129。 |
| #128 | R3-06 add auth state helpers to account store | closed | P1 | 2026-12-30 | activeAccount/authRequired/selectAuthState/signOutAll/OAuth 封装；12 tests。PR #130。 |
| #131 | R3-09 use native folder picker for Open folder | closed | P1 | 2026-12-30 | pickLocalFolder + useFolderPicker 回退目录浏览。PR #133；后续文档 PR #161。 |
| #132 | R3-05 make browser GitHub OAuth the primary sign-in flow | closed | P0 | 2026-12-30 | 独立登录页以 GitHubBrowserLogin 为主，设备码/企业/云登录折叠。PR #137。 |
| #134 | R3-14 add login gate and OAuth config tests | closed | P2 | 2026-12-30 | login-gate-flow 测试与 smoke-login-gate.mjs。PR #136。 |
| #139 | R3-07 connect sign-in, onboarding and app entry flow | closed | P0 | 2026-12-30 | 登录→引导→对话衔接，移除误导守卫。PR #141。 |
| #140 | R3-04 gate shell UI behind GitHub sign-in state | closed | P0 | 2026-12-30 | AppShell 未登录短路修复为交由 RequireAuth 重定向（PR #163）。PR #142。 |
| #143 | R3-12 fix pull requests heading overlapping icon | closed | P1 | 2026-12-30 | 预留 --content-leading-inset，标题/flex 可换行。PR #144。 |
| #145 | R3-20 fake GitHub OAuth server and end-to-end flow tests | closed | P2 | 2026-12-30 | dev-github-fake + smoke-github-oauth（8 checks）+ flow 11 tests。PR #146。 |
| #147 | R3-17 document OAuth login design, gate and folder picker | closed | P2 | 2026-12-30 | 50-login-design/51-folder-picker 文档。PR #149。 |
| #151 | R3-16 unify cloud auth entry with GitHub OAuth sign-in | closed | P1 | 2026-12-30 | CloudBrowserLogin 降级为 Cloud sync 次要能力。PR #153。 |
| #152 | R3-10 build workspace picker dialog for new sessions | closed | P1 | 2026-12-30 | WorkspacePickerDialog/Panel 接入原生 pick_local_folder。PR #154、#156。 |
| #157 | R3-11 make composer menus visible and wire New session picker | closed | P0 | 2026-12-30 | 修复 footer overflow-hidden 裁剪导致菜单只剩阴影；New session 菜单 + Open folder + WorkspacePickerDialog。PR #159。 |
| #158 | R3-15 add round-3 UI regression tests | closed | P2 | 2026-12-30 | composer-menu-v3/workspace-picker 23 tests。PR #160。 |
| #148 | R3-13 add round-3 auth gate, OAuth and folder picker i18n strings | closed | P2 | 2026-12-30 | 第三轮英文文案键。PR #150。 |
| #164 | R3-18 round-3 visual QA checklist and screenshots | closed | P2 | 2026-12-30 | 12 张截图；未登录 / /new /settings 均跳转 /sign-in、设置无硬编码 ID、/pulls 无重叠、New session 菜单可见、Open folder 调 pick_local_folder；console 0 错误。PR #165。 |
| #168 | R4-30: 仓库约定与文档登记（CHANGELOG 3.4.0、OAuth 默认凭据说明、S54/S55 登记） | closed | P2 | 2026-12-30 | audit-coverage DOMAINS 登记 S54 conversation-ui / S55 visual-qa-round4，兼容 53-conversation-ui.md 与 54-conv-*.md；CHANGELOG [3.4.0]；README/README-ZH 更新内置默认 GitHub OAuth App 说明与安全提示、对话区组件清单；package.json 3.4.0；重生成 COVERAGE/INDEX；LICENSE/AGENTS.md/CLAUDE.md 核对。PR #171。 |
| #166 | R4-01: 内置默认 GitHub OAuth App 凭据（环境变量可覆盖） | closed | P0 | 2026-12-30 | oauthConfig 内置默认 Client ID/Secret，优先级 env > settings > builtin，`github_oauth_config` 不返回凭据值；更新测试、smoke 与 docs 49-oauth-login。PR #167。 |
| #169 | R4-19: 对话工具卡片注册表与统一导出 | closed | P1 | 2026-12-30 | 工具卡片注册表与统一导出。PR #170。 |
| #172 | R4-25: conversation component and tool card regression tests | closed | P2 | 2026-12-30 | 对话组件与工具卡片回归测试。PR #173。 |
| #174 | R4-07: restore read/write/edit/delete file tool cards | closed | P1 | 2026-12-30 | ReadFile/WriteFile/EditFile/DeleteFile 工具卡片。PR #175。 |
| #176 | R4-12 restore model change and system error rows | closed | P1 | 2026-12-30 | 模型切换行与系统错误行。PR #177。 |
| #178 | R4-21: 还原对话状态栏与用量摘要 | closed | P1 | 2026-12-30 | ConversationStatusBar 与 UsageSummary，docs 54-conv-status。PR #180。 |
| #179 | R4-05 restore reasoning/thinking blocks (ThoughtRow / ReasoningBlock) | closed | P1 | 2026-12-30 | ThoughtRow / ReasoningBlock 思考块。PR #181。 |
| #182 | R4-08: restore bash/terminal tool card | closed | P1 | 2026-12-30 | Bash/终端工具卡片。PR #184。 |
| #183 | R4-16: restore tool approval card and permission prompt | closed | P1 | 2026-12-30 | 工具审批卡片与权限提示。PR #186。 |
| #185 | R4-06 还原工具调用行分发器（ToolCallRow）并接入工具注册表 | closed | P1 | 2026-12-30 | ToolCallRow 分发器接入工具注册表。PR #189。 |
| #187 | R4-18: 扩展对话数据模型、事件 ingest 与格式化纯函数 | closed | P1 | 2026-12-30 | 对话类型、事件 ingest 与格式化纯函数。PR #188。 |
| #190 | R4-02: 完整调研原版对话区组件并产出还原清单 | closed | P2 | 2026-12-30 | 原版对话区组件调研清单。PR #192。 |
| #191 | R4-17: expand conversation and tool icons | closed | P2 | 2026-12-30 | 对话与工具图标扩展。PR #193。 |
| #194 | R4-15: restore plan/todo tool card | closed | P1 | 2026-12-30 | Plan/Todo 工具卡片，docs 54-conv-todo-plan。PR #196。 |
| #195 | R4-04: 还原消息气泡呈现与悬停操作行 | closed | P1 | 2026-12-30 | MessageBubble 与悬停操作行。PR #198。 |
| #197 | R4-20: 对话内文件预览与打开文件 hook | closed | P1 | 2026-12-30 | 文件预览与 open-file hook。PR #199。 |
| #200 | R4-29: restore message actions row and clipboard hook | closed | P1 | 2026-12-30 | 消息操作行与剪贴板 hook。PR #202。 |
| #201 | R4-03: 还原对话时间线主容器、加载行与加载指示 | closed | P1 | 2026-12-30 | 时间线容器、工具调用分组、空态提示与加载组件，docs 54-conv-timeline。PR #203。 |
| #204 | R4-14: 还原消息附件与资源引用芯片 | closed | P1 | 2026-12-30 | 消息附件与资源引用芯片。PR #206。 |
| #205 | R4-24: restore chat detail page and conversation empty state | closed | P1 | 2026-12-30 | 对话详情页与空态。PR #207。 |
| #208 | R4-09: restore search and web tool cards | closed | P1 | 2026-12-30 | 搜索与 Web 工具卡片，docs 54-conv-tool-search。PR #209。 |
| #211 | R4-23 还原对话错误行与重试状态（ConversationErrorRow） | closed | P1 | 2026-12-30 | ConversationErrorRow 与重试状态。PR #212。 |
| #210 | R4-13: 还原对话内 Markdown 渲染（MarkdownLite） | closed | P1 | 2026-12-30 | MarkdownLite 流式渲染。PR #213。 |
| #214 | R4-28 对齐会话事件：reasoning、工具生命周期、plan/todo 更新 | closed | P1 | 2026-12-30 | 后端 session_event 对齐 reasoning、工具生命周期与 plan/todo 更新。PR #215。 |
| #216 | R4-26 round-4 visual QA for conversation components | closed | P2 | 2026-12-30 | docs/qa/round4 核对清单与截图，docs 55。PR #219。 |
| #217 | R4-27: conversation and tool card i18n strings | closed | P2 | 2026-12-30 | 对话与工具卡片 i18n 文案。PR #220。 |
| #218 | R4-10: restore MCP tool card and elicitation dialog | closed | P1 | 2026-12-30 | MCP 工具卡片与 elicitation 交互，docs 54-conv-tool-mcp。PR #221。 |
| #222 | feat: R4-22 restore question/ask-user tool card | closed | P1 | 2026-12-30 | ask_user 提问工具卡片。PR #223。 |
| #224 | R4-11: restore diff and file changes tool cards | closed | P1 | 2026-12-30 | diff 与文件变更卡片，docs 54-conv-tool-diff。PR #225。 |
| #232 | R5-20: 第五轮文档登记收尾（S56–S58、CHANGELOG 3.5.0、桌面端/对话工具说明） | closed | P2 | 2026-12-30 | audit-coverage DOMAINS 登记 S56/S57/S58，重生成 COVERAGE/INDEX；CHANGELOG [3.5.0]；README/README-ZH 更新默认桌面端启动、--web 网页模式与桌面构建说明；LICENSE/AGENTS.md/CLAUDE.md 核对。PR #233。 |
| #234 | R5-16 桌面默认开发启动 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #236 | R5-09 会话布局 composer 不遮挡 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #237 | R5-15 桌面构建配置 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #240 | R5-10 斜杠命令数据还原 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #244 | R5-17 契约测试 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #246 | R5-06 搜索/Web 卡片 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #248 | R5-12 Markdown 视觉对齐 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #249 | R5-18 第五轮 i18n | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #251 | R5-02 工具卡片外壳 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #254 | R5-04 写/编辑/删除卡片 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #256 | R5-05 Bash 卡片 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #258 | R5-03 View/list_dir 渲染 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #260 | R5-01 斜杠菜单修复 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #262 | R5-11 消息/思考视觉 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #264 | R5-13 CSS 审计 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #266 | R5-08 MCP/计划/审批/提问卡片 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #268 | R5-14 Electron 桌面壳 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #271 | R5-21 测试对齐 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #273 | R5-19 第五轮视觉 QA | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #275 | R5-24 list_dir 修复 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #277 | R5-22 斜杠菜单 shrink 修复 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #279 | R5-23 滚动/遮挡修复 | closed | P1 | 2026-12-30 | 第五轮合并。 |
| #281 | R6-19: 第六轮仓库约定与文档登记（S59–S65、CHANGELOG 3.6.0、README、ISSUES/PR） | open | P2 | 2026-12-30 | audit-coverage DOMAINS 登记 S59 sse / S60 sidebar-workspaces / S61 mode / S62 context / S63 full-audit / S64 visual-qa-round6 / S65 composer-controls（多文件按编号归入），重生成 COVERAGE/INDEX（S59–S65 未合并文档保留 missing）；CHANGELOG [3.6.0]；README/README-ZH 第六轮说明与默认桌面端/`--web` 启动；package.json 3.6.0；LICENSE/AGENTS.md/CLAUDE.md 核对。PR #282。 |
| #335 | R7-10: 第七轮仓库约定与文档登记（S66–S73、CHANGELOG 3.7.0、README、i18n 文案） | open | P2 | 2026-12-30 | audit-coverage DOMAINS 登记 S66 login-persist / S67 account-menu / S68 remove-projects+thinking / S69 tool-results / S70 composer-controls / S71 system-prompt / S72 desktop-default / S73 worktree-cleanup，文档扫描同 slug 多领域优先匹配编号；重生成 COVERAGE/INDEX（S66–S73 未合并文档保留 missing）；CHANGELOG [3.7.0]；README/README-ZH 第七轮变更（登录持久化/账户菜单/Projects 移除/思考与工具修复/Composer 控件/系统提示词/默认桌面端/cleanup-worktrees.mjs）；i18n catalog 1267→1295 条新增 loginPersist/accountMenu/composerControls/systemPrompt/worktree 与 conversation 3 条；tests/r7-conventions.test.ts 8 passed。PR #336。 |
| #349 | R8-16: 第八轮文档/约定收尾（CHANGELOG 3.8.0、S74–S89 登记、README、审计与测试） | open | P2 | 2026-12-30 | audit-coverage DOMAINS 登记 S74 streaming-tool-args/tool-stream-frontend/tool-stream-backend、S75 write-diff-live、S76 sse-smooth、S77 tool-groups、S78 tree-line、S79 view-card、S80 bash-card、S81 tool-code-view、S82 tool-card-shell/tool-shell、S83 tool-titles、S84 smooth-render/smooth-message、S85 visual-qa-round8、S86 original-tool-ui/original-research、S87 tool-disclosure/disclosure-state、S88 line-diff、S89 streaming-ui/stream-tests；修复文档扫描使同编号领域优先于旧 slug（56-* 不再被 S80/S82 抢走）；重生成 COVERAGE/INDEX（S74–S89 未合并文档保留 missing）；CHANGELOG [3.8.0]；README/README-ZH 第八轮变更；package.json 3.8.0；新增 tests/r8-conventions.test.ts。 |
| #368 | fix: R8-24 unify tool card started format and add create copy button | closed | P1 | 2026-12-31 | 第八轮合并（PR #369）。 |
| #366 | fix: R8-23 tool card Duration/Started meta and running group auto-expand | closed | P1 | 2026-12-31 | 第八轮合并（PR #367）。 |
| #364 | fix: R8-22 preserve session history message timing and tool metadata | closed | P1 | 2026-12-31 | 第八轮合并（PR #365）。 |
| #362 | fix: R8-25 proxy /events and /sse in Vite dev server | closed | P1 | 2026-12-31 | 第八轮合并（PR #363）。 |
| #360 | docs: R8-15 add round-8 visual QA for streaming diff and tool cards | closed | P1 | 2026-12-31 | 第八轮合并（PR #361）。 |
| #358 | chore: R8-16 register round-8 streaming/tool domains and update conventions | closed | P1 | 2026-12-31 | 第八轮合并（PR #359）。 |
| #356 | perf: R8-13 smooth token rendering in message bubbles per frame | closed | P1 | 2026-12-31 | 第八轮合并（PR #357）。 |
| #355 | perf: R8-04 stream SSE tokens smoothly at upstream speed | closed | P1 | 2026-12-31 | 第八轮合并（PR #356）。 |
| #353 | feat: R8-14 add round-8 streaming and tool card strings | closed | P1 | 2026-12-31 | 第八轮合并（PR #354）。 |
| #350 | feat: R8-19 add line diff and streaming diff helpers | closed | P1 | 2026-12-31 | 第八轮合并（PR #351）。 |
| #347 | test: R8-05 streaming diff and smooth SSE contract tests | closed | P1 | 2026-12-31 | 第八轮合并（PR #348）。 |
| #370 | R9-A-11 S94-S96 文档登记与约定审计 | closed | P2 | 2026-12-30 | audit-coverage DOMAINS 登记 S94（auth-ui-redesign / login-redesign / model-providers-ui / settings-sidebar / session-status-bar）、S95（r9b-conversation-composer）、S96（r9c-pr-titlebar），重生成 INDEX/COVERAGE；tests/r9a-conventions.test.ts 5 passed，r8/r7 conventions 同步修正。PR #371。 |
| #372 | R9-A-07: Align model provider form and add Refresh catalog model selection dialog | closed | P1 | 2026-12-30 | Add model provider 表单对齐（同高、间距 ≥12px、描述移出网格）+ ModelCatalogDialog（搜索、全选/全不选、默认全选、按原顺序写回、Cancel 不改）与 catalogSelection 纯函数；docs 94-model-providers。PR #373。 |
| #374 | R9-B-04: 工具卡片与分组展开/收起动画 | closed | P1 | 2026-12-30 | ToolCardShell / ToolCallGroup 使用 grid-template-rows 0fr↔1fr 过渡与 chevron 旋转，保留折叠持久化与运行组自动展开；tests/r9b-tool-disclosure-animation.test.ts。PR #375。 |
| #376 | R9-B-10: B-domain i18n catalog coverage check | open | P2 | 2026-12-30 | tests/r9b-i18n.test.ts 核对 B 域文案在 catalog 可检索且与源码一致，docs 95-r9b-i18n-check。PR #377。 |
| #378 | R9-C-02: 桌面端标题栏双击无法最大化/还原 | closed | P1 | 2026-12-30 | 自定义标题栏拖拽区 dblclick 经 preload/IPC copilot:window-toggle-maximize 切换最大化/还原，排除按钮目标，macOS 保持默认；tests/r9c-titlebar.test.ts。PR #380。 |
| #379 | R9-B-11 第九轮 B 域文档登记、DOMAINS 95、模块 README 与约定测试 | closed | P2 | 2026-12-30 | docs 95-r9b-conversation-composer（research/subsystems）、conversation/composer/chats/workspaces/diff 模块 README、CHANGELOG 3.9.0、tests/r9b-conventions.test.ts。PR #381。 |
| #382 | R9-D-02 round9 全局回归验证（基线） | open | P2 | 2026-12-30 | 全局 typecheck/vitest/css-verify/audit-coverage 基线结果写入 docs/qa/round9/regression.md，tests/r9d-regression.test.ts 契约核对。PR #383。 |
| #384 | R9-A-06: 后端设备码默认流程与浏览器 OAuth redirect_uri 配置/错误映射 | closed | P1 | 2026-12-30 | 设备码 start/poll 不发送 redirect_uri/client_secret；GITHUB_OAUTH_REDIRECT_URI / GITHUB_OAUTH_CALLBACK_PORT 与 github_oauth_redirect_uri_invalid 错误映射；docs 94-oauth-device。PR #385。 |
| #386 | R9-A-09: 会话状态栏重做（上下文圆环弹层 / 模型切换 / 正确文案） | closed | P1 | 2026-12-30 | ConversationStatusBar 上下文圆环弹层、模型切换菜单、去除 sessionId 与 /No model；useComposerModels resolveModelOption/describeModelLabel 与事件刷新；tests/r9a-status-bar.test.ts。PR #388。 |
| #387 | R9-B-03: 列表工具结果以目录树呈现 + Create 卡片头 DiffStat | closed | P1 | 2026-12-30 | 新增 DirectoryTree（扁平/路径/嵌套解析、折叠、18 行截断），ViewTool/ToolCallRow 列表结果改用目录树；WriteFileTool `Create <basename>` + `+N`。PR #389。 |
| #390 | R9-A-01 登录/设备码重做设计规范落盘 | closed | P2 | 2026-12-30 | 登录/设备码重做设计规范文档 94-login-redesign。PR #392。 |
| #391 | R9-A-08 设置侧栏图标间距与行节奏统一 | closed | P1 | 2026-12-30 | 设置侧栏行 h-8 gap-2、固定 size-4 图标槽、分组 mt-2 first:mt-0，图标归一化；tests/r9a-settings-sidebar.test.ts。PR #393。 |
| #394 | R9-B-01: guard conversation scroll and restore bottom status row | closed | P1 | 2026-12-30 | useConversationScroll（48px 阈值仅底部自动跟随、不跳顶、回到最新按钮）；ChatDetailPage 底栏接入 ConversationStatusBar（集成 PR #418）。PR #395。 |
| #396 | R9-A-02: 登录设计商讨 1 — 视觉/资产/布局评审 | open | P2 | 2026-12-30 | 登录页视觉/资产/布局评审文档 94-login-review-1。PR #397。 |
| #398 | R9-B-05: 输入栏 @ 文件触发修复与 Library 文件选择弹层/文件类型图标 | closed | P1 | 2026-12-30 | findComposerTrigger 修复、useMentionItems、LibraryMenu、fileTypeIcons（语言/文件类型 16px 图标）。PR #399。 |
| #400 | R9-A-10: i18n catalog 同步第九轮 A/B 域新增与沿用文案 | closed | P2 | 2026-12-30 | catalog.ts 与 en/zh-CN 登记本轮 A/B 文案，tests/r9a-i18n.test.ts、tests/r9b-i18n.test.ts。PR #401。 |
| #402 | R9-B-12: B 域跨模块集成契约测试与 round9 QA 清单 | closed | P2 | 2026-12-30 | tests/r9b-integration.test.ts 与 docs/qa/round9/README.md。PR #404。 |
| #403 | fix: R9-B-09 chats/workspace files pane scroll and display audit | closed | P1 | 2026-12-30 | 会话列表与工作区会话树/文件面板滚动与展示核对。PR #406。 |
| #405 | R9-D-01: verify model provider catalog dialog and conversation status bar contracts | open | P2 | 2026-12-30 | tests/r9d-provider-checks.test.ts 与 docs 97-r9d-verification。PR #408。 |
| #407 | R9-A-03 登录设计商讨 2：交互/流程/无障碍评审与最终决策 | closed | P2 | 2026-12-30 | 登录交互/流程/无障碍评审定稿 94-login-review-2。PR #410。 |
| #409 | R9-B-02: 对话行保真（唯一复制按钮、空行归一、Thought for Ns、图标尺寸） | closed | P1 | 2026-12-30 | 每条助手消息唯一复制按钮+时间戳、MarkdownLite 空行归一、Thought for Ns、图标尺寸常量 ≥14；tests/r9b-conversation-rows.test.ts。PR #412。 |
| #411 | R9-A-05: 登录页流程与次要路径实现 B（默认设备码） | closed | P1 | 2026-12-30 | SignInPage 主 CTA 默认设备码、Other sign-in options 收纳浏览器 OAuth/企业/云端登录、redirect_uri 错误提示与 Use device code instead；docs 94-auth-flow。PR #413。 |
| #414 | R9-B-08: 工具 diff 卡片与 DiffStat 还原（+93 统计、单一复制/展开控件） | closed | P1 | 2026-12-30 | DiffToolCard/FileChangesTool 头部 DiffStat +N/-N 与单一复制/展开控件，保留流式行 diff；tests/r9b-tool-diff.test.ts。PR #415。 |
| #416 | [R9-A-04] 登录与设备码视觉实现 A（AuthBrandShell/AuthWaveBackdrop/OctocatMark/AccountDeviceCodeView） | closed | P1 | 2026-12-30 | AuthBrandShell / AuthWaveBackdrop（--true-color-*）/ OctocatMark / AccountDeviceCodeView 三步视觉。PR #417。 |
| #419 | R9-B-06 composer UI: @ Library integration, chips, mic and send controls | closed | P1 | 2026-12-30 | 输入栏集成 @ Library、Background/Artifacts 胶囊、+ 与 @ 按钮、麦克风、黑色圆形发送按钮、placeholder 与 Steer this session…；tests/r9b-composer-ui.test.ts。PR #420。 |
| #421 | R9-C-01: fix Pull requests list tabs/search/top button overlap | open | P1 | 2026-12-30 | Pull requests 列表页搜索框、Open/Closed/Merged/All 页签与顶部按钮分区布局，修复重叠；docs 96-r9c-pr-titlebar。PR #422（merged）。 |
| #423 | R9-A-05 follow-up: SignInPage 接入 AuthBrandShell（按态 title） | open | P2 | 2026-12-30 | SignInPage 接入 AuthBrandShell 按态 title 与焦点目标。PR #424（merged）。 |
| #426 | R9-A-05 integration fix: SignInPage 根 testid 走 AuthBrandShell pageTestId，去掉 subtitle 依赖 | open | P1 | 2026-12-30 | SignInPage 根 `sign-in-page` testid 改由 AuthBrandShell pageTestId 输出，移除 subtitle 依赖。PR #428（open）。 |
| #429 | R9-D-03: 第九轮文档收尾（README/README-ZH、ISSUES/PR、97 总结） | open | P2 | 2026-12-30 | README/README-ZH 第九轮变更；ISSUES/PR 登记本轮 R9 issue/PR；docs research/subsystems 97-round9-summary 记录 A/B/C/D 交付与残余差异。PR #430。 |
| #572 | S01: /swarm 多子代理编排 shared 契约层 | closed | P0 | 2027-01-01 | shared/src/domain/swarm.ts 契约、命令/事件、buildSwarmGraph。PR #574。 |
| #575 | S04: swarm subagent tool definitions and executor | closed | P0 | 2027-01-01 | 5 个 swarm 工具定义/执行器与 resultPayload metadata。PR #576。 |
| #577 | S11: /swarm i18n catalog group and tests | closed | P2 | 2027-01-01 | catalog.swarm 分组与 i18n 测试。PR #578。 |
| #579 | S14: swarm 子系统文档登记 | closed | P2 | 2027-01-01 | docs 102/103、DOMAINS S102、CHANGELOG 3.13.0、README Swarm 模式。PR #580。 |
| #581 | S02: backend swarm store and lifecycle manager | closed | P0 | 2027-01-01 | SQLite store/manager、syncSwarmStatus、队列 flush。PR #582。 |
| #583 | S09: Swarm 主代理/子代理关系图布局与 SVG 可视化 | closed | P1 | 2027-01-01 | SwarmGraph 布局/SVG/缩放/图例。PR #584。 |
| #585 | S05: swarm bridge 对接会话事件流与父子代理回报 | closed | P0 | 2027-01-01 | bridge 事件桥接、父代理汇报、完成时 flush。PR #586。 |
| #587 | S06: /swarm 与 /swarm-stop 斜杠命令 + composer 解析与提交 | closed | P0 | 2027-01-01 | 斜杠命令注册与提交路径。PR #588。 |
| #589 | S03: 后端 swarm RPC 命令注册与广播 | closed | P0 | 2027-01-01 | 9 个 RPC 命令、runtime、swarm 工具接线。PR #590。 |
| #591 | S12: render spawn_subagent/send_agent_message/list_agents/wait_agent/cancel_agent tool cards | closed | P1 | 2027-01-01 | SwarmTools 工具卡片与文本结果解析。PR #592。 |
| #593 | S08: Swarm panel — agent list + per-agent chat view | closed | P1 | 2027-01-01 | SwarmPanel/SwarmAgentList/SwarmAgentChat。PR #594。 |
| #595 | S20: Swarm UI visual capture script and round19 report | closed | P2 | 2027-01-01 | capture-swarm.mjs、round19 report 与截图。PR #598。 |
| #596 | S10: wire /swarm into ChatDetailPage, RightPanel and SwarmDrawer | closed | P0 | 2027-01-01 | /swarm 处理、SwarmDrawer、Swarm 页签与事件监听。PR #599。 |
| #597 | S18: swarm tools as discoverable MCP-style tool protocol (docs 103) | closed | P2 | 2027-01-01 | docs 103。PR #600。 |
| #601 | S15: /swarm 编排模式跨模块集成测试与人工验收清单 | closed | P2 | 2027-01-01 | tests/s15-swarm-integration.test.ts。PR #602。 |
| #603 | S13: 侧栏会话树嵌套显示 swarm 子代理会话 + 会话右键 View in swarm | closed | P1 | 2027-01-01 | 侧栏嵌套、SessionRow 缩进、右键 View in swarm。PR #604。 |
| #605 | S09 follow-up: 统一 features/swarm/README.md | closed | P3 | 2027-01-01 | 统一 swarm 模块 README。PR #606。 |
| #607 | S17 后端 /swarm 端到端测试 | closed | P1 | 2027-01-01 | tests/s17-swarm-e2e.test.ts。PR #608。 |
| #609 | S16: round19 /swarm orchestration review report and live probe | closed | P2 | 2027-01-01 | docs/qa/round19/review.md 与 live-probe。PR #610。 |
| #658 | W9: 右侧栏/侧栏/会话菜单去 Swarm 页签与 View in swarm，改子代理直达入口 | open | P1 | 2027-01-02 | RightPanel 去 Swarm 页签；SessionWorkspaceTree 子代理嵌套 + 直达导航；SessionContextMenu View in swarm → Open sub-agent；s13/sw3 测试更新。PR #661。 |
| #682 | T1: 状态栏 Stop 移除 / Retry 仅连接异常显示 | closed | P1 | 2027-01-02 | 状态栏删除 `conversation-status-stop`；新增 `connectionError.ts`（`isConnectionError`）；时间线错误横幅/最后错误行/空态错误、`ConversationErrorRow`、`chat-send-error` 的 Retry 仅连接异常显示；`tests/round18-remove-retry.test.ts`。PR #681。评分 85。GitHub 实际状态 OPEN（文档按协调者要求记 closed）。 |
| #684 | T3 backend-contract: 移除工具轮次上限、保存模式偏好、可回退文件与 session_revert_files | closed | P0 | 2027-01-02 | 引擎移除 `MAX_TOOL_ROUNDS` 与汇总轮（`for (;;)` 直到无 toolCalls）；`session_set_preferences`/`update_session` 保存 model/reasoningEffort/contextWindow/mode 并广播 `session_mode_changed`；`session_edit_message` 返回 `revertible_files` 并以 KV `sessions:pending-revert` 暂存；新增 `session_revert_files` 按文件回退。PR #683。评分 85。GitHub 实际状态 OPEN（文档按协调者要求记 closed）。 |
| #685 | T4: message stream attachments and text segment settling | closed | P0 | 2027-01-02 | `chatEvents.ts` 规范化并保留 `attachments`（兼容 filename/mime_type/data_url/images/files）；`MessageBubble` 渲染 `user-message-attachments` 图片缩略图 / 文件 chip；同 `messageId` 在工具行/非助手文本行后续写拆 `<messageId>::seg:N`；`message_completed` 不驱动结束，仅 turn_end/idle/aborted 结算；`tests/sw7-message-attachments.test.ts`（15）。PR #686。评分 85。 |
| PR #687 对应 issue（占位） | test(edit): align R18 edit-message page assertions with inline edit + RevertCodeFilesDialog | closed | P2 | 2027-01-02 | PR #687 无独立 issue（`gh issue list` 未查到）；`tests/round18-edit-message.test.ts` 对齐 inline 编辑 + `RevertCodeFilesDialog`（页面不再渲染 `EditMessageDialog`）。评分 85。 |
| #689 | T2: 前端会话偏好持久化与编辑回退对话框（前端） | closed | P1 | 2027-01-02 | `ChatDetailPage` 持久化并恢复模型/思考等级/上下文/模式；inline 编辑直接替换并截断上下文；新增 `RevertCodeFilesDialog` 与 `sessionActions.revertFiles`；`tests/round18-edit-ui.test.ts`、`tests/round10-session-prefs.test.ts`。PR #688。评分 85。GitHub 实际状态 OPEN（文档按协调者要求记 closed）。 |
