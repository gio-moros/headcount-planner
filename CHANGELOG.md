# Changelog

## Unreleased

- Restrict the four local Supabase services with published ports to localhost in both launchers. Check actual Docker bindings before migrations and keep older stacks intact until a scoped restart.

- Engine 2.1.2 fixes an apparent FTE change when people move between teams. Closing balances now use the contracted amounts before team rounding. Apply migration 010 before saving new reviews. Existing reviews retain their original balances.

- Keep unconfirmed saves visible on the affected plan and warn when a comparison includes it. Validate shared write responses and offer recovery after timeouts or lost confirmations. Add real database and browser checks for recovering a single committed charge.

- Preserve fractional FTE and cents in detailed planning views. Show contractor pay terms in Hiring and Teams, flag unpriced spending in Overview and What-if, and keep the financial table’s period and headings visible during keyboard navigation.

- Speed up staffing searches when many teams are waiting on other teams. The search skips impossible downstream hiring trials and stops each trial once the deadline result is known. CI now checks full results for simultaneous delays across 36 and 100 teams.

- Added a read-only Nginx release image with a separate Compose configuration. CI checks the final runtime for high and critical package findings and verifies the delivered scripts, fonts and images byte for byte over HTTPS.

- Preserve unknown pay when editing a role default, protect saved exchange rates from duplicate codes and reject numeric form entries that would lose precision. Review older zero-salary defaults, hires and rates against the original assumptions.

- Compare the active plan with one alternative or all scenarios. Review monthly and running spending differences, headcount and fractional FTE at matching month-ends. CSV and Excel follow the plan selection.

- Protected concurrent demo saves and copies across tabs with Web Locks. Shared plans now recheck membership while open. Failed saves remain visibly unconfirmed until the planner reloads or a save succeeds.

- Release browser download resources on success and failure. Added coverage for archived dependencies, delays, malformed imports and invalid references. CI now requires every measured domain line and function to run.

- Reconciled fractional FTE in the financial table with monthly exports, fixed overlapping compact project controls and updated packages to Expo SDK 58 recommendations. Use Node.js 24.15 or newer in the 24.x line for the test tooling.

- Engine 2.1.1 corrects half-cent accruals and exact-tenth staffing gaps. Apply migration 009 before deploying this client. Prior reviews retain their results.
- Financial tables and exports now flag incomplete cumulative amounts separately. Project budget balances are withheld when assigned costs are unknown.
- Added a cross-team assignment and milestone browser check and a release export check with synthetic settings. Expanded dependency auditing to include development packages.

- Added a non-root Docker development environment with live refresh, isolated dependencies, safe local Supabase setup and documented lifecycle commands.
- Indexed effective position terms, calendars and cost attribution; preserved complete outputs for the three historical calculation versions while substantially reducing large-portfolio calculation time.
- Added deterministic financial/capacity reconciliation cases, a 36-team real-backend concurrency case, 36-team browser/export coverage, Docker browser checks and versioned performance regression gates.
- Recorded the current system audit and remaining hosted release/scale requirements.

- Added setup, architecture, financial model, testing, deployment, operations, release and contributor documentation.
- Added domain coverage regression thresholds and local documentation checks.
- Split CI into quality, coverage, demo browser and shared Supabase checks, with a required aggregate result and recovery artifacts.
- Added CodeQL, dependency review, dependency update configuration and contribution templates.

## Initial platform

- Engineering headcount, team capacity, hiring and engineering expense planning with per-team project estimates, assignments, milestones and portfolio views.
- Business-unit/theme investment and efficiency analysis with independent alternatives and immutable review snapshots.
- Local demo and Supabase workspaces with roles, transactional copies, optimistic revisions, audit history, validated imports and CSV/XLSX exports.
- Calculation engine 2.1.0 adds effective-dated compensation terms; historical engines 2.0.0 and 2.0.1 remain supported. See the [model contract](docs/financial-model.md).

This is a change record, not evidence of a hosted release. See [release status](docs/production-readiness.md) for verification limits.
