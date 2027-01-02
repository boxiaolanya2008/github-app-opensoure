# features/workflows

Automations (workflows) UI: local automations backed by `workflows_*` / `automation_grouping` / `get_project_templates` WS commands, plus the cloud UI views for `/cloud-projects`, `/cloud/:workflowId/:runId?`, `/takeoff`, `/dreaming`.

## Local automation files

- `WorkflowsPage` (`/workflows`) — local automations list, search/status/source filters, groups with membership add/remove, cloud section with real CRUD (`cloud_create_workflow` / `cloud_update_workflow` / `cloud_delete_workflow`) and run; root `data-testid="workflow-gallery"`, new action `data-new-automation-action`. Cloud section shows a sign-in prompt when signed out, local automations stay usable.
- `WorkflowDialog` — create/edit automation form (steps, workspace, interval/CRON, write-access requirement, delete confirmation); accepts `preset` for template prefill.
- `WorkflowRunView` (`/workflows/:workflowId`, `/workflows/:workflowId/runs/:runId?`) — run list, run detail (`data-testid="workflow-run-canvas-split-container"`), stop/delete run.
- `TemplatesContent` (`/templates`) — built-in template cards (`data-testid="gallery-card"`) plus saved templates from `get_project_templates`; `save_project_template` / `delete_project_template` persist real templates.
- `workflowStore` / `workflowApi` — local store, WS wrappers and realtime `workflow_run_*` event subscription.
- `cloudActions.ts` — typed `wsInvoke` wrappers for the cloud data commands (`cloud_update_project`, `cloud_create_workflow`, `cloud_run_factory`, `cloud_stop_factory`, `cloud_update_takeoff_automation`, etc.).

## Cloud UI files

| File | Route / role |
|---|---|
| `CloudProjectsView.tsx` | `/cloud-projects/:repo?/:agent?` — project list, search/filter, create, pause/resume, delete, empty/loading/error states |
| `CloudWorkflowView.tsx` | `/cloud/:workflowId/:runId?` — workflow meta, run history, run timeline/logs/status, start/cancel/delete run, toggle/delete workflow |
| `TakeoffProjectView.tsx` | `/takeoff/:projectId?` — project list/create, detail with pause/resume, automations enable/run, settings, run history |
| `DreamRunView.tsx` | `/dreaming/:accountId/:scope/:runId` — run list/detail, scope/status, memory changes, start/cancel run |
| `CloudNotConnected.tsx` | Compatible `CloudConnectionGate` fallback used by pages that still gate on cloud sign-in |

Related cloud files outside this folder:

- `frontend/src/features/softwareFactories/SoftwareFactoryView.tsx` — `/software-factories/*` factory list/detail, create, run/stop, pause/enable, delete, real run history.
- `frontend/src/stores/cloudStore.ts` — cloud state and list/create actions.
- `frontend/src/features/cloud/**` — `CloudConnectionGate`, `CloudEmptyState`, `CloudLoading`, `CloudError`, `CloudCard`.
- `frontend/src/features/cloudAuth/**` — `CloudBrowserLogin` and `myapp://auth` deep-link parsing.

## Data source

All lists come from the backend (`backend/src/commands/cloudProjects.ts`): kcool.work proxy when signed in and reachable, otherwise local SQLite collections (`cloud_projects`, `cloud_workflows`, `cloud_workflow_runs`, `cloud_takeoff_projects`, `cloud_takeoff_runs`, `cloud_dreams`, `cloud_factories`, `cloud_factory_runs`) with `source: 'local'`. A fresh database returns empty lists; nothing is seeded.

## Dependencies

- Shared contracts: `@shared/domain/cloud` and `@shared/domain/workflows`.
- Cloud state/gate: `useCloudStore` / `cloudStore` from `@/stores/cloudStore`; `CloudConnectionGate` and state components from `@/features/cloud`.
- Protocol: `wsInvoke` from `@/protocol/client`.
- Auth redirect: unauthenticated cloud views guide to `/sign-in`.

See `docs/subsystems/19-workflows.md` and `docs/subsystems/44-cloud-ui.md`.
