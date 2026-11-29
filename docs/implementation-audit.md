# Implementation and completion audit

Audited 2026-11-28 against the Engineering Headcount and Financial Planner plan, planning extensions, efficiency objective and local Supabase setup. This audit does not certify production readiness. The AI-agent/token discussion remains a proposed extension, not an implemented feature.

## Evidence scope

- Current calculation/application evidence: 307 passing tests in 28 files, TypeScript and Expo web export in `/tmp/headcount-versioned-read-verify.log`.
- Current real backend evidence: 54 passing tests in four files in `/tmp/headcount-shared-browser-integration-final.log`; includes the application repository, connected jsdom workflow, direct RLS/RPC tests and browser-fixture cleanup.
- Latest TypeScript and formatting passed after shared-browser preparation. Playwright discovery loads one shared journey in `/tmp/headcount-shared-browser-discovery.log`. Discovery executes no browser steps.
- Eight local migrations are applied. `.codex/recovery-drill-latest.json` records a consistent local backup/restore with matching data/catalog, permission checks and cleanup. It is not a retained or hosted backup service.
- This audit records local evidence before the initial repository publication. Consult GitHub Actions for subsequent CI results. No hosted deployment is certified by this audit.
- Tests use fictional assumptions. They verify the entered planning model; they do not validate a customer's salaries, benefits, tax rates, FX policy or business outcomes.

## Original requirements

“Local evidence” below identifies the implemented behavior and its verification scope. Every screen still needs current browser verification; passing pure/component/backend tests do not establish visual or browser behavior.

| Requirement | Current implementation and local evidence | Completion limit |
| --- | --- | --- |
| Overview: headcount, capacity, gaps, spend, cumulative cost, delivery risk | `src/screens/Overview.tsx`, forecast and roadmap projection functions; reconciliation/reference tests | Current rendering and interactions unverified |
| Team create/edit/duplicate/archive | `TeamDirectory.tsx`, `Teams.tsx`, shared team forms; team tests and connected creation/edit workflow | Duplicate/archive controls inspected in source; current browser workflow unverified |
| Positions: roles, levels, employment type, currency, FTE, optional names and active dates | Position schema/forms, daily position resolution and forecast; import and position-change tests | Customer inputs still require confirmation |
| Effective transfers and compensation changes | Version 2.1.0, position changes and dated cost allocation; hourly/fixed fees, bonus, benefits, FTE, transfer, currency and partial-period tests | Versions 2.0.0/2.0.1 retain their original interpretation |
| Projects: starts, deadlines, priority and separate team estimates | Project/estimate forms and scheduling; project grouping, allocation and planning tests | Current browser editing/validation remains unverified |
| Editable T-shirt mapping; resolved effort retained | `emptyInputs` defaults XS=1, S=2, M=4, L=8, XL=16; stored person-weeks and mapping-change regression | No silent resizing on assumption changes |
| FTE × availability × ramp; working-day allocation; no duplicated shared capacity | Daily scheduling and resource allocation; overlapping projects, priorities, deadline tie-breaking, zero capacity, transfers and ramp tests | Linear capacity model explicitly disclosed; actual productivity is not inferred |
| Unfinished work beyond horizon | Forecast delivery/remaining fields and warning/outlook displays; zero-capacity and beyond-horizon tests | No invented completion dates |
| Additional fractional FTE and rounded hires using the same simulation | Forecast staffing search; lead/ramp and milestone tests; proposals and conversion tested in connected workflow | Infeasible dates, required roles and explicit assignments remain explained rather than automatically optimized |
| User-selected roles and compensation; proposals excluded until conversion | Hiring forms and forecast status handling; reference workflow verifies no proposal cost and changed delivery/cost after conversion | New shared-browser equivalent is prepared but unrun |
| Salary, bonus, employer costs, benefits, contractors, recruiting, equipment, software/custom expenses | Decimal daily accrual, source-aware cost lines; direct reference and reconciliation tests | Accrual planning only; no statutory payroll, equity accounting or payment calendar |
| Salary prorated by FTE and active calendar days; availability does not change pay | `forecast.test.ts`, `financialPeriods.test.ts`, `positionChanges.test.ts` | Partial months and leap years verified numerically |
| Hourly paid commitments or fixed contractor fees | Contractor accrual and effective billing changes; committed hours/fees independent of delivery FTE | Contract assumptions remain user-entered |
| Monthly source-currency USD conversion; incomplete missing costs | Scenario FX inputs and warning propagation through cost lines, periods, comparisons and exports | Budget FX assumptions, not fetched spot rates or accounting remeasurement |
| No duplicated organization/team/position/shared costs | Decimal cost attribution with source namespaces; deterministic reconciliation of categories, teams, project/residual costs and periods | Allocation of spare-capacity payroll is not realizable savings |
| Monthly/quarterly/annual reports by team/category; headcount and FTE separate | `Financial.tsx`, `financialPeriods.ts`; flows sum, workforce uses period-end balances | Current financial-table readability/browser scope controls unverified |
| Independent alternatives and named immutable snapshots | Local/cloud repositories, transactional RPCs, audit triggers and version pins; copies, revisions, history and immutability tested | Historical read rules preserved without rewriting inputs; editable copies use current contract |
| Scenario comparison of delivery, hires and spending | Shared comparison reporting and CSV/XLSX sheets; common-period, no-overlap, incomplete and mixed-version tests | Different horizons and calculation versions remain visible |
| Administration: membership, assumptions, sizing, roles, FX, import/export | Settings forms; owner-only RPCs; provider/settings race and role tests; confirmation control | Browser input, file-picker and keyboard behavior remain unverified |
| TypeScript, React Native/Web, Expo Router, authenticated SPA and deep-link fallback | Package/config/source inspection; web output `single`, built `dist`, static-server/hosting fallbacks, Auth app shell | Current redirect/deep-link navigation unverified; native releases excluded |
| Supabase Auth/PostgreSQL; owners/editors/viewers; all members see compensation | Eight SQL migrations, RLS, authorized RPCs, actual Auth and direct API tests | Local backend verified; hosted service settings would need their own release checks |
| Scenario/entity persistence and independent copied inputs/assumptions | Scenario JSON aggregates model teams, positions/changes, projects/estimates, expenses and assumptions; repository round trips and clone tests | Persistence is an aggregate model, not separate tables for every nested entity |
| Pure versioned calculation, decimal money, date-only planning | `forecast.ts`, `versions.ts`, date helpers and Decimal; deterministic/nonmutation tests and historical version cases | External inputs are validated; unsupported versions fail explicitly |
| Revision checks, conflict/reload, transactional copies and audit history | Save/clone/alternative RPCs; null/stale/concurrent revision tests; audit records before/after inputs and names | Two-tab browser journey is prepared but unrun; jsdom conflict flow passed |
| CSV templates and validated previews for positions, estimates and expenses | `transfers.ts`, Settings preview; unsupported/duplicate columns, unknown values and stale-scope tests | Current actual browser file selection unverified |
| Detailed CSV/XLSX forecasts/comparisons including assumptions | Real CSV/XLSX generation/parsing in domain/component/backend tests; complete scope and version metadata | Current download delivery unverified; shared journey prepared |
| Required calculation/reference cases | Twenty person-weeks at two positions × 50% availability completes after twenty working weeks; $120,000 + 20% costs $12,000 monthly; edge cases inspected and passing | These are model reference cases, not market compensation guidance |
| Workflow and collaboration checks | Connected local and shared jsdom journeys, real Supabase roles/isolation/concurrency, independent copies and snapshots | Current browser-level end-to-end execution missing |
| Keyboard, readable financial tables, validation/loading/errors and desktop layouts | Five shared-form tests, auth/recovery/provider/settings tests; tables and accessible alternatives inspected | Current keyboard order, screen-reader output, visuals and layout are not proven |
| Runnable app, migrations, sample, automated checks, env template and setup/deployment docs | Source, `dist/index.html`, eight migrations, local sample, npm scripts/CI, `.env.example`, README/recovery/readiness docs | No remote Git/CI or hosted deployment configured; the user requested local setup |
| 24-month default, USD, Monday–Friday, setup confirmation | `emptyInputs`, scheduler/date helpers, USD convention, unconfirmed flag and setup checkbox | Sample financial values are explicitly fictional; blank plans have no market salary/FX defaults |

## Authorized additions

| Addition | Local evidence | Completion limit |
| --- | --- | --- |
| Project grouping and resource drill-down by contributing team | `projectGroups`, `allocations`, Resources/ProjectPlan screens and associated tests | Current browser drill-down/adjustment workflow unverified |
| Project description, engineering/product owners, primary/dependency estimates and milestones | Schema/forms, milestone forecasting, project plan and workbook tests | Owner names are planning contacts, not access grants |
| More than 30 teams without reliance on distinct colors | 36-team tests, unique optional codes, search/pagination, neutral/repeated accents and exact remainder totals | Browser responsiveness and large-list readability unverified |
| Portfolio roadmap and projections | Roadmap geometry/grouping, date windows, accessible table alternatives, cost/workforce/delivery reconciliation tests | Current rendered charts and keyboard inspection unverified |
| Eight planning improvements | Planning/portfolio/what-if/capacity screens; dependency, role, progress, history, ranges, budgets and cost-attribution tests | Range cases are sensitivities, not probability forecasts; native/actual accounting integrations remain excluded |
| Business units and themes | Classification forms, saved filters, roadmap/portfolio/efficiency rollups and exports; multi-team projects counted once | No automatic revenue valuation |
| Find efficiencies/inefficiencies | Efficiency scoped capacity/cost/risk signals, incomplete inputs and what-if links; pure and component tests | Planned capacity use is not observed productivity; reserved time is not labeled waste; cash savings require commitment changes |
| Local Supabase setup and browser testing | Local stack/sample and 54 integration tests verified; shared browser suite and CI configured | Current browser verification was not completed during this local audit |

## Remaining release evidence

This local audit does not establish production readiness. Required release checks include a browser run of the current build, the shared journey, keyboard/focus and file handling, expanded planning controls, financial-table readability, and 30+ team layouts/responsiveness. TypeScript and test discovery do not execute browser steps. See GitHub Actions for results after repository publication.

For a hosted release, select the hosting and Supabase projects and verify production Auth/SMTP/redirects, HTTPS fallback/headers, retained backups/restore, monitoring ownership and rollback on that target. Prepared files and a local recovery drill do not prove these external operational conditions.
