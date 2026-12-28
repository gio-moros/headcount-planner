# Docker development

Run the Expo application and its Node tooling in a Linux container. Supabase CLI manages the separate local Docker backend. This is a development environment with mounted source and live refresh, not a production web server.

## Start

Install Docker with Compose 2.24 or later (Docker Desktop or OrbStack works) and Supabase CLI 2.121.0. Start Docker, then run from the repository root:

```sh
./scripts/docker-dev.sh
```

No host Node installation is needed for this command. It builds the pinned Node 24 image, starts the local Supabase stack, applies pending migrations without resetting data, writes only public settings to ignored `.env.docker.local`, and starts Expo. Open `http://localhost:8081`. Request a sign-in link and open it from `http://127.0.0.1:55424`; create your workspace after signing in. The wrapper never overwrites `.env.local` and refuses to overwrite a hosted URL in `.env.docker.local`.

For a browser-local fictional demo without Supabase CLI:

```sh
./scripts/docker-dev.sh demo
```

This explicitly clears only the Docker public backend settings. Switching modes does not delete either local Supabase plans or browser demo storage. Restart Expo after switching modes. First image download and dependency-volume initialization can take several minutes. Later starts reuse the caches; lockfile, package manifest, or Node runtime changes trigger `npm ci` automatically.

## Local backend network

Both `./scripts/docker-dev.sh` and `npm run backend:start` use a dedicated bridge named `headcount-planner-local`. The [startup script](../scripts/start-local-supabase.sh) sets the default published address to `127.0.0.1`, verifies the actual Docker bindings and then applies pending migrations. This follows the [Supabase local development guidance](https://supabase.com/docs/guides/local-development) and [Docker bridge settings](https://docs.docker.com/engine/network/drivers/bridge/). The four expected ports are 55421 for the API, 55422 for PostgreSQL, 55423 for Studio and 55424 for the test inbox.

If startup reports an existing stack with other bindings, finish any local edits first. Restart only this project's backend and keep the data volumes.

```sh
supabase stop --project-id headcount-planner
./scripts/docker-dev.sh
```

For a host Node checkout use `npm run backend:start` for the second command. Avoid `--no-backup` and database resets. If the network name is already in use with a different owner or configuration, inspect it with `docker network inspect headcount-planner-local` before changing anything. The launcher refuses to modify that network. For deliberately customized ports, update both `supabase/config.toml` and the launcher checks.

Verify the running stack with `docker ps --filter label=com.supabase.cli.project=headcount-planner`. All four published ports should start with `127.0.0.1`. Use a current Docker Engine, local synthetic data and a trusted workstation. Localhost bindings still allow access from processes on this computer.

## Edit and check

The container disables Expo’s automatic TypeScript setup to preserve the committed configuration and declarations; TypeScript is checked explicitly by `check`.

Edit files on the host; the repository is mounted at `/workspace`. Expo refreshes source changes. Linux dependencies live in a named volume separate from host `node_modules`. The wrapper matches the non-root container UID/GID to your host identity; do not run it with `sudo`.

```sh
./scripts/docker-dev.sh check
./scripts/docker-dev.sh shell
```

`check` runs formatting, docs/schema checks, TypeScript, coverage tests and a web export inside the container. In the shell, run individual commands such as `npm test` or `npm run benchmark:check`. Artifacts such as `dist` and `coverage` are written to the mounted checkout. Do not run host and container builds simultaneously against that directory.

The real Supabase integration/recovery tools still run on the host with Node 24 and the Supabase CLI. They deliberately need local backend administration; the application container has no Docker socket or privileged Supabase key. See [testing](testing.md). CI separately runs the container's checks and a Chromium journey proving deep links and live source refresh. That journey edits and restores a fixture label in the checkout; use a disposable checkout when running `npm run test:e2e:docker` yourself.

## Stop and preserve data

Press Ctrl-C to stop the foreground Expo process, then:

```sh
./scripts/docker-dev.sh down
```

This removes the app containers/network and preserves dependency caches and Supabase data. Run `supabase stop` separately when you want to stop the backend. Neither command resets plans. Do not delete Supabase volumes unless intentionally discarding your local database.

## Configuration and troubleshooting

- The browser talks directly to local Supabase at port 55421. API keys in the browser are public anon keys; database policies enforce access. No service-role credential belongs in `EXPO_PUBLIC_*`.
- Expo ignores host `.env*` loading in Compose (`EXPO_NO_DOTENV=1`). Only `.env.docker.local` is injected. `.dockerignore` excludes secrets, Git history, host dependencies and generated artifacts from the image context.
- The app binds host port 8081 to loopback only. Use `localhost:8081` for shared sign-in; this origin is in local Supabase's redirect allowlist. Changing `DEV_PORT` also requires an appropriate local Auth redirect configuration.
- Port conflicts: stop the other Expo process or use `DEV_PORT=8082 ./scripts/docker-dev.sh demo`. Check `docker compose logs app` for startup errors. Docker process readiness alone does not prove browser behavior.
- If a shared startup fails, check Docker, inspect the project network and retry the launcher. The wrapper suppresses CLI output because it can contain privileged local keys. Never paste raw status output into issues or CI artifacts.
- If ownership changes after moving a checkout between users, stop the app and recreate only this project's dependency/cache volumes. Preserve the Supabase volumes. The first startup will reinstall dependencies.
- Raw `docker compose` commands default to UID/GID 1000; prefer the wrapper on macOS or hosts with another identity. On Windows use a WSL2 checkout and shell.

For an immutable web image, follow the [container release guide](deployment.md#container-release). Keep this development image and its source mount off the public network.
