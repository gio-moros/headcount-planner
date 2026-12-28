# Database recovery verification

## Local drill

With this project's local Supabase stack running, execute:

```sh
npm run backend:recovery-drill
```

The command reads the project ID from `supabase/config.toml`, requires a local Docker Unix socket, and checks that the database container belongs to this checkout. It accepts no database URL or restore-target argument. It exports a PostgreSQL repeatable-read snapshot, takes a custom-format backup from the same snapshot, and restores it into a generated `planner_restore_<uuid>` database inside the local database container. The source planning tables are only read.

The backup contains `public`, `private`, `auth` and `supabase_migrations`. This includes scenario inputs, revisions, audit history, memberships, invitations and authentication records. The temporary directory is private to the operating-system user and the archive is created with mode `0600`. The script removes the archive and scratch database on normal success and handled failure. It writes only counts, a fingerprint, timings and check names to `.codex/recovery-drill-latest.json`; that evidence contains no plan payloads, email addresses, passwords or tokens.

Verification checks:

- Every selected table has matching row counts and content fingerprints from the exact backup snapshot.
- Planner RLS policies, ownership, grants, function definitions, constraints and triggers match the source.
- An owner can create and save a plan, stale revisions fail, and snapshots pin their calculation version and remain immutable. Current compensation terms validate, historical snapshot copies retain their original input contract, and editable copies must satisfy the current contract.
- A viewer can read but cannot save; an outsider cannot read another workspace; anonymous access is denied.
- Permission checks use disposable fixtures in a rolled-back transaction on the restored database.

Schema-specific dumps omit dependencies. The drill creates the required extensions in the scratch database and uses the local stack's existing database roles. Restoring Auth ownership requires the local `supabase_admin` role; the drill does not replace ownership with the caller. These constraints follow PostgreSQL's documented [schema selection and ownership behavior](https://www.postgresql.org/docs/17/app-pgdump.html).

The local CI job seeds a fictional scenario, runs the real Supabase integration suite, builds the shared web app and runs its Playwright journey, then runs the recovery drill and publishes the evidence file. The drill still runs after an earlier test failure when backend startup succeeded. The exact hidden JSON file is explicitly included in the artifact, with 14-day retention; no environment file or raw backup is uploaded. The GitHub Actions workflow runs these checks on pushes and pull requests; inspect its latest result before release.

## Limits and interrupted runs

This is an application-database recovery test, not a retained backup service or a hosted disaster-recovery guarantee. It does not validate recovery of a lost Docker volume, globally defined roles, Supabase service settings, email delivery configuration, signing keys, Storage objects, frontend assets, offsite retention or point-in-time recovery. Its local timings do not establish a production recovery-time objective. The archive is intentionally deleted after verification.

If the process or host is forcibly terminated, automatic cleanup cannot be guaranteed. Inspect only this project's container for a database matching `planner_restore_` followed by 32 hexadecimal characters, and inspect the operating system's temporary directory for `planner-recovery-*`. Confirm the interrupted run owns each artifact before deleting it. Do not remove `postgres`, templates, other projects' databases, or unrelated temporary directories. An abandoned source snapshot session expires after three minutes without a command.

## Hosted release recovery gate

Before launch, the service owner must select the hosted project, required backup retention, maximum acceptable data loss and recovery time. Configure backup protection for that project using the [Supabase backup documentation](https://supabase.com/docs/guides/platform/backups), then restore an actual retained backup into an isolated staging project.

Record the backup timestamp, restored migration versions, elapsed recovery time, plan/revision/audit reconciliation, ownership and RLS checks, and a successful authenticated browser workflow on the restored project. Verify Auth redirects and email delivery separately. Keep protected service credentials in the deployment environment; do not put them in exported evidence or browser configuration. Only declare the recovery target met after that hosted drill passes.

For an application regression, retain and redeploy the last verified static build with its corresponding public backend configuration. Do not roll back database schemas by deleting migrations. Review a forward fix or a verified restore if data or schema recovery is required. Test the deployment platform's rollback command on staging before relying on it during an incident.

Rollback builds must support all calculation versions stored in review snapshots. Once current reviews exist, a rollback build must support `2.1.2`, `2.1.1` and `2.1.0` alongside `2.0.0` and `2.0.1`. A client predating version metadata or the effective-compensation engine cannot faithfully interpret all those reviews. Preserve a verified version-aware build or prepare a forward fix instead of silently reverting the calculation behavior.
