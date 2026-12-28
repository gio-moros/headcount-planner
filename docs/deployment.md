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

## Container release

Use [release Compose](../compose.release.yaml) with Docker Compose 2.24.4 or later. The default [development setup](docker-development.md) is separate and continues to use Expo live refresh. The release target builds the SPA in a clean Linux build stage with the lockfile, then copies the verified static export into a non-root Nginx image. The runtime has no mounted checkout, Node installation, database credentials or package installation step. It serves web files only. Provision Supabase separately.

Run these commands from a clean checkout after preparing the intended backend. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in the process environment first. Both values are public, visible in the final browser application and potentially in Docker build records. Never pass privileged credentials. The build ignores local dotenv files and rejects local Supabase origins. Use a distinct tag for each environment and commit. This example names the staging image.

```sh
export PLANNER_IMAGE="forma-web:staging-$(git rev-parse HEAD)"
docker compose --env-file /dev/null -f compose.release.yaml build web
sh scripts/check-image.sh "$PLANNER_IMAGE"
docker image inspect "$PLANNER_IMAGE" --format '{{.Id}}'
docker compose --env-file /dev/null -f compose.release.yaml up -d --no-build --wait web
```

The service listens on host loopback port 8080, configurable through `PLANNER_PORT`. Configure the host's HTTPS proxy to forward the chosen origin to that port, including asset paths. The [server configuration](../docker/nginx.conf) sends the application shell for section routes, returns 404 for missing assets and disables caching of the shell. Only fingerprinted assets have long-lived caching. The runtime uses a read-only root, a small temporary filesystem and no Linux capabilities. Docker checks that the local HTML entry point responds. This health check cannot assess email, authentication or the database.

The package check uses a temporary Docker image archive and downloads the advisory database. It fails on high or critical findings. Run it for each architecture you intend to deploy and repeat it before promoting retained images. See [test details](testing.md#release-artifact-checks).

Record the image ID and, if using a registry, the immutable digest. Preserve an earlier compatible image separately. Do not rebuild when promoting an image within an environment. A new backend URL or key requires a new build. To roll back, select the retained image for the **same** backend in `PLANNER_IMAGE`, verify its ID or digest and repeat the `up` command with `--no-build`. Test the restored version using the checks below before accepting the rollback.

### Verify the exact image on its published origin

In a clean checkout of the image's commit, with Node 24, set the matching public backend values and `PLANNER_WEB_ORIGIN`. The following commands use the running container’s static files as the reference. They refuse an existing local export directory. Compare the running image ID to the release record first.

```sh
(
  set -eu
  test ! -e dist
  container=$(docker compose --env-file /dev/null -f compose.release.yaml ps -q web)
  test "$(docker inspect --format '{{.Image}}' "$container")" = "$(docker image inspect --format '{{.Id}}' "$PLANNER_IMAGE")"
  docker cp "$container:/srv/planner" ./dist
  EXPO_NO_DOTENV=1 npm run deployment:check
)
```

Record the results alongside the image digest. The [isolated TLS test](testing.md#release-artifact-checks) uses synthetic settings. Run every hosted acceptance step below with the intended project and origin.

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
8. Keep the tested `dist/` and its public build environment in place. Set `PLANNER_WEB_ORIGIN` to the exact published HTTPS origin in the release job, then run `npm run deployment:check`. The command makes unauthenticated GET requests for all eleven planner routes and the local export’s JavaScript, CSS, PNG and TrueType font files. It rejects redirects, missing policies on HTML, unexpected content types, stale assets and fallback pages that differ from the build. The comparison expects identical bytes after HTTP decompression. Hosts injecting markup or rewriting static files will fail this check. Keep this command out of untrusted pull-request jobs.
9. Run the hosted scenarios in the [release checklist](release-checklist.md) with synthetic staging accounts. The automated local fixture helpers intentionally refuse hosted targets; do not weaken those guards to run staging tests.

## Migration and version compatibility

All ten migrations are required. Migrations 003–004 enforce the JSON field and relational contract; 005 pins snapshot versions; 006 rejects null revisions; 007–008 support effective compensation and engine `2.1.0`. Migration 009 allows `2.1.1` snapshots. Apply 010 before deploying the `2.1.2` client. Both extend the allowed version list and leave stored plans intact. Refresh older clients before the first new snapshot. Clients that only support `2.1.1` or earlier cannot load a workspace containing a `2.1.2` review. Migrations 003 and 007 validate existing data and stop on invalid plans. Investigate and explicitly repair editable input data before retrying; do not rewrite historical snapshots or disable validation.

Future migrations must be tested against existing plans and supported historical snapshots. Record expected lock/load impact and a recovery path. A database migration is not undone by reverting the web bundle. Prefer compatible additions and a reviewed forward fix over destructive rollback.

## Release production

Use the tested commit and reviewed lockfile. Repeat migration review against the production project, with a verified backup and named operator. Build the same commit with production public configuration, publish an immutable static deployment, and record its deployment ID, commit SHA and migration versions. Keep staging and production public configuration distinct.

Verify Auth email delivery, invitation acceptance, all roles, revocation, conflicts, snapshot versions, export totals, deep links and headers on the production origin using synthetic data. Enable monitoring and backup retention, then attach evidence and approvals to the release record. Do not describe an unverified deployment as production-ready.

## Rollback

For an application regression, select the retained verified deployment for the same backend. Confirm it can interpret every stored review version, including `2.1.2`, `2.1.1`, `2.1.0`, `2.0.1` and `2.0.0`. Test its sign-in, read and save paths on staging before promotion. A pre-versioning client is not a safe fallback once current reviews exist.

For schema/data incidents, stop the rollout and preserve evidence. Use a reviewed forward migration or the [verified recovery procedure](recovery.md). Never test a restore on the live database. Record any data-loss window and require the service owner to authorize actual recovery. After rollback, repeat the affected smoke tests and record the incident in the release history.
