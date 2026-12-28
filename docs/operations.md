# Operations runbook

This runbook is a deployment handoff template. Monitoring is not connected by the repository. The service owner must configure the signals below and record actual dashboard, alert and escalation links in a protected deployment record before launch.

## Ownership and signals

Record the production origin, Supabase project, active deployment SHA, release operator, primary/backup responder, finance contact, monitoring links, backup location and rollback deployment. Agree on response targets, uptime objectives, recovery time, acceptable data loss and retention. Do not invent numeric guarantees from local benchmarks.

| Signal to configure                       | Failure meaning                                        | First check                                                       |
| ----------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------- |
| HTTPS uptime and deep-link smoke          | App or routing unavailable                             | Host status, deployment ID, asset/navigation responses            |
| Client startup/save error rate            | Broken bundle, config, validation or backend           | Sanitized error code, affected release, Auth and API health       |
| Auth delivery and sign-in failures        | Email provider, redirects, expired links or rate limit | Supabase Auth/provider logs and exact configured origin           |
| Database health, storage and API latency  | Resource exhaustion or expensive requests              | Supabase metrics, query/connection/load trends                    |
| Backup freshness and restore drill result | Recovery protection may be absent                      | Retention settings, latest retained backup, last verified restore |
| Dependency/security alerts                | New exposure                                           | Advisory impact and available patched version                     |

Collect request identifiers, operation names, commit/version and aggregate timings. Exclude raw scenario inputs, compensation, employee/email identifiers, access/refresh tokens, email links and administrative keys. Establish consent and retention before adding analytics or third-party error reporting.

## App unavailable or stale

1. Compare the active deployment ID with the release record. Inspect host status and asset errors; verify SPA deep-link fallback.
2. Check that the build used the intended public backend origin. Configuration is embedded; changing a host variable alone does not alter an existing bundle.
3. If the failure began with a release, stop further rollout. Redeploy the verified compatible artifact under [deployment rollback](deployment.md).
4. Recheck sign-in, plan read and save. Escalate persistent backend or data symptoms to the service owner; do not reset the database.

## Cannot sign in or accept an invitation

1. Confirm the exact origin is allowed in Supabase Auth and the email provider is delivering. Inspect sanitized delivery status and rate limits.
2. Request a fresh sign-in link. Links are single-use; do not copy tokens into an incident ticket.
3. Confirm the signed-in address matches the invitation. Owners share the app link themselves; creating an invitation does not send an email.
4. Inspect membership through the owner's administrative UI. Never grant broad access or weaken RLS to resolve an isolated login failure.

## Save fails or shows a conflict

1. Preserve the user's draft privately. Record the operation and scenario revision without its payload.
2. A shared plan write stops waiting after 30 seconds. A connection loss or cancellation can occur after commit. Check the latest revision, activity log and existing copies before repeating any action.
3. For a conflict, reload the latest scenario, compare the intended change and reapply it. Do not force an overwrite or remove revision checks.
4. For validation failure, inspect dates, references, assignments and newly recognized compensation fields. Repair the editable input through a reviewed change.
5. For permission failure, verify current membership and selected workspace. Revocation takes effect at the database immediately.
6. If failures affect all users after migration, stop rollout and compare migration history/version compatibility. Use a forward fix or tested recovery, not manual policy disabling.

## Forecast or export appears wrong

1. Record scenario ID/revision, engine version, date horizon, filters and completeness privately.
2. Check resolved effort, priority, dependency/role constraints, assignments, employment/effective dates, availability and ramp-up.
3. Check salary versus contractor terms, FTE, bonus/employer cost assumptions, monthly FX and unknown-cost warnings. Capacity availability does not reduce compensation.
4. Compare matching periods: expenses sum across months, while headcount/FTE are month-end balances. Shared and unused costs remain in organizational totals.
5. Reproduce using fictional inputs and the [model reference cases](financial-model.md). Preserve historical snapshots; an editable copy uses the current model.
6. Escalate an unexplained discrepancy to engineering and finance together. Do not change a published review to conceal a calculation correction.

## Data/security incident or recovery failure

Contain access and rotate exposed credentials through the platform's protected controls. Preserve timestamps and sanitized evidence. Notify the designated service owner privately and use [SECURITY.md](../SECURITY.md) for a product vulnerability. Review exports and audit access as well as live plans.

Follow [recovery](recovery.md) to verify an isolated restore. The local drill deletes its archive and is not a backup service. A hosted recovery must use an actual retained backup and confirm Auth configuration and access policies. Never restore over production merely to test a backup.

## Maintenance and incident record

Review Dependabot/security alerts regularly, run recovery drills at the organization's chosen cadence and after material schema changes, and review this runbook whenever deployment ownership changes. Record each incident's impact, timeline, contributing causes, mitigation, recovery evidence and follow-up actions with owners/dates. Fix the affected guide in the same change as the remediation.
