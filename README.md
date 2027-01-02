# Copilot Desktop Reconstruction

A clean-room, renamed reconstruction of the application whose minified frontend bundle lives in
`github-app-no-soure/files/github-exe-extracted/` (GitHub Copilot desktop, Tauri/wry webview, 1567 JS chunks).

The goal is a runnable full-stack TypeScript monorepo at the repository root (npm workspaces):

- `frontend/` — React 18 + Vite SPA recreating every route, view, component, store and CSS design token.
- `backend/` — Node.js WebSocket command server + SQLite persistence implementing the RPC surface that the
  bundle invokes (discovered from `wsInvoke` / `useWebSocketTransport` and all `invoke` call sites).
- `shared/` — shared protocol, schema and domain-type package.

## Screenshots

![Home](docs/screenshots/home.png)

<!-- TRAFFIC:START -->
## Traffic

👁 **Views** 103 (33 unique)  ·  ⬇ **Clones** 601 (195 unique)

![Traffic trend](docs/stats/traffic.svg)

_Last 14 days · updated 2026-12-31_
<!-- TRAFFIC:END -->


## Repository layout

| Path | Purpose |
|---|---|
| `github-app-no-soure/` | Original extracted bundle and artifacts (read-only source material, not committed) |
| `frontend/` | Rebuilt React + Vite frontend (`frontend/src/{shell,router,protocol,lib,stores,features,pages,components,styles}`) |
| `backend/` | Rebuilt Node.js WebSocket command server, LLM/GitHub/agent engines, SQLite persistence |
| `shared/` | Shared protocol, commands and domain contracts |
| `tests/` | Vitest suites for protocol, visual comparison and fake GitHub/LLM servers |
| `desktop/` | Electron desktop shell (main process, preload, README) — the default runtime |
| `scripts/` | Dev runner, desktop launcher/build, original-bundle server, screenshot/visual compare, smoke and fake-server scripts |
| `tools/` | Asset coverage audit (`audit-coverage.mjs`) and CSS verification (`css-verify.mjs`) |
| `docs/` | Subsystem registry, research notes, PLAN, SPEC, ISSUES, PR logs |

## Running the app

The **desktop app (Electron) is the default runtime**. It starts the local backend, loads the built frontend,
enforces a single instance and handles `myapp://` deep links.

```bash
npm install          # install workspace deps (electron is a devDependency)
npm start            # desktop app: build frontend if needed, start backend + Electron window
npm run desktop      # same as npm start (desktop/main.cjs)
npm run desktop:dev  # desktop in development: backend (7801) + Vite (5173) + Electron window
npm run build        # frontend production build (used by the desktop shell)
```

Web mode is still available when you explicitly ask for it:

```bash
npm run dev -- --web   # backend (7801) + Vite dev server (5173), open in browser at http://localhost:5173
npm run dev:frontend   # Vite dev server only
npm run dev:backend    # backend only
npm run start:backend  # backend only (web/server mode, no Electron)
```

Desktop build and shell notes:

- `scripts/desktop-build.mjs` (or `BUILD_TARGET=desktop` with the Vite build) produces a `frontend/dist` with
  relative asset paths so Electron can load it from `file://`; it checks `dist/index.html` and CSS `url()`s for
  absolute `/assets/` references.
- The Electron shell lives in `desktop/` (`main.cjs`, `preload.cjs`); `preload` exposes only a minimal
  `window.copilotDesktop` API (`isDesktop`, `platform`, deep-link events) behind `contextIsolation`.
- `FRONTEND_URL` points the desktop shell at a dev server (used by `desktop:dev`, default
  `http://localhost:5173`); otherwise it loads the built `frontend/dist/index.html`.
- If Electron is not installed, `npm run desktop` prints the install hint (`npm install --save-dev electron`).
- See `docs/subsystems/57-desktop-shell.md`.

Quality checks:

```bash
npm run typecheck  # shared + backend + frontend
npm test           # vitest suites
```

## Data: real data only

- All pages and features use real data: GitHub REST through the signed-in account, user-configured model
  providers and LLMs, and local SQLite records (`kv` / `records`). There is **no mock / demo / sample / hardcoded
  placeholder data** in the product (see `docs/RUNTIME-SPEC.md` §6 and `docs/CLEANUP.md`).
- On first launch the database is empty: pages show real empty states with actionable entries (sign in to GitHub,
  add a model provider, open a workspace) instead of invented records.
- `shared/src/mock/**` holds only an empty module, `backend/src/seed.ts` is a no-op, and
  `backend/src/github/demo-data.ts` is gone; see `docs/subsystems/38-mock-data.md`.
- The offline promo recorder (`scripts/promo/`, see `docs/PLAN.md` history) builds its own temporary DB under
  `os.tmpdir()`; it never touches user data and is not a data source for any page.

## Auth, routes and cloud access

- Standalone routes: `/sign-in` (GitHub device flow + browser cloud sign-in), `/onboarding` (welcome /
  enterprise / authorize / repositories / health check), `/get-started` (original Get Started checklist).
- Cloud pages: `/cloud-projects`, `/cloud/:workflowId/:runId?`, `/takeoff`, `/takeoff/:projectId`,
  `/projects/:projectId`, `/software-factories`, `/dreaming/:accountId/:scope/:runId`. They use
  `CloudConnectionGate` and send unauthenticated users to `/sign-in`.
- Browser cloud sign-in talks to a kcool.work-compatible API over plain HTTP: the app opens
  `${CLOUD_API_BASE}/index.php?return=myapp://auth`, receives a one-time `ticket` via the `myapp://auth`
  redirect, exchanges it at `/api/token.php`, and calls `/api/me.php` with `Authorization: Bearer <token>`.
  Set `CLOUD_API_BASE` to override the default `http://kcool.work` (backend `cloud.*` commands and the
  dev fake `scripts/dev-cloud-fake.mjs`).
- Login gate: every route except `/sign-in` and `/onboarding` is wrapped by `RequireAuth` and redirects
  unauthenticated users to `/sign-in`; signed-in users returning to `/sign-in` go back to the page they came from.

## GitHub OAuth login configuration

The browser OAuth login and the device flow use one shared credential lookup (`backend/src/github/oauthConfig.ts`).

By request of the project owner, the repository ships with a **built-in default GitHub OAuth App** (Client ID and
Client Secret baked into the backend as the last-resort fallback) so a fresh checkout can sign in without any
setup. You can override it with your own OAuth App:

1. Create a GitHub OAuth App (GitHub Settings → Developer settings → OAuth Apps) whose Authorization callback URL
   matches the local loopback address `http://127.0.0.1:<port>/oauth/github/callback`. Set
   `GITHUB_OAUTH_CALLBACK_PORT` to pin the port; otherwise a random port is used.
2. Copy `.env.example` to `.env` (already gitignored) and fill in `GITHUB_OAUTH_CLIENT_ID` and
   `GITHUB_OAUTH_CLIENT_SECRET`. Both keys are empty in `.env.example`; never commit real credentials.
3. Start the backend. Precedence is environment variables (`.env` / `.env.local` / process env) over the
   settings-page values (`github.oauthClientId` / `github.oauthClientSecret`), over the built-in default.
   `github_oauth_config` reports only whether credentials are configured and their source
   (`env` / `settings` / `builtin`), never the values.

**Security note:** the built-in Client Secret is public with the source. Anyone with the repository can use that
OAuth App's quota and callback. For any real deployment, or whenever you want your own identity and permissions,
override it through `.env` / environment variables with your own OAuth App.

See `docs/subsystems/49-oauth-login.md`.

## Conversation UI components

The conversation timeline (`frontend/src/features/conversation/`) reproduces the original bundle's message parts:

- Thinking process (`ThoughtRow`) and streaming Markdown rendering for assistant messages.
- Tool cards: read / write / edit / delete file, Bash, search and Web, MCP tools and MCP elicitation.
- Diff / file-change views, plan and todo lists, approval and permission requests, and ask-user prompts.
- Attachments and resource chips, message actions (copy, retry, branch, …), error rows, status bar with token
  usage, file previews, loading rows, and the empty-state carousel.
- Backend `session_event` stream (delta / tool_call / tool_result / status / error) aligned with these parts.

## Sub-agents

- Sub-agents work in every ordinary conversation — there is no mode to enable and no command to type
  (`/swarm` and the orchestration workbench/flow graph were removed). The main agent's LLM tools always include
  `spawn_subagent`, `send_agent_message`, `list_agents`, `wait_agent` and `cancel_agent`; it decides from the
  user's message whether to delegate (default 1–3 sub-agents, small tasks done directly) and writes a detailed,
  self-contained `prompt` for each sub-agent (goal, constraints, expected output, relevant files).
- Agents talk directly in both directions: `send_agent_message` accepts an agent id, a sub-agent name, `'main'` /
  `'root'` for the main agent, or `'all'`; messages are queued while the target runs and start a new turn when idle.
- Each sub-agent runs in its own session (`parentSessionId`, `subagentName`, `subagentRole`); engine events are
  bridged to agent updates (`swarm_updated` / `swarm_agent_event`), and a finished sub-agent reports back as
  `Agent <name> finished: ...`. Sub-agent entry points (timeline tool cards, nested sidebar session rows, the
  `Open sub-agent` context-menu item) navigate straight to `/chats/<childSessionId>`.
- Output order: tool calls come before the final text reply — assistant text is persisted in segments
  `text (before tools) → tool_call(s) → text (after tools)`, and the timeline renders them in that order.
- See `docs/research/102-swarm-orchestration.md`.

## SW7 conversation fixes

- **Status bar Stop removed; Retry only on connection errors**: `ConversationStatusBar` no longer renders a `Stop`
  button (`conversation-status-stop`), and `Retry` shows only when `isConnectionError` matches (timeout, refused,
  reset, WebSocket/transport lost, …) in the timeline error banner, the error row and `chat-send-error`; quota, rate
  limit, tool and model errors show no retry.
- **Tool round cap removed**: the engine no longer has `MAX_TOOL_ROUNDS` or a summary round; every request carries
  `tools` and the loop runs until the model returns no tool calls.
- **Session preferences persisted**: model, reasoning effort, context window and mode are written through
  `session_set_preferences` (with `session_mode_changed` broadcast) and restored when the session reloads.
- **Inline edit with per-file revert**: editing a user message replaces it and truncates the following context
  immediately; when `session_edit_message` returns `revertible_files`, `RevertCodeFilesDialog` lets you pick files
  and `session_revert_files` reverts only those (the `EditMessageDialog` pre-confirm is gone).
- **Message attachments**: user message `attachments` are normalized and kept across reloads and live events;
  `MessageBubble` renders image thumbnails and file chips (`user-message-attachments`).
- **Text segments and turn ending**: reply text split by tool calls is kept as ordered segments
  (`<messageId>::seg:N`); `message_completed` no longer ends the session — only `turn_end` / `aborted` / `idle`
  settle streaming text and stop the run.
- **Line-number gutter fix**: `ViewTool` and `ConversationFilePreview` gutters no longer wrap or drift
  (`calc(gutter + 12px)` + `whitespace-nowrap`, `flex items-start`).

See `docs/research/108-sw7-conversation-fixes.md` and `docs/subsystems/108-sw7-conversation-fixes.md`.

## Round 18 changes

- **Model provider custom headers**: provider records carry `headers` (name / value rows edited in the `Custom headers`
  section of the Add/Edit provider form); headers are validated and persisted, and merged into catalog refresh and
  chat requests for both OpenAI-compatible and Anthropic providers.
- **Workspace context menu**: every item has a 16px icon, and the menu gains `Delete workspace` (distinct from
  `Remove repository`) backed by a `delete_workspace` command and `workspaceStore.deleteWorkspace` rollback on failure.
- **Session context menu icons**: each item (including `Copy ▸` / `Open in… ▸` submenu entries) has a leading 16px
  `aria-hidden` icon, with a danger-coloured `Delete` icon and the submenu chevron kept on the right.
- **Context popover spacing**: the `Context` row and breakdown labels (`System tools`, `MCP tools`, `Messages`,
  `Free space`, `Buffer`) are no longer truncated; popover width and padding match the reference, keeping the
  `Tokens` block.
- **Repository header token arrows**: next to `Pulse`, the header shows `↑ uploaded tokens` and `↓ downloaded tokens`
  aggregated from all sessions of the workspace/repository by the read-only `repo_token_usage` command.
- **User message details**: the timestamp and copy icon under a user bubble are right-aligned to the bubble, copy
  after time, 4–6px gap, 12px muted, shown on hover/focus.
- **Edit message and revert code**: user messages get an `Edit` action with an inline editor and an `Edit message`
  dialog (`Cancel` / `Edit without reverting` / `Revert code changes & edit`); `session_edit_message` truncates
  later turns, optionally restores files changed by Write/Edit/Delete tool calls from pre-execution snapshots, and
  re-runs the conversation.
- **Status bar Retry removed**: the `Retry` button in the session status bar is gone; the Retry button in error
  message rows stays.

See `docs/research/101-round18.md` and `docs/INDEX.md` for the round-18 registry.

## Round 10 changes

- **Status bar menu (Model / Effort / Context)**: the model button opens a first-level menu with `Model`, `Effort`
  and `Context` rows; each opens a right-hand submenu (a `Search models` list with check marks, icons and
  `role=menu` / `menuitemradio` / `aria-checked` keyboard navigation for Model, `Low / High / Max` for Effort,
  context window sizes such as 128K / 200K / 1M for Context). The context usage popover is anchored on the right,
  opens upward and no longer covers the composer.
- **Context tokens and cache hit rate**: the usage popover adds a `Tokens` block (`↑ input (cached cached)` /
  `↓ output (reasoning reasoning)`) and a cache hit rate derived from `cachedTokens / inputTokens`; the `Context`
  label is left-aligned with no leading gap.
- **Session preferences**: `reasoningEffort` (`low | high | max`) and `contextWindow` are stored per session
  (`session_set_preferences` / `session_updated`), passed to the LLM request options, kept in `sessionStore` and
  restored after reload.
- **`@` is no longer pre-filled**: clicking the `@` button in the composer opens the Library picker directly without
  writing `@` into the input; typing `@` manually still triggers mentions with query filtering.
- **GitHub OAuth custom app section**: `Use a custom GitHub OAuth App` in GitHub settings is expanded by default,
  the collapse toggle is removed and the spacing is unified.

See `docs/research/98-round10.md` and `docs/INDEX.md` for the round-10 registry.

## Round 9 changes

- **Sign-in defaults to the GitHub device code flow**: `/sign-in` uses the `AuthBrandShell` GitHub brand card
  (`AuthWaveBackdrop` with `--true-color-*` variables, `OctocatMark`), and the primary CTA starts the device
  code flow; the three-step `Copy code / Open GitHub / Authorize` view replaces the plain code row. Browser
  OAuth, GitHub Enterprise Cloud and cloud sign-in are collapsed under `Other sign-in options`, and the browser
  OAuth flow shows a `redirect_uri` hint with a `Use device code instead` fallback.
- **Backend device flow and OAuth redirect configuration**: device code start/poll no longer send
  `redirect_uri` or rely on the client secret; `GITHUB_OAUTH_REDIRECT_URI` and `GITHUB_OAUTH_CALLBACK_PORT`
  configure the browser callback, and `redirect_uri` failures map to `github_oauth_redirect_uri_invalid`.
- **Model providers**: the Add model provider form aligns the Display name and provider fields on one row
  (same height, 12px+ gap, description outside the grid); Refresh catalog opens a `ModelCatalogDialog` with
  search, Select all / Clear all, default-all selection, and Add selected models in original order.
- **Settings sidebar**: one row rhythm across all tabs (`h-8`, `gap-2`, fixed `size-4` icon slot, `mt-2 first:mt-0`).
- **Conversation status bar**: the context ring opens the usage popover, the model button opens a model menu
  (with Open Settings → Model providers), the raw session UUID and `/No model` text are gone, and the composer
  models hook refreshes on model/provider events.
- **Conversation rows**: one copy button and timestamp per assistant message, Markdown empty-line
  normalization, completed `Thought for Ns`, and 14px+ icons.
- **Directory tree and tool cards**: List dir / file results render as a collapsible `DirectoryTree` with line
  clamp; Create cards show `Create <name>` with a `+N` DiffStat; tool cards and groups animate expand/collapse
  with a `grid-template-rows` transition.
- **Composer and Library**: `@` mentions open a Library file picker populated from the workspace directory with
  per-language file type icons; the composer restores Background / Artifacts chips, `+` and `@` buttons,
  microphone, black circular send button, empty-only placeholder and `Steer this session…` state.
- **Conversation scrolling**: the message list auto-follows only when at the bottom (48px threshold), never
  jumps back to the top on wheel, and adds a scroll-to-bottom button; the chat detail footer uses the new
  status bar.
- **Pull requests list**: the Open / Closed / Merged / All tabs and the search box / top actions no longer
  overlap (separate layout regions, working tab filtering).
- **Desktop title bar**: double-clicking the custom title bar drag region toggles maximize/restore through IPC;
  button clicks are not swallowed and macOS keeps the system default. Electron remains the default runtime.

See `docs/research/97-round9-summary.md` and `docs/INDEX.md` for the round-9 registry.

## Round 8 changes

- **Live diff for file writes/edits**: write and edit tool cards render a line-by-line diff while the tool
  arguments are still streaming in, instead of waiting for the call to finish.
- **Streaming tool arguments**: the backend pushes incremental `tool_call` arguments and the frontend
  accumulates them, so tool cards update live as a tool call is being built.
- **Smooth SSE output**: the SSE endpoint disables proxy buffering and flushes every event; the frontend
  consumes tokens on animation frames so text appears smoothly rather than in bursts.
- **Tool groups, timeline line and Thought for row**: consecutive tool calls are grouped under a collapsible
  group header; the timeline shows a left connector line with step nodes, and thinking is shown as a
  `Thought for …` row.
- **Tool cards**: Bash/PowerShell and View cards render syntax highlighting, line numbers, footer meta
  (duration/exit code/path) and a copy button; the shared `ToolCodeView` and `lineDiff` helpers back them,
  all inside the common `ToolCardShell` (title, status, chevron).
- **Smooth message rendering**: assistant messages render smoothly while streaming text and tool arguments
  arrive.
- **i18n and QA**: round-8 strings and visual QA docs are tracked as S85 / S89 in `docs/INDEX.md`.

## Round 7 changes

- **Persistent sign-in**: the signed-in account is persisted through cookies, the Electron persistent
  partition and local SQLite, so restarting the desktop app restores the session without signing in again.
- **Account menu opens upward**: the account menu at the bottom of the sidebar expands upward instead of
  being clipped by the window edge.
- **Projects section removed**: the sidebar's Projects section and Project entry are gone; Sessions and the
  workspace picker remain.
- **Thinking and tool output fixes**: the thinking row (Expand / Collapse thinking) renders correctly again,
  and tool cards no longer repeat the same result in a second row underneath.
- **Clickable composer footer**: workspace, model, mode and context usage in the composer footer are
  clickable controls with upward menus, wired into `MessageComposer` and `NewSessionPage` (`?workspace=`
  starts a session in a chosen workspace).
- **System prompt**: the original bundle's system prompt is extracted and sent with LLM session requests;
  Settings exposes Show / Copy system prompt.
- **Desktop is the default**: `npm start` and `npm run dev` launch the Electron desktop app; web mode is
  only used when `--web` is passed explicitly.
- **Worktree cleanup**: `node scripts/cleanup-worktrees.mjs` lists linked worktrees (dry run by default);
  add `--apply` (plus `--merged-only`, `--branches-only`, `--yes`) to remove them. It reads
  `git worktree list --porcelain` as its only input and never touches the main worktree.

```bash
node scripts/cleanup-worktrees.mjs            # dry run: print what would be removed
node scripts/cleanup-worktrees.mjs --apply --merged-only --yes
```

See `docs/research/73-worktree-cleanup.md`.

## Round 6 changes

- **Tool cards without raw payloads**: write / create / edit / delete file cards show only the diff; generic tool
  cards render only the original output, with no raw JSON or argument dumps.
- **SSE event stream**: the backend exposes an `/events` SSE endpoint and the frontend has an `sseClient` that is
  merged with the WebSocket transport, so session events stream over either channel.
- **Sidebar grouped by workspace**: Sessions in the sidebar are grouped by workspace, with workspace switching.
- **New session in a chosen workspace**: New session can target a specific workspace/folder, and the mode
  (Autopilot / Interactive, …) can be switched inside a conversation.
- **Context usage moved to the composer**: context usage moved from the sidebar to the composer footer with a
  popover, backed by new context commands and UI.
- **Audit and QA**: full round-6 audit and visual QA docs are tracked as S63 / S64 in `docs/INDEX.md`.

## Process

1. Read-only `[planner]` members survey every file in `github-app-no-soure/` and write
   `docs/research/NN-<domain>.md` plus plan tasks.
2. Coordinator synthesizes `docs/PLAN.md` and `docs/SPEC.md`; `[qa]` members score them.
3. After approval, coding workers build the modules with redesigned identifiers; S01–S40 match the 40 original
   domains and S41 (LLM providers) / S42 (Get Started) are tracked as follow-up domains.

See [README-ZH.md](README-ZH.md) for the Chinese overview, [docs/INDEX.md](docs/INDEX.md) for the subsystem
registry, and [CHANGELOG.md](CHANGELOG.md) for progress.

## License

See [LICENSE](LICENSE) (1Titan Open Source License 1.0).
