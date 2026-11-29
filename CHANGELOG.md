# Changelog

## Unreleased

- Added a non-root Docker development environment with live refresh, isolated dependencies, safe local Supabase setup and documented lifecycle commands.
- Indexed effective position terms, calendars and cost attribution; preserved complete outputs for all three calculation versions while substantially reducing large-portfolio calculation time.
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
