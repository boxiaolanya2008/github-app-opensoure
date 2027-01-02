# features/softwareFactories

Software factories route (`/software-factories/*`).

- `SoftwareFactoryView` — gated by `CloudConnectionGate` (signed-out users get the sign-in prompt linking to `/sign-in`). Lists factories from `useCloudStore` (`factories`, `loadFactories`, `createFactory`), with loading, error + Retry, and empty states. Header exposes Refresh and New factory. Selecting a card navigates to `/software-factories/:factoryId`.
- `FactoryCard` — factory card showing name, repository (`owner/name`), status badge (`Enabled` / `Paused` / `Running`), description, latest run and updated time, with Open factory, Run and Stop actions.
- `FactoryDialog` — New software factory modal: name, repository owner/name, description, inline validation and submit error; calls `createFactory`.
- `FactoryDetailView` — `/software-factories/:factoryId` detail: breadcrumb, repo, description, Run/Stop, pause/enable, delete, metadata (status, repository, current revision, factory ID, created/updated) and real recent runs from `cloud_list_factory_runs`.
- Run calls `cloud_run_factory` (`factory_id`), Stop calls `cloud_stop_factory` (`factory_id`/`run_id`), pause/enable calls `cloud_update_factory`, delete calls `cloud_delete_factory`; failures surface inline next to the factory. Run ids come only from the backend, never generated in the UI.

Cloud connection comes from `@/stores/cloudStore` and `CloudConnectionGate` from `@/features/cloud` (R2-14 / R2-09).

See `docs/subsystems/19-workflows.md`.
