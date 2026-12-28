# Verification and release status

Updated 2026-12-28. Forma is an engineering expense and capacity planning application. The repository has automated release controls and a verified local Supabase environment. A hosted production deployment has not been selected or certified.

The [system audit](system-audit.md) is the current findings and pending-work record. The [initial implementation audit](implementation-audit.md) preserves the earlier requirement mapping; its pre-publication browser/remote limits are historical. See [testing](testing.md) for commands and boundaries, and [release acceptance](release-checklist.md) for deployment gates.

## Current engineering evidence

- 552 unit, component, startup and embedded PostgreSQL tests passed. Application coverage measured 89.58% of statements, 83.85% of branches, 83.61% of functions and 90.22% of lines. Domain modules reached 98.95% statements, 94.93% branches, 100% functions and 100% lines. The browser and real backend suites are tracked separately.
- The client adapter now has a separate coverage requirement for every measured branch, statement, line and function. Controlled responses cover network and authentication failures. The planner context has a separate line and branch requirement.
- 58 real local Supabase tests across Auth, PostgREST, database policies/RPCs, CloudRepository and connected workflows. Tests cover owner/editor/viewer/outsider isolation, invitations, last-owner protection, null/stale/concurrent revisions, immutable snapshots, independent alternatives, invalid inputs and revoked sessions.
- A 36-team backend case round-trips 540 KB of scenario inputs and accepts exactly one of two simultaneous same-revision saves. Small-sample read/write measurements are retained separately from correctness assertions.
- Twenty forecast contracts across five supported engines and eight financial/efficiency report contracts preserve pre-optimization results. Two additional full-output checks cover simultaneous handoff delays at 36 and 100 teams. Measured 100-team calculation time improved from about 25 seconds to about 4 seconds locally. See the audit for hardware, workload and limitations.
- The export check decodes a 36-team workbook in Node. It reconciles 34 periods across monthly, quarterly and annual sheets, including shared costs, categories, closing FTE and headcount. The browser tests exercise real downloads.
- Both local launchers verify that the API, database, administration console and test inbox publish only on 127.0.0.1.
- Non-root Docker development startup and container verification, with public-only Supabase configuration, isolated dependencies and preserved existing plans. CI verifies the source-refresh and deep-link browser behavior.
- A [separate release image](deployment.md#container-release) serves the compiled app. The Quality job compares the artifact with HTTPS responses on an isolated Docker network. The live destination and its authentication still require acceptance.
- A consistent local backup/restore drill verifies ownership, data/catalog reconciliation and restored authorization in a scratch database, then cleans it up. It does not demonstrate retained hosted backups.

CI runs quality checks, application and domain coverage, twelve demo browser journeys, shared-backend/recovery checks, performance contracts and Docker verification. Required **Release checks** succeeds only if all six jobs pass. **CodeQL** and **Dependency review** are also required on the protected main branch; direct/force pushes are blocked. Secret scanning, push protection and private vulnerability reporting are enabled. Review open repository alerts separately. The updated lockfile passes a full npm audit.

Main at `640f936` passed [full verification](https://github.com/gio-moros/headcount-planner/actions/runs/52403121330) and [security checks](https://github.com/gio-moros/headcount-planner/actions/runs/52403121413) after [PR 31](https://github.com/gio-moros/headcount-planner/pull/31). For a newer revision, inspect the [current checks](https://github.com/gio-moros/headcount-planner/actions/workflows/verify.yml) on that exact commit.

## Financial model contract

Salary, bonus and employer contributions accrue over service dates using full-time annual compensation, contracted FTE and active calendar days. Benefits scale with FTE. Contractors use entered committed hours/rates or monthly fees. Recruiting, equipment and custom expenses use their entered dates. Availability, leave and ramp-up affect delivery capacity, not contractual compensation. Unconverted hiring proposals are not costed obligations.

Money uses Decimal arithmetic. Cost lines round to cents before aggregation, and known expense reconciles across month/quarter/year, category, team and project attribution. Headcount and FTE are closing balances, not sums of monthly headcounts. Shared and unused-capacity expenses remain visible without duplication. Scenario-specific monthly USD rates are planning assumptions, not live FX or statutory accounting calculations. Missing compensation or FX marks totals incomplete while retaining known expense.

Engine `2.0.1` corrected partial-month unknown-to-known compensation accrual. Engine `2.1.0` added effective changes to bonuses, employer costs, benefits and contractor billing terms. Historical snapshots pin their original engine interpretation, including earlier behavior; editable alternatives use the current model. Unsupported versions fail explicitly. Copies, comparisons and CSV/XLSX exports identify the engine, and what-if recalculates both alternatives on one version. Since `2.1.1`, monthly USD lines round after conversion and staffing searches use tenths of an FTE. Engine `2.1.2` also consolidates contracted FTE directly from positions so changing teams preserves the total. Project budget balances and running totals disclose incomplete costs.

New workspaces and blank plans require an explicit review during setup. Comparison exports distinguish raw known expense differences from comparable differences. The latter require matching versions, complete pricing in shared months and confirmed assumptions on both sides. Review is independent of final finance approval.

The reference cases remain: twenty person-weeks with two positions at 50% availability requires twenty working weeks; $120,000 annual salary plus 20% employer costs is $12,000 per fully active month. See [financial model](financial-model.md) for detailed formulas, scope and rounding.

## Browser and scale boundaries

CI browser journeys exercise planning/hiring, imports, snapshots, CSV/XLSX downloads, conflicts, keyboard dialog controls, compact navigation and a 36-team roadmap/efficiency workflow. The shared journeys include recovery of a committed expense after a lost response, real email-link navigation, financial reference cases, viewer invitations/revocation and sign-out. The Docker journeys check deep links, mounted-source live refresh and background scenario comparisons. A 100-team test interrupts an active calculation, switches to a one-expense plan, returns to the large plan and reconciles monthly headcount, FTE and spend. These are selected paths, not exhaustive visual/accessibility coverage.

GitHub Actions runs the browser suites on isolated runners. Manual visual, screen-reader and expanded planning-control review on the intended deployment is still required.

Large forecasts use cancellable background calculations in supported browsers. Workbook generation, report derivation and rendering can still affect responsiveness. Measure those operations on the intended devices and run sustained multi-user tests against the selected staging environment before setting latency objectives.

## Remaining hosted release gates

1. Select staging/production hosting and Supabase projects, and name engineering, finance and operations owners. Review the actual capacity, compensation, hiring and FX inputs with finance.
2. Apply migrations in order with backups. Do not reset persistent data. Migration 003 validates existing rows; migration 007 validates editable plans against effective-compensation fields. Repair invalid records explicitly. Snapshots retain their original interpretation. The client requires migrations 005–010 for versioned copies, revision guards, compensation changes, corrected accruals and closing FTE.
3. Build with only the public HTTPS Supabase URL and publishable/anon key using `npm run build:production`. Configure HTTPS SPA fallback and headers, production SMTP, rate limits and exact Auth redirects. Verify real sign-in and role restrictions on that origin.
4. Configure monitoring and alert ownership, retained backups and a hosted restore rehearsal with agreed recovery-point/time targets. Exercise rollback and record the release evidence.
5. Complete manual desktop/compact, financial-table, keyboard and assistive-technology review, including expanded project, allocation and milestone controls.

Prepared infrastructure files and local tests do not prove these hosted conditions. AI agent/token budgeting, actual-spend reconciliation, payroll/accounting integrations, native releases, statutory tax/equity accounting and automatic role-mix optimization remain outside implemented scope. The public repository also needs an owner-selected reuse license.
