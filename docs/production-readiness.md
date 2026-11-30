# Verification and release status

Updated 2026-11-29. Forma is an engineering expense and capacity planning application. The repository has automated release controls and a verified local Supabase environment. A hosted production deployment has not been selected or certified.

The [system audit](system-audit.md) is the current findings and pending-work record. The [initial implementation audit](implementation-audit.md) preserves the earlier requirement mapping; its pre-publication browser/remote limits are historical. See [testing](testing.md) for commands and boundaries, and [release acceptance](release-checklist.md) for deployment gates.

## Current engineering evidence

- 327 unit/component/PGlite tests, with domain coverage of 95.01% statements, 89.05% branches, 98.05% functions and 96.27% lines. These percentages cover domain modules, not the entire application.
- 55 real local Supabase tests across Auth, PostgREST, database policies/RPCs, CloudRepository and connected workflows. Tests cover owner/editor/viewer/outsider isolation, invitations, last-owner protection, null/stale/concurrent revisions, immutable snapshots, independent alternatives, invalid inputs and revoked sessions.
- A 36-team backend case round-trips 540 KB of scenario inputs and accepts exactly one of two simultaneous same-revision saves. Small-sample read/write measurements are retained separately from correctness assertions.
- Twelve complete forecast contracts across all three supported engines and eight financial/efficiency report contracts preserve pre-optimization results. Measured 100-team calculation time improved from about 25 seconds to about 4 seconds locally. See the audit for hardware, workload and limitations.
- Non-root Docker development startup and container verification, with public-only Supabase configuration, isolated dependencies and preserved existing plans. CI verifies the source-refresh and deep-link browser behavior.
- A consistent local backup/restore drill verifies ownership, data/catalog reconciliation and restored authorization in a scratch database, then cleans it up. It does not demonstrate retained hosted backups.

CI runs quality checks, domain coverage, seven demo browser journeys, shared-backend/recovery checks, performance contracts and Docker verification. Required **Release checks** succeeds only if all six jobs pass. **CodeQL** and **Dependency review** are also required on the protected main branch; direct/force pushes are blocked. Secret scanning, push protection and private vulnerability reporting are enabled. CodeQL and Dependabot reported no open alerts during the audit; continue to review current alerts and updates.

The [pre-audit main verification run](https://github.com/gio-moros/headcount-planner/actions/runs/46324290963) passed six demo journeys, one shared journey, backend tests and recovery; its [security run](https://github.com/gio-moros/headcount-planner/actions/runs/46324290930) also passed. The audit adds a large-portfolio demo journey and Docker/performance gates. Inspect [the audit PR checks](https://github.com/gio-moros/headcount-planner/pull/12) for execution on the changed code. An old green run does not validate a new commit.

## Financial model contract

Salary, bonus and employer contributions accrue over service dates using full-time annual compensation, contracted FTE and active calendar days. Benefits scale with FTE. Contractors use entered committed hours/rates or monthly fees. Recruiting, equipment and custom expenses use their entered dates. Availability, leave and ramp-up affect delivery capacity, not contractual compensation. Unconverted hiring proposals are not costed obligations.

Money uses Decimal arithmetic. Cost lines round to cents before aggregation, and known expense reconciles across month/quarter/year, category, team and project attribution. Headcount and FTE are closing balances, not sums of monthly headcounts. Shared and unused-capacity expenses remain visible without duplication. Scenario-specific monthly USD rates are planning assumptions, not live FX or statutory accounting calculations. Missing compensation or FX marks totals incomplete while retaining known expense.

Engine `2.0.1` corrected partial-month unknown-to-known compensation accrual. Current `2.1.0` additionally supports effective changes to bonuses, employer costs, benefits and contractor billing terms. Historical snapshots pin their original engine interpretation, including earlier behavior; editable alternatives use the current model. Unsupported versions fail explicitly. Copies, comparisons and CSV/XLSX exports identify the engine, and what-if recalculates both alternatives on one version. The indexing changes in this audit preserve these contracts and do not require a new engine version.

The reference cases remain: twenty person-weeks with two positions at 50% availability requires twenty working weeks; $120,000 annual salary plus 20% employer costs is $12,000 per fully active month. See [financial model](financial-model.md) for detailed formulas, scope and rounding.

## Browser and scale boundaries

CI browser journeys exercise planning/hiring, imports, snapshots, CSV/XLSX downloads, conflicts, keyboard dialog controls, compact navigation and a 36-team roadmap/efficiency workflow. The shared journey includes real email-link navigation, financial reference cases, viewer invitations/revocation and sign-out. The Docker journey checks deep links and mounted-source live refresh. These are selected paths, not exhaustive visual/accessibility coverage.

The local frontend origin remains restricted to the automation tools. Local verification did not bypass that restriction; ordinary GitHub Actions runs the browser suites on isolated runners. Manual visual, screen-reader and expanded planning-control review on the intended deployment is still required.

Calculations remain synchronous in the browser. Node timing improvements do not prove uninterrupted interaction on slower hardware, and the small concurrency fixture is not a sustained multi-user load test. Measure the intended portfolio size and devices before setting latency objectives; worker-based calculation/cancellation and further virtualization are follow-up scale work.

## Remaining hosted release gates

1. Select staging/production hosting and Supabase projects, and name engineering, finance and operations owners. Review the actual capacity, compensation, hiring and FX inputs with finance.
2. Apply migrations in order with backups. Do not reset persistent data. Migration 003 validates existing rows; migration 007 validates editable plans against effective-compensation fields. Repair invalid records explicitly. Snapshots retain their original interpretation. The client requires migrations 005–008 for versioned copies, revision guards and compensation changes.
3. Build with only the public HTTPS Supabase URL and publishable/anon key using `npm run build:production`. Configure HTTPS SPA fallback and headers, production SMTP, rate limits and exact Auth redirects. Verify real sign-in and role restrictions on that origin.
4. Configure monitoring and alert ownership, retained backups and a hosted restore rehearsal with agreed recovery-point/time targets. Exercise rollback and record the release evidence.
5. Complete manual desktop/compact, financial-table, keyboard and assistive-technology review, including expanded project, allocation and milestone controls.

Prepared infrastructure files and local tests do not prove these hosted conditions. AI agent/token budgeting, actual-spend reconciliation, payroll/accounting integrations, native releases, statutory tax/equity accounting and automatic role-mix optimization remain outside implemented scope. The public repository also needs an owner-selected reuse license.
