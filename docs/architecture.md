# Architecture

Reviewed 2026-12-28. This describes the implementation in this repository; it does not imply that a hosted environment has been provisioned.

## Containers and trust boundaries

```mermaid
flowchart LR
  User[Workspace member] --> App[Expo web SPA / React Native Web]
  Host[Static HTTPS host] --> App
  App -->|Email link and session| Auth[Supabase Auth]
  Auth --> Mail[Configured email provider]
  App -->|User JWT / PostgREST / authorized RPC| DB[(Supabase PostgreSQL)]
  App -->|Demo mode only| Local[Browser storage]
```

The static bundle contains only the public backend URL and publishable/anon key. PostgreSQL row-level security and authorized RPCs enforce access independently of the UI. Privileged keys belong in protected administrative processes. Demo storage provides no shared access control or server backup.

## Source map

| Location                                                                                                                             | Responsibility                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| [`app/`](../app/)                                                                                                                    | Expo Router pages and layout                                             |
| [`src/screens/`](../src/screens/), [`src/ui/`](../src/ui/)                                                                           | Forms, tables, charts, web adapters and recovery UI                      |
| [`src/data/PlannerContext.tsx`](../src/data/PlannerContext.tsx)                                                                      | Session/workspace/scenario selection, explicit saves and error state     |
| [`src/data/repository.ts`](../src/data/repository.ts)                                                                                | Local and CloudRepository persistence contracts                          |
| [`src/domain/forecast.ts`](../src/domain/forecast.ts)                                                                                | Pure daily capacity simulation and expense accrual                       |
| [`src/domain/versions.ts`](../src/domain/versions.ts)                                                                                | Current/historical interpretation contract                               |
| [`src/domain/validation.ts`](../src/domain/validation.ts), [`src/domain/planningValidation.ts`](../src/domain/planningValidation.ts) | Input and relational validation                                          |
| [`src/domain/transfers.ts`](../src/domain/transfers.ts)                                                                              | CSV/XLSX import, preview and export                                      |
| [`supabase/migrations/`](../supabase/migrations/)                                                                                    | Tables, policies, RPCs, immutable snapshots and audit                    |
| [`scripts/`](../scripts/)                                                                                                            | Configuration, schema generation, local backend, recovery and benchmarks |

## Large forecasts

The [batch hook](../src/data/useForecastBatch.ts) dispatches the active plan, comparison alternatives, What-if previews and effort ranges to a [background worker](../src/data/forecast.worker.ts) in supporting browsers. It chooses the worker when the sum of each plan’s horizon in months multiplied by its count of positions, teams, estimates and expenses reaches 1,200. This heuristic avoids worker startup costs on small plans. It never changes a capacity or expense formula.

Each batch uses a dedicated worker. One request at a time carries inputs, engine version and the optional staffing flag. Both execution paths call the same [calculation task](../src/data/forecastTask.ts). No database client or session is sent. The worker runs in the same origin and handles sensitive planning data. The app discards pending results and terminates that worker when the selected scenario, revision or account changes. The UI only publishes a complete batch tied to the current input references. A timeout after two minutes per request or a worker failure surfaces a foreground retry for that batch.

Native runtimes and browsers without workers use the direct calculation path. Browser rendering, derived reports, workbook generation and storage still use the main thread. See [Expo Metro web workers](https://docs.expo.dev/versions/latest/config/metro/#web-workers) for the bundling mechanism. The release inspection follows the emitted script references, including the worker.

## Data model

PostgreSQL stores workspaces, memberships, pending invitations, scenarios and audit records. A scenario row contains a revision and a validated JSON aggregate of teams, positions, effective changes, projects, per-team estimates, allocations, milestones, expenses, classifications, planning history and assumptions. The aggregate makes related changes atomic and makes independent copies straightforward.

The tradeoff is whole-scenario conflict detection and transfer: unrelated edits to the same scenario can conflict. There is no realtime merge, offline sync, or row-level collaboration within a plan. Benchmark larger portfolios before raising planning limits. Audit rows contain before/after inputs, including compensation, and must receive the same protection and retention review as plans.

## Save and conflict flow

```mermaid
sequenceDiagram
  participant UI as Editor
  participant State as PlannerContext
  participant Repo as CloudRepository
  participant DB as PostgreSQL RPC
  UI->>State: Save draft with scenario revision
  State->>State: Check current account, role, selection and revision
  State->>Repo: Validated inputs + expected revision
  Repo->>DB: Authenticated save_scenario
  DB->>DB: Authorize, validate, lock/check revision
  alt Revision matches and plan is editable
    DB->>DB: Update inputs/revision and append audit atomically
    DB-->>State: Saved scenario
    State-->>UI: Update plan
  else Stale revision or permission failure
    DB-->>UI: Error; no partial write
    UI->>State: Reload current plan and review changes
  end
```

Scenario copies and alternatives use transactional RPCs. Snapshot inputs and pinned engine versions are immutable. Editors cannot overwrite a stale plan by omitting its revision: null revisions are rejected. The UI preserves a failed draft for correction, but does not automatically merge it with server changes. Account/workspace/scenario changes invalidate old callbacks and clear scoped drafts.

Local demo storage holds all scenarios and audit entries under one key. In browsers with [Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API), one origin-scoped lock protects first-time initialization and the entire read, revision check, update and write across cooperating tabs. Other environments serialize operations within one JavaScript runtime only. Use one demo tab in those environments. This lock provides concurrency control only. Demo storage is suitable for fictional data.

## Authorization

| Capability                                   | Owner | Editor | Viewer |
| -------------------------------------------- | ----- | ------ | ------ |
| Read plans, compensation and exports         | Yes   | Yes    | Yes    |
| Edit plans and create alternatives/snapshots | Yes   | Yes    | No     |
| Manage invitations and membership            | Yes   | No     | No     |
| Edit an existing snapshot                    | No    | No     | No     |

All writes must pass server authorization, even if a client bypasses disabled controls. An outsider cannot read workspace data. Revocation blocks subsequent database requests immediately; it cannot recall an export already downloaded. Membership management cannot remove the last owner. Invitations match the signed-in email, and the owner shares the application link separately; invitation emails are not sent automatically.

[Database policies](https://supabase.com/docs/guides/database/postgres/row-level-security) enforce access on each shared request. To refresh already displayed data, visible web pages read the signed-in user's current workspace role every 30 seconds and on focus, return or reconnection. Hidden pages resume checks when visible. A changed role, missing membership or permission denial on a scenario write clears the loaded workspace and its drafts, then reloads permitted plans. A check times out after 10 seconds. Two consecutive failures hide the plan and offer retry or sign-out. A response from an earlier workspace or session cannot invalidate the new selection.

This client check is best effort. Browser scheduling and connectivity can delay it. Data already seen, copied or exported cannot be recalled.

## Calculation boundary

`calculateForecast(inputs)` is deterministic and independent of persistence, network and the current clock. `calculateScenarioForecast(scenario)` selects the pinned engine for a snapshot or the current engine for an editable plan. Current version is `2.1.2`. Versions `2.0.0`, `2.0.1`, `2.1.0` and `2.1.1` remain supported for historical reviews. Copies of snapshots preserve their version; editable alternatives validate against the current contract.

Screens, previews, comparisons and exports share the engine. Money uses Decimal arithmetic, dates are date-only, and monthly FX is an explicit input. See [financial model](financial-model.md) for semantics. A new financial behavior needs version-compatibility tests and a reviewed database version contract; silently changing an old review is unacceptable.

## Deployment boundary

One Expo web export is served as an authenticated SPA. The host serves existing assets and falls back to `index.html` for navigation. Supabase Auth/PostgreSQL and email are separate operational dependencies. Native releases, payroll/accounting integrations and actual-spend reconciliation are not implemented. Follow [deployment](deployment.md) and [operations](operations.md) for environment-specific controls.
