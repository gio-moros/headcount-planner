# Forma — Engineering Headcount Planner

A desktop-first React Native / Expo application for engineering capacity, hiring plans, and financial forecasts. The web app runs immediately with a clearly labeled, browser-local demo. Supabase provides shared workspaces when configured.

## Run locally

Use Node.js 24 or newer and npm.

```sh
npm ci
npm run dev
```

Open `http://localhost:8081`. Demo changes persist in this browser. The demo contains **fictional people, compensation, employer-cost percentages, and exchange rates**, not market or tax guidance. Use **Scenarios → Blank plan** to start without sample data.

To serve the production build:

```sh
npm run build
npm run preview
```

Open `http://127.0.0.1:4173`. The preview server serves `dist/` with SPA fallback for deep links.

## Connect a shared workspace

### Local Supabase setup

Start Docker or OrbStack, install the Supabase CLI (verified locally with `2.121.0`), then run:

```sh
npm run backend:start
npm run backend:seed
npm run build
npm run preview
```

The setup applies pending migrations without resetting data and writes only the public API URL and anon key to ignored `.env.local`. It preserves unrelated environment settings and refuses to overwrite a hosted URL. This project uses separate ports so it can coexist with another local Supabase project:

- App: `http://127.0.0.1:4173`
- Supabase API: `http://127.0.0.1:55421`
- PostgreSQL: `127.0.0.1:55422`
- Supabase Studio: `http://127.0.0.1:55423`
- Local email inbox: `http://127.0.0.1:55424`

For the fictional sample workspace, request an email sign-in link as **planner@example.test** in the app and open the message in the local inbox. No email leaves the local stack. Seeding again preserves the existing sample workspace. Other addresses can sign in and create their own empty workspaces. Stop only this project's stack with `npm run backend:stop`; its database is retained. Do not expose development services as a production deployment.

Run `npm run test:integration` to exercise real local Auth, email-link delivery, PostgreSQL policies, direct-API input validation, concurrent saves, membership, snapshots and independent alternatives. This suite uses disposable fixtures and does not erase the sample workspace.

Run `npm run backend:recovery-drill` to back up and restore the application schemas into a temporary local database, compare data and access controls, and verify restored writes and read-only roles. It preserves source plans and removes its temporary archive/database. See the [recovery procedure and scope](docs/recovery.md); this command does not retain backups or certify hosted disaster recovery.

### Hosted setup

1. Create a Supabase project, or start a local Supabase stack with its CLI (`npx supabase start`; requires Docker).
2. Apply all SQL files in `supabase/migrations/` in filename order. Migration 002 protects planning history and revision-checked alternatives. Migrations 003–004 enforce financial field types, ranges, dates, references, resource reservations and dependency relationships at the database boundary using `pg_jsonschema` and SQL. Use pending migrations rather than resetting persistent data.
3. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` to the project URL and publishable/anon key. **Never place a service-role or secret key in an `EXPO_PUBLIC_` variable.**
4. In Supabase Auth, enable email sign-in and allow your app's redirect URLs (`http://localhost:8081`, `http://127.0.0.1:4173`, and your deployed origin). Configure an email provider for production delivery.
5. Restart Expo or rebuild the web export. Sign in by email link and create a workspace. A new shared workspace begins with an empty baseline.

Owners create pending invitations under **Settings → Members**. The recipient opens the app, signs in with the exact invited email, and accepts the invitation. **Invitation emails are not sent automatically**; share the app link with the recipient. Supabase sends the sign-in email when the recipient requests it. Existing members can find additional workspace invitations in Settings.

Owners administer membership, editors edit plans and create snapshots, and viewers read/export. Every member can see position-level compensation. Row-level security limits reads to workspace members; security-definer RPCs authorize writes. Removing access takes effect at the database immediately. A workspace cannot lose its last owner through membership management.

## Workflow

### Find efficiencies and constraints

Open **Efficiency & tradeoffs** from Overview or the sidebar. Its default window is the next three full forecast months after the scenario review date; choose another period or a team to focus the review.

The view separates scheduled work, spare project capacity, and capacity reserved by availability, ramp-up or leave. It highlights teams whose spare capacity coincides with delivery or milestone risk in the same calendar month, including overdue unfinished work carried into the period, while keeping exact-date and role constraints explicit. Teams whose entered work uses their available capacity are labeled “Capacity matched to plan”; this is not a productivity score or proof of business value.

Review the underlying allocations and dependency explanations, then use **Test team change** or **Test project change** to open a preselected What-if comparison. Scope, priority and hiring-timing changes can be simulated and saved as independent alternatives. Changes to assignments can improve delivery without changing committed payroll. Spare-capacity cost is an allocation of known expense, not a promised saving.

Investment tables group project-allocated expense and scheduled effort by **business unit** or **primary theme**, including protecting revenue, revenue generation and growth. Multi-team projects count once per group. Project expense, spare-capacity allocation, reserved-capacity allocation, and overhead reconcile to the selected financial forecast. Team CSV exports include the period, engine version, review date, assumption-confirmation status and cost completeness. Shared expenses remain in the organization summary and are excluded from individual team exports.

Unentered scope, stale progress and missing compensation/FX remain visible. Past or partial review months are excluded because the planner schedules remaining work, not historical output. Realized revenue, actual productivity and actual-spend variance require operational data beyond this release.

### Build and compare the plan

1. Review the forecast start month, horizon, sizing defaults, hiring lead time, and ramp-up in **Settings**.
2. Create teams and set project availability. Team names and optional unique codes (such as `PLAT` or `DATA`) identify teams; colors are optional accents that can repeat. Pick a preset or custom six-digit hex color. The team directory defaults to a paginated list above eight teams, supports cards, and searches names, codes, and descriptions. Select **Positions** to focus a team's roster, or **Resources** for project allocations. Selectors with more than twelve options include a search field and preserve the current selection while filtering. Add current positions, planned hires, contractors, and future transfers or compensation changes. **Change** on a position schedules employee salary, bonus, employer contributions and benefits, or contractor billing mode, rates, paid hours and monthly fees. Blank fields retain effective terms; zero is an explicit value. Monthly capacity shows one selected month at a time.
3. Create projects with a name, description, engineering owner, product owner, delivery start/target dates, and a primary team. Size the primary team's remaining work and add a separate estimate and deliverable for each dependency team. Lower priority numbers are scheduled first, then earlier deadlines. In **Projects → Group by → Team**, each project appears under every contributing team with that team's effort, completion date, and outlook. Team totals sum only their own contributions. Use **Edit effort** to update a single team's estimate; projects without estimates appear under **Needs team sizing**. Use **Open plan** to view the full project plan, missing planning details, and the target-versus-forecast delivery timeline. Owners are free-text planning contacts; setting an owner does not change workspace permissions.
4. Open **Resources** on any project/team row, **Project resources** on a team card, or **Resource allocations** in the sidebar. Choose a project, contributing team, and month to see each position's available effort, work on this project, other project commitments, unused capacity, and full monthly position cost. **Assign resource** sets a share of project-available capacity and date window, switching only that project's selected team to **Assigned positions**. Edit or remove assignments, change team effort, or edit the underlying position. Switch back to **Automatic team capacity** to resume priority scheduling; saved assignments remain inactive until re-enabled.
5. In **Projects → Open plan → Add milestone**, define each delivery checkpoint's name, deliverable/acceptance criteria, owner, target date, and status. Scope it to one team or all participating teams, then set the cumulative percentage of current remaining effort needed to reach it. For example, a 50% checkpoint on an eight-person-week estimate is reached after four person-weeks of allocated work. View milestone forecasts and risks in the delivery plan; export that project's milestones to CSV. Complete milestones with a recorded date, and separately update remaining team effort as work is done.
6. Review team capacity gaps in **Hiring plan**. Open milestone targets and final project deadlines both inform the required capacity. Create proposals, edit roles/costs, then convert proposals into planned hires. Proposals have no financial or delivery impact before conversion. Explicitly assign new hires to any work using assigned-position mode.
7. Add software, recruiting, equipment, and other costs in **Financial forecast**. Filter by team and view monthly, quarterly, or yearly expense.
8. Create independent alternatives or read-only review snapshots. Compare spending over the scenarios' overlapping months; delivery and headcount retain each scenario's horizon.
9. Import validated CSVs through Settings or export CSV/XLSX reports. CSV team references accept an unambiguous name, stable ID, or code. Workbook sheets include a team directory with IDs/codes, monthly forecast, cost detail, capacity, delivery, staffing gaps, warnings, assumptions, saved resource assignments, position capacity, monthly position contributions per project/team, project plans/owners, team estimates/deliverables, and milestones. Resource CSV exports contain all scenario contributions. Comparison workbooks include each scenario's monthly values, milestone forecasts, and assumptions.

The overview budget uses labeled bars with amounts and percentage shares rather than a color legend. It shows the five largest teams, an aggregated remainder, and shared costs separately. Expand to see every named team in a scrollable list. Archived teams' financial obligations remain included. Team codes are unique within a scenario, including archived teams; duplicating a team clears its code so you can give the copy a new one. Existing plans without codes remain valid.

### Financial and comparison exports

In **Financial forecast**, **Export table CSV** follows the selected team and monthly/quarterly/annual period. **Export monthly detail CSV** lists each position or expense cost line for that team across the full forecast horizon, with source IDs, original currency amounts, USD amounts and completeness. Unknown costs remain blank with an incomplete flag. Both include scenario ID/revision, calculation version, scope and planning assumptions. The detail file includes full assumptions JSON on its first cost row to avoid repeating a large payload on every line; other rows reference the same scenario.

In **Scenarios**, choose **Financial summary** or **Delivery by team** under **Comparison CSV contents**, then use **Export comparison CSV**. Summary CSV matches the comparison table's shared months, known spend and delta against the active plan, and includes each scenario's own horizon-end headcount/FTE, hiring gaps, completeness and assumptions. A non-overlapping period leaves comparison amounts blank. Deltas are marked incomplete when either plan has missing costs; differing calculation versions remain explicit. Delivery CSV lists each project/team's own effort, target, completion and remaining work. Scenario IDs distinguish identically named plans. Nested assumptions are retained in a JSON column alongside readable core settings.

**Export comparison XLSX** includes the same summary and delivery comparisons plus monthly comparison detail, milestones and flattened assumptions. Cost sums and deltas use decimal arithmetic. CSV and workbook values are verified through decoded exports and the local/shared application workflows; browser file download behavior remains a separate release check.

### Importing compensation

The position CSV template accepts employment kind, salary, bonus/employer percentages, annual full-time benefits, hourly rates and committed paid hours, monthly contractor fees, recruiting/equipment costs and ramp-up days. Unknown or duplicate columns are rejected, so misspelled financial fields cannot silently disappear. The preview shows the resolved employment and compensation terms before saving.

Blank optional values default to employee, planned status, 1 FTE, no end date and the scenario's ramp-up assumption. Bonus, employer contributions, benefits and one-time costs default to zero. Contractors default to hourly billing with 40 committed paid hours per week. Blank salaries/rates remain unknown; explicit `0` means zero. Supply your own contractual inputs and review the preview. Imports add records; they do not update or deduplicate existing positions.

Earlier imports ignored additional compensation columns. Review any plans imported with those columns against their source files and correct existing positions; importing the same file again would add duplicate positions. Stored plans and snapshots are not automatically rewritten.

## Roadmap and projections

Open **Roadmap** in the sidebar or **Projects → View roadmap** for the portfolio timeline. Group by project or contributing team, search names/owners/milestones, filter by team or project outlook, and choose a monthly or quarterly scale and visible date window. All matching projects remain listed even when their dates fall outside the window. Planned and forecast windows have separate bars; dashed forecasts mean work is unfinished at the model horizon. Diamonds mark milestone targets and circles mark forecast or recorded completion dates. Select a project row to inspect its dates, owners, team estimates, and milestones, then open its plan or resource allocations.

Project rows wait for every participating team's effort to finish. Grouped team rows show each team's own effort and completion, including its contribution to all-team milestones. The outlook filter always selects whole projects. The delivery projection counts each active project once, including when grouped by team.

The projections show month-end headcount/FTE, monthly available/scheduled capacity, monthly or cumulative engineering expense, and cumulative target-versus-forecast project completions. Select a point or use **Inspect month** to see values. Cumulative costs always start at the scenario's first month, even when the visible window starts later. Proposed hires remain excluded until converted into positions. Missing compensation or FX leaves known costs visible with an incomplete-forecast warning.

The workload heatmap uses the same utilization scale for every named team, with percentages in each cell; it does not require unique team colors. Select a team/month cell to inspect available, scheduled, and unused person-weeks and open that team's resources. A dash means no available capacity; zero percent means available capacity with no scheduled work. Project searches and outlook filters affect the roadmap and delivery counts only. Workforce, costs, and workload retain the selected team's full commitments. Organization costs include shared expenses; individual-team costs exclude shared expenses. Archived projects are excluded from delivery counts while financial obligations remain included. Roadmap and monthly projection tables and CSV exports provide alternatives to the charts.

## Planning workspace

The **Planning workspace** in the sidebar contains four sections. Existing plans load unchanged; all new input collections are optional. New local demo workspaces include fictional departments, initiatives, budgets, effort ranges, and a team handoff. Existing saved demos are not overwritten.

- **Planning review:** Capture a named approved baseline before changing the plan, then compare calendar-day delivery drift and remaining effort. Baselines preserve the forecast dates, effort, capture date, and engine version. Check in each project/team with a review date, remaining person-weeks, and a note. Check-ins append history, advance the scenario review date, and schedule all remaining work from that date. Review dates cannot move backward through a check-in; estimates not reviewed at that date are flagged. A changed expected estimate clears its old range so stale bounds are not silently reused. Historical financial costs remain forecasts, not actuals. Complete milestones with actual dates in the project plan separately.
- **Bottlenecks and dependencies:** Review relevant constraints, shared team commitments, assigned-resource restrictions, role requirements, hiring timing, and missing capacity. Use What-if to measure causality, rather than treating every shared commitment as the cause. Add, edit, or remove a handoff from a specific project/team to a predecessor team's completion, all teams in another project, or a milestone. Work becomes eligible the day after completion plus a calendar-day lag and consumes capacity on working days. Circular handoffs and invalid references are rejected. Archived/unfinished predecessors leave dependent work unresolved. Completed milestone dates can release a handoff; a blocked milestone remains a warning whose forecast assumes resolution.
- **Portfolio & budgets:** Create/edit departments and initiatives with accountable owners. Assign teams through Edit team and projects through Edit project. Department cards collapse and show selected-month headcount, FTE, and capacity plus horizon costs. Shared projects may appear in several departments; they are unique in the project list. Save named department/initiative filters within the scenario. Department costs include every team's commitment regardless of the initiative project filter. Individual-team/department totals exclude organization-wide shared expenses.
- **What-if & ranges:** Preview extra full-time hires with explicit roles/compensation, effort scaling, priority changes, target shifts, and delays to existing planned hires. Project selection scopes effort/priority/deadlines; team selection scopes effort/hiring. All affected projects are recomputed. Nothing is written until an editor saves a named independent alternative; viewers may preview and export. A stale preview must be recalculated before saving. Fixed assignment, leave, and effective-change dates do not move automatically with hire dates. Optimistic/expected/pessimistic effort cases use entered bounds, falling back to expected effort when absent; they are sensitivity cases, not probabilities. Total payroll can remain unchanged across cases while delivery and allocated project costs move.
- **Availability & hiring:** Override a team's availability for a month, add individual leave/on-call exceptions using inclusive dates and a remaining-capacity factor, and track planned-hire recruiting stages. Monthly overrides replace team defaults; position exceptions multiply that capacity and cannot overlap for one position. Compensation is unchanged by these delivery constraints. Stages are descriptive: planned positions contribute from their start date, while proposals stay excluded. Set an exact required position role under Planning review → Effort & role; both automatic and assigned work honor it.

**Project costs** allocate each position's salary, bonus, employer contributions, benefits, and contractor costs using scheduled project work divided by paid FTE working weeks for that team/month. Paid-week denominators follow effective transfers and FTE. Non-project reserved time (including leave/ramp-up), available-but-unused capacity, onboarding, and unallocated shared expenses remain separate. Currency conversion and missing-cost warnings come from the same forecast. Direct expenses can be assigned once to a project in Financial forecast. Allocations and residual buckets reconcile to known organization costs to the cent. This is a planning convention, not a timesheet or accounting allocation. Project budgets are USD amounts for the forecast horizon; unresolved work beyond that horizon has no invented cost. A complete cost input does not imply the project finishes within the horizon.

Captured baselines and progress history are append-only in local persistence and in the PostgreSQL migration. Add a new baseline or corrective check-in rather than rewriting history. Scenario copies preserve that history independently. The XLSX export includes review drift, bottlenecks, budgets, cost allocation, departments, initiatives, saved views, dependency records, availability exceptions, progress history, baselines, and effort assumptions. CSV import templates accept optional estimate ranges/roles, hiring stages, and direct-expense project references. CSV imports add records; they do not overwrite existing estimates or post progress check-ins.

## Business units and project themes

Each project can have one accountable **business unit** and one **primary theme**, independently of its engineering teams, department, and initiative. Set these in **Projects → Edit project**. Manage business units (with owners) and themes (with descriptions) under **Planning workspace → Portfolio & budgets → Investment by business unit and theme**. You can add custom entries, rename them, and remove entries once no project or saved view references them.

Starter themes are **Protect revenue**, **Revenue generator**, **Growth**, **Operational efficiency**, **Risk & compliance**, and **Strategic enablement**. Existing projects remain unassigned until you classify them. Starter choices are offered to older plans without rewriting saved inputs; choosing or customizing them stores the catalog in that scenario. New plans include their own catalog, and copied scenarios remain independent.

Project lists and the roadmap can be filtered by business unit and theme, including unassigned projects. Portfolio saved views retain both filters. The investment table switches between business-unit and theme rollups, showing project counts, active remaining effort, allocated costs, set budgets, and missing-budget counts. One primary theme ensures each project is counted once in a rollup, even when several engineering teams contribute. These project filters do not change department staffing totals, the organization cost reconciliation, or roadmap workforce/cost projections. Classification does not change scheduling, priority, headcount, or salary.

CSV investment exports use the current filtered project list. Roadmap exports, project plan sheets, project budgets, review reports, and cost-allocation exports include named classifications. XLSX workbooks also contain business-unit/theme directories and investment rollups. These optional fields use the existing scenario JSON persistence, so no additional SQL migration is needed for this feature.

## Model conventions

- `calculateForecast(inputs)` is a deterministic TypeScript function with version `2.1.0`. It does not mutate inputs, fetch rates, or depend on the current clock. Inputs without resource assignments or milestones retain the original automatic scheduling behavior. Existing plans remain valid without the new optional project metadata; no saved owners, primary teams, or milestones are invented during loading.
- A person-week is five fully available working days. Capacity is `FTE × monthly team project availability × position exception factor × ramp factor ÷ 5` on Monday–Friday. Availability reserves maintenance, meetings, leave, and other work; no additional public-holiday calendar is applied.
- Ramp-up increases linearly across calendar days from `1 / rampDays` on the first day to full productivity. A zero-day ramp is immediately productive.
- Positions are active on both their start and end dates. Transfers, compensation/currency changes, and FTE changes apply inclusively on the effective date. Only one change record per position/date is allowed.
- By default, each team's capacity is consumed by eligible projects in priority/deadline order, with work attributed proportionally to each available position. Optional explicit assignments reserve position shares for a project/team before automatic work. An assignment of 50% on a 1.0 FTE position with 70% team availability delivers 0.35 effective FTE before ramp-up. Only positions currently belonging to the team contribute; transfers, employment dates, ramp-up, and inclusive assignment dates apply. Unused capacity returns to the automatic pool when assigned work has not started, finishes, or uses less than its reservation. Work is assumed divisible and parallelizable within a team. Explicit dependency handoffs gate eligible work across the portfolio. Optional required roles match position roles case-insensitively. Individual skill optimization and coordination overhead are not modeled.
- Overlapping manual reservations cannot exceed 100% of a position's project capacity. Validation uses reservation dates, project start dates, employment dates, and transfers; it conservatively checks reservations without predicting when work will finish. Set explicit end dates for sequential manual assignments. Archived projects and automatic-mode saved assignments do not reserve capacity. Assignments change delivery, not compensation or headcount. Position costs in the resource drill-down are full team/month costs, not duplicated charges to projects.
- Staffing gaps search for additional FTE starting `hiringLeadDays` after the scenario review date (or forecast start when unset), using the default ramp-up. Required-role work is excluded from generic FTE recommendations; add matching positions in What-if to evaluate it. Handoffs use the same portfolio simulation, and an upstream bottleneck may make adding capacity to one downstream team ineffective. Values round upward to 0.1 FTE and whole hires. The search is bounded at 1,024 additional FTE; impossible or out-of-bound cases return an explanation. Deadlines outside the horizon do not drive hiring recommendations. If explicit assignments miss a deadline, the team shows an explanation to review assignments instead of assuming unassigned hires can deliver that work.
- Headcount and contracted FTE are measured at month-end. Available and scheduled effort accrue throughout the month. A position ending before month-end can therefore incur cost and contribute capacity while having zero month-end headcount.
- Salary = annual full-time base × contracted FTE ÷ 12, prorated by active calendar days in each month. Bonus and employer contribution percentages apply to base salary. Benefits scale with FTE. Ramp-up and project availability do not reduce pay.
- Hourly contractors use committed weekly paid hours divided across five working days; these hours are not multiplied by FTE again. Monthly contractors use the committed fee, prorated by active calendar days.
- Recruiting/equipment costs accrue on the position start date. One-time expenses accrue on their date; monthly expenses prorate by active calendar days. Archived teams retain obligations; archived projects stop consuming capacity.
- FX is USD per source-currency unit, specified separately for every month. USD is always 1. Missing FX or compensation produces incomplete forecasts, with known costs shown separately from warnings. If compensation becomes known partway through a month, the known portion accrues while the earlier unknown portion remains incomplete. Monetary line items round to cents before monthly totals, using decimal arithmetic.
- T-shirt sizing resolves to stored person-weeks. Changing defaults never rewrites existing estimates. Switching an estimate to a different size resolves the new mapping.
- A project's forecast delivery is the latest completion of its participating teams. If any team's work is unfinished, project completion remains beyond the horizon. Primary/dependency labels describe accountability and contributions; they do not themselves change priority or create handoffs. Add explicit dependency records to sequence work.
- Milestones observe the same daily capacity simulation. Each open checkpoint requires its percentage of the scoped team's current remaining estimate; an all-team checkpoint waits for every participating team. Percentages are cumulative, not additive: 25%, 50%, and 100% checkpoints consume the same work once. Changing an estimate recalculates the checkpoint's required effort. Milestones do not add salary, costs, or headcount. Targets must be within the project's start/target dates; team-scoped milestones require that team's estimate. Reassign or remove a scoped milestone before removing its team estimate.
- Open milestone target dates inform staffing-gap searches along with final delivery deadlines. Completed milestones use their recorded dates and do not generate hiring needs. Marking a milestone complete does not subtract remaining work or reconcile actual spend. A blocked status is a visible planning risk; its capacity forecast assumes the blocker is resolved, without automatically scheduling or quantifying its delay. Archived project milestones are excluded from forecasting; recorded completion history is retained.
- Scenarios store independent aggregate inputs. Snapshots pin their calculation version as well as immutable inputs. `calculateScenarioForecast(scenario)` uses the pinned version for snapshots and the current version for editable plans. Historical snapshots without version metadata retain `2.0.0`; snapshot copies preserve their source version. Editable copies and what-if alternatives use `2.1.0`. What-if recalculates both sides on the current model to avoid attributing a model correction to the proposed change. Scenario comparisons identify differing versions, and financial CSV/XLSX exports include the version.

Version `2.0.1` preserves known salary accrual when earlier compensation in the same month is unknown. For example, a $120,000 annual salary plus 20% employer costs, known from January 16 onward, produces $6,193.55 of known January expense and an incomplete flag. Historical `2.0.0` snapshots retain their original $0 known total for this case. Duplicate the snapshot into an editable plan to apply the correction; the original review remains unchanged. Future engine changes must preserve supported historical behavior and extend the database version contract. Unsupported versions fail explicitly rather than being silently recalculated.

Version `2.1.0` adds effective-dated bonus, employer contributions, benefits, contractor billing mode, hourly rates, committed hours and monthly fees. Changes apply inclusively on their date and retain daily proration, FTE, transfer and currency rules. Versions `2.0.0` and `2.0.1` ignore these formerly unrecognized change fields, preserving historical reviews, including extra fields retained in their original inputs. Both local and shared repository reads validate reviews using their pinned interpretation without rewriting stored inputs; editable copies must pass the current field contract before saving. Fully costed sample results without these changes match both prior versions apart from the version label.

Forecasts are engineering expense accruals, not payroll, statutory tax calculations, cash-flow statements, or equity accounting. Actual-spend reconciliation, live accounting integrations, automatic role-mix recommendations, and native app releases are outside this version.

## Persistence and architecture

- `app/`: Expo Router routes and app shell entry.
- `src/domain/`: typed inputs, validation, date-only arithmetic, forecast engine, sample data, CSV/XLSX transfers.
- `src/data/`: local and cloud repositories, selected scenario/workspace persistence, save/error handling.
- `src/screens/` and `src/ui/`: React Native screens, forms, tables, charts, and small web adapters.
- `supabase/migrations/`: PostgreSQL workspace isolation, invitation acceptance, atomic scenario copying, revision-checked saves, immutable snapshots, and an append-only audit log with before/after inputs.

Scenario inputs are stored as a validated, versioned JSON aggregate in each database scenario row. This keeps all related teams, positions, estimates, and assumptions consistent in one transaction. UI saves are explicit; conflicting revisions show an error and require reloading the latest plan. Realtime co-editing and offline synchronization are not implemented. Local demo storage is not a substitute for shared access control or a server backup.

Editor actions are tied to their account, workspace, selected scenario and revision. A retained form callback cannot write after its context changes; it must be reopened. Screen drafts reset on scenario/account/permission and project/team navigation changes. A revision-only update preserves the typed draft and rejects a stale save, while a normal token refresh for the same account leaves valid drafts usable. These client checks supplement database permissions and revision checks.

Shared web forms expose one named modal and activate focus containment and Escape handling immediately. Closing a form returns focus to its opener. Web checkboxes use native HTML controls with checked/disabled state; every field is locked during a save, and a failed save keeps the draft available for correction/retry. Five component tests cover these behaviors. A dedicated browser keyboard test is included but remains unrun under the current browser restriction.

## Verification

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run format:check
npm run schema:check
npm run test:integration
```

Unit tests cover calculations, import validation, local persistence, snapshot independence, roadmap grouping and date geometry, unique project completions, projection reconciliation with financial totals, portfolio handoffs/cycles, role constraints, dated availability, progress reforecasting, immutable history, effort cases, independent what-if changes, and exact cost-allocation reconciliation. React component tests cover account/workspace isolation, startup and render-error recovery, and a connected workflow through team/project forms, hiring, scenario comparison, snapshots and decoded XLSX exports. That workflow uses the real local repository and calculation engine with in-memory storage; it does not replace a browser test.

PGlite database tests execute migrations 001–002, 005–006 and 008 and authorization rules with simulated identities without Docker. The local Supabase integration suite exercises all migrations with real Auth, email links, permissions, concurrent writes and validation. It also exercises the application's CloudRepository through real save/load/copy/audit calls, pinned snapshot versions, reference-case financial exports and revoked sessions. Null revisions are rejected by every revision-checked RPC without writing plan or audit data. Settings component tests verify stale administrative responses, role changes, failed-load retries and import previews tied to their source scenario and revision. Financial/what-if tests cover scenario switches, removed team filters, matching CSV totals and comparisons against historical snapshots. The demo browser journeys expect an unconfigured/demo web export and exercise creation, staffing, snapshots, imports, exports, deep links and compact navigation. The prepared shared-backend browser journey and hosted release configuration remain separate verification requirements; see [release evidence and remaining checks](docs/production-readiness.md).

`tests/integration/sharedWorkflow.spec.ts` also runs the actual app shell, forms and planner provider against local Supabase in jsdom. It verifies email sign-in via the local Auth response, workspace creation, compensation/expense persistence, UI conflict/reload, snapshot selection across remounts, owner invitation creation, viewer acceptance/read-only controls, matching CSV/XLSX totals, and access revocation. It replaces platform storage, router navigation, icons and file delivery; it does not navigate to the frontend origin or claim live-browser coverage. Test users and workspaces are disposable and cleaned up. Onboarding regression tests cover account-specific invitations/drafts, failed requests and retries, and sign-out failures.

### Shared browser workflow

With local browser access available, run:

```sh
npm run backend:start
npm run build
npx playwright install chromium
npm run test:e2e:shared
```

This separate Playwright configuration requires the shared Supabase export at port 4173; the six demo journeys use `npm run test:e2e` and an unconfigured/demo export. The shared journey creates disposable local owner/viewer identities, requests sign-in links through the UI, follows their actual Auth redirects, creates a workspace, confirms assumptions, sizes a project, converts a hiring proposal, downloads and parses CSV/XLSX, checks a two-tab revision conflict, preserves a snapshot across reload, manages viewer access, and verifies browser back/forward navigation and sign-out. It checks a $36,900 baseline against a $66,900 staffed alternative and matching review snapshot. Privileged keys stay in the Node fixture process; the browser uses the normal public app. Cleanup derives workspace ownership from the disposable owner and removes only those fixtures.

The Supabase CI job builds the configured app and runs this shared browser journey before its recovery drill. The journey currently passes TypeScript and Playwright discovery, and its mailbox/fixture helpers pass real backend tests, but the browser journey itself has not run during the initial local verification. Listing a test is not browser verification. See the release status for the remaining gates.

The npm overrides update the Expo fingerprint tool's `minimatch` dependency and ExcelJS's `uuid` dependency to patched compatible APIs. ExcelJS uses the `uuid.v4` API. The production build and XLSX round-trip tests exercise these dependencies.

## Deployment

Build with the public Supabase environment variables set, then publish `dist/` to a static host with HTTPS. Serve existing assets normally and rewrite navigation paths to `index.html`. `public/_redirects` and `_headers` support hosts using those conventions; `vercel.json` provides Vercel routing and security headers. Use `npm run build:production` and output directory `dist`. The release check rejects missing, partial, local or insecure backend configuration and privileged keys; ordinary `npm run build` still supports local development and demo exports.

After deployment, add the exact origin to Supabase Auth redirect URLs. Smoke-test sign-in, invitations, owner/editor/viewer access, a conflicting save in two sessions, snapshots, and exports. Configure database backups through your hosting provider. Avoid logging forecast payloads or compensation in telemetry. No remote project has been provisioned or deployed by this repository.

Apply all eight migrations before deploying this client. Migration 005 adds snapshot version metadata and the versioned copy RPC without rewriting historical reviews; the original copy RPC remains available and pins new snapshots to `2.0.0`. Migration 006 rejects null revisions for saves and alternative creation. Migrations 007–008 validate the extended compensation terms and enable calculation version `2.1.0`, while preserving the prior input contract for `2.0.0`/`2.0.1` snapshots. Migration 007 validates existing editable plans and stops if newly recognized fields have invalid values; repair those plans explicitly before retrying. Historical snapshots are not rewritten, and an editable copy must satisfy the current contract. Once `2.1.0` snapshots exist, rollback builds must understand that version. Keep a verified version-aware build for rollback, or use a reviewed forward fix.

See [production-readiness evidence and remaining release checks](docs/production-readiness.md). Local test results do not establish hosted production readiness.
