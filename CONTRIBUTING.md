# Contributing

Start with the [README](README.md) and [local development guide](docs/local-development.md). Use Node.js 24.15+ (24.x), install with `npm ci`, and use fictional data in tests, screenshots, issues and pull requests.

## Change workflow

1. Create a focused branch (`codex/` is used by the agent workflow; other contributors may use a descriptive branch name).
2. Keep calculation logic in `src/domain`, persistence in `src/data`, and screen state in the UI. Prefer an independent scenario for exploratory planning changes.
3. Add a regression test that reproduces a behavioral bug or verifies a new boundary. Pure tests are preferred for formulas; permission and transaction changes also need real Supabase integration coverage.
4. Update the affected guide and `CHANGELOG.md` in the same change. Record expensive architectural decisions in an ADR when a new decision is made; do not invent historical rationale.
5. Run `npm run verify` and the relevant checks in [testing](docs/testing.md). Report checks not run and why; test discovery is not execution.
6. Open a pull request with the problem, resulting behavior, evidence, migration implications and rollback compatibility.

## Financial and schema changes

Preserve date-only arithmetic, decimal money, incomplete-cost warnings and exact allocation reconciliation. Do not introduce market salary or tax defaults. Existing snapshots must retain their pinned behavior; extend engine dispatch and database version validation together. Changing a sizing mapping must not silently rewrite resolved project effort.

Do not edit an already applied migration to repair a production schema. Add a reviewed forward migration and test it against representative existing plans. The generated schema check protects the committed field contract; update its generator and tests deliberately when introducing a new contract. Review migration validation failures as data problems, not reasons to disable validation. Never run `supabase db reset` against persistent shared data.

## Review expectations

- Protect workspace isolation, owner-only administration, immutable reviews and revision checks.
- Demonstrate before/after behavior and matching UI/export totals for financial changes.
- Exercise keyboard interaction and accessible table alternatives when changing UI workflows.
- Keep secrets, real compensation, email links and production payloads out of public artifacts.
- Review lockfile changes and automated dependency updates; no automatic merge is configured.

For a vulnerability, use the private channel in [SECURITY.md](SECURITY.md), not a public issue. The repository has no selected open-source license; agree on licensing before distributing a derivative.
