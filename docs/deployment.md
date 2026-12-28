# Deployment and rollback

Deployment requires a chosen HTTPS host, Supabase project, email provider, service owner and finance approver. None is provisioned by the repository. CI validates code against disposable local services; it does not automatically deploy or alter a hosted database.

## Environment contract

| Value                               | Required use                                                                |
| ----------------------------------- | --------------------------------------------------------------------------- |
| Node.js 24.15+ (24.x)               | Reproducible build runtime; install with `npm ci`                           |
| `EXPO_PUBLIC_SUPABASE_URL`          | Exact HTTPS hosted Supabase API URL                                         |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY`     | Publishable or legacy anon key for that project                             |
| Supabase administrative credentials | Protected migration environment only; never client variables or public logs |

The two public values are embedded at build time. Changing them requires a rebuild. Use a clean release checkout without local `.env` overrides. `npm run build:production` rejects missing/partial configuration, local or insecure backend URLs, and privileged keys. It also inspects the resulting Expo export for the expected public settings in the compiled JavaScript, referenced scripts and styles, the SPA fallback and the repository’s response header policy. These checks run offline. They cannot prove connectivity, project ownership or correct authentication.

## Prepare staging

1. Create an isolated Supabase staging project. Configure email Auth, an email delivery provider, exact Site URL/allowed redirect origins and appropriate rate limits. Do not allow development callback URLs in production unless explicitly needed.
2. Review [Supabase's production checklist](https://supabase.com/docs/guides/deployment/going-into-prod), project security settings and backup capabilities. Confirm `pg_jsonschema` is available for the migrations.
3. Authenticate the Supabase CLI in a protected terminal and link the intended staging project. Check the project reference before every migration operation. Do not paste credentials into shell history or repository files.
4. Review pending migrations before applying them:

```sh
supabase migration list --linked
supabase db push --linked --dry-run
```

5. After the project and backup are verified, apply pending migrations with `supabase db push --linked`. Apply them in filename order. Never run a reset against persistent data or edit migration history to suppress an error.
6. Set the two public build variables for staging, then build:

```sh
npm ci
npm run verify
npm run build:production
```

7. Publish `dist/` to the staging HTTPS origin. Serve assets normally and rewrite navigation requests to `index.html`. Existing [Vercel configuration](../vercel.json), [redirects](../public/_redirects) and [headers](../public/_headers) provide supported host conventions; verify the actual response behavior on the chosen host. The local preview server is not a production service.
8. Keep the tested `dist/` and its public build environment in place. Set `PLANNER_WEB_ORIGIN` to the exact published HTTPS origin in the release job, then run `npm run deployment:check`. The command makes unauthenticated GET requests for all eleven planner routes and the local export’s JavaScript and CSS files. It rejects redirects, missing policies on HTML, unexpected content types, stale assets and fallback pages that differ from the build. The comparison expects unmodified text after HTTP decompression. Hosts injecting markup or rewriting static files will fail this check. Keep this command out of untrusted pull-request jobs.
9. Run the hosted scenarios in the [release checklist](release-checklist.md) with synthetic staging accounts. The automated local fixture helpers intentionally refuse hosted targets; do not weaken those guards to run staging tests.

## Migration and version compatibility

All nine migrations are required. Migrations 003–004 enforce the JSON field and relational contract; 005 pins snapshot versions; 006 rejects null revisions; 007–008 support effective compensation and engine `2.1.0`. Apply 009 before releasing a client that saves `2.1.1` snapshots. This migration extends the allowed version list without changing historical plans. Migrations 003 and 007 validate existing data and stop on invalid plans. Investigate and explicitly repair editable input data before retrying; do not rewrite historical snapshots or disable validation.

Future migrations must be tested against existing plans and supported historical snapshots. Record expected lock/load impact and a recovery path. A database migration is not undone by reverting the web bundle. Prefer compatible additions and a reviewed forward fix over destructive rollback.

## Release production

Use the tested commit and reviewed lockfile. Repeat migration review against the production project, with a verified backup and named operator. Build the same commit with production public configuration, publish an immutable static deployment, and record its deployment ID, commit SHA and migration versions. Keep staging and production public configuration distinct.

Verify Auth email delivery, invitation acceptance, all roles, revocation, conflicts, snapshot versions, export totals, deep links and headers on the production origin using synthetic data. Enable monitoring and backup retention, then attach evidence and approvals to the release record. Do not describe an unverified deployment as production-ready.

## Rollback

For an application regression, select the retained verified deployment for the same backend. Confirm it can interpret every stored review version, including `2.1.1`, `2.1.0`, `2.0.1` and `2.0.0`. Test its sign-in, read and save paths on staging before promotion. A pre-versioning client is not a safe fallback once current reviews exist.

For schema/data incidents, stop the rollout and preserve evidence. Use a reviewed forward migration or the [verified recovery procedure](recovery.md). Never test a restore on the live database. Record any data-loss window and require the service owner to authorize actual recovery. After rollback, repeat the affected smoke tests and record the incident in the release history.
