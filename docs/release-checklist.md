# Release checklist and evidence record

Copy this template into a release issue or protected operational record. Complete every applicable item with evidence; an unchecked gate is not a production certification. Use synthetic data in public evidence and keep environment identifiers/logs private where appropriate.

## Release record

| Field                  | Value to record                                                        |
| ---------------------- | ---------------------------------------------------------------------- |
| Commit and release tag | Exact immutable Git SHA and chosen tag                                 |
| Web deployment         | Host, origin and immutable deployment ID                               |
| Backend                | Intended Supabase project reference and migration versions             |
| Owners                 | Release operator, operational responder and finance approver           |
| CI                     | URLs for successful required checks on this exact commit               |
| Recovery               | Backup reference, restore evidence, measured time and data-loss window |
| Rollback               | Retained compatible deployment and tested procedure                    |
| Decision               | Approvers, date, unresolved items and go/no-go                         |

## Code and repository

- [ ] `Release checks`, `CodeQL`, and `Dependency review` pass on the pull request; review open security findings separately.
- [ ] Require these status checks for main, prohibit force pushes/deletion, and use review requirements appropriate to the actual maintainer team. Confirm rules are active in GitHub settings.
- [ ] Enable dependency alerts, secret scanning and push protection where available. Confirm private vulnerability reporting works.
- [ ] Review dependency updates, changelog, migration changes, docs and rollback compatibility.
- [ ] Retain coverage, browser and recovery evidence outside the 14-day CI retention window when needed for a release record. Do not retain credential-bearing traces longer than required.

## Hosted application and financial acceptance

- [ ] Configure HTTPS, asset routing, deep-link fallback, security headers and exact Auth redirects on the intended origin.
- [ ] For a container release, scan the exact target image, confirm the running digest and retain an earlier compatible image. Test a rollback on staging.
- [ ] Run `npm run deployment:check` from the verified build with the intended `PLANNER_WEB_ORIGIN` and public Supabase settings. Record the matching release and HTTP results.
- [ ] Verify production email delivery, expired/reused links, sign-out and error/retry states.
- [ ] Verify owner/editor/viewer/outsider isolation, owner-only invitations, last-owner protection, immediate revocation and compensation visibility expectations.
- [ ] In two sessions, cause a stale edit and verify conflict/reload without lost updates.
- [ ] Create a team, multi-team project and milestone; adjust allocations, identify a gap, convert a proposal and compare delivery/cost changes.
- [ ] Confirm an independent alternative and immutable historical/current snapshots survive reload.
- [ ] Match the [reference financial cases](financial-model.md) across UI, CSV and XLSX; verify incomplete-cost flags for missing compensation/FX.
- [ ] Confirm that unpriced alternatives have no comparable spending difference and that draft or mixed-version comparisons are flagged in both exports.
- [ ] Finance approves availability, scope, sizing, hiring, compensation, employer-cost, currency, FX and expense assumptions. Do not adopt fictional defaults as approved rates.
- [ ] Review keyboard navigation, focus return, labels, tabular chart alternatives, readable large-team tables, desktop and compact layouts, loading and failure states.

## Operations

- [ ] Apply every pending migration after dry-run review and a verified backup; review database security/advisors and capacity.
- [ ] Configure uptime, Auth delivery, database/storage, error and backup alerts with a named responder and linked [runbook](operations.md).
- [ ] Set organization-specific service objectives, recovery time, acceptable data loss and retention; verify them with hosted evidence.
- [ ] Restore an actual retained backup into isolated staging and verify data, roles, Auth settings and an authenticated workflow.
- [ ] Confirm migration 010 on the target. Reload a 2.1.1 review and a 2.1.2 review, then check the monthly FTE and payroll in both workbooks.
- [ ] Exercise rollback to a build supporting every stored engine version.
- [ ] Confirm no secrets, real compensation or raw forecast inputs are in public logs, artifacts, analytics or source control.

## Post-release

- [ ] Run smoke tests on the released origin and record the results.
- [ ] Monitor agreed service signals through the release observation period; roll back or forward-fix if thresholds fail.
- [ ] Update [verification status](production-readiness.md) with the date, commit and evidence. Keep failures and unrun checks explicit.
