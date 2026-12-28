# Local development

For a containerized app with live refresh and no host Node requirement, follow [Docker development](docker-development.md).

## Prerequisites

Use Node.js 24.15+ (24.x) (see [`.nvmrc`](../.nvmrc)), npm, and `npm ci`. The shared backend also requires Docker or OrbStack and the Supabase CLI; CI pins CLI 2.121.0. No hosted account is needed for local tests.

## Demo mode

In a fresh checkout without Supabase environment settings:

```sh
npm ci
npm run dev
```

Open `http://localhost:8081`. Browser-local storage persists this fictional demo only. To serve an export, run `npm run build` then `npm run preview`; the preview uses port 4173 and SPA fallback. Start a blank scenario from the Scenarios screen.

## Shared development workspace

Start Docker or OrbStack, install the Supabase CLI (verified locally with `2.121.0`), then run:

```sh
npm run backend:start
npm run backend:seed
npm run build
npm run preview
```

The launcher needs a POSIX shell. Use WSL2 on Windows. Both development launchers verify [local-only backend ports](docker-development.md#local-backend-network) before applying migrations. The setup applies pending migrations without resetting data and writes only the public API URL and anon key to ignored `.env.local`. It preserves unrelated environment settings and refuses to overwrite a hosted URL. This project uses separate ports so it can coexist with another local Supabase project:

- App: `http://127.0.0.1:4173`
- Supabase API: `http://127.0.0.1:55421`
- PostgreSQL: `127.0.0.1:55422`
- Supabase Studio: `http://127.0.0.1:55423`
- Local email inbox: `http://127.0.0.1:55424`

For the fictional sample workspace, request an email sign-in link as **planner@example.test** in the app and open the message in the local inbox. No email leaves the local stack. Seeding again preserves the existing sample workspace. Other addresses can sign in and create their own empty workspaces. Stop only this project's stack with `npm run backend:stop`; its database is retained. Do not expose development services as a production deployment.

Run `npm run test:integration` to exercise real local Auth, email-link delivery, PostgreSQL policies, direct-API input validation, concurrent saves, membership, snapshots and independent alternatives. This suite uses disposable fixtures and does not erase the sample workspace.

Run `npm run backend:recovery-drill` to back up and restore the application schemas into a temporary local database, compare data and access controls, and verify restored writes and read-only roles. It preserves source plans and removes its temporary archive/database. See the [recovery procedure and scope](recovery.md); this command does not retain backups or certify hosted disaster recovery.

## Environment and mode changes

| Setting                                                    | Purpose                                           | Where it belongs                                         |
| ---------------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------- |
| `EXPO_PUBLIC_SUPABASE_URL`                                 | Public API origin                                 | Local ignored environment file or build environment      |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY`                            | Publishable or legacy anon key; RLS still applies | Same as URL; intentionally embedded in the app           |
| Supabase service-role key, database password, access token | Administrative tooling only                       | Protected server/CI environment; never a public variable |

See [`.env.example`](../.env.example). Set both public variables or neither. Build configuration rejects partial settings and privileged keys. Rebuild after changing backend configuration; exported browser settings do not change at runtime.

After `backend:start`, ordinary builds use the shared local backend. For a demo build, use a separate clean checkout with no `.env*` credentials or Supabase environment variables. Do not delete or overwrite a hosted configuration to switch modes. Preserve existing files before changing them.

## Troubleshooting

- Docker unavailable: start Docker/OrbStack, check `docker info`, then rerun `npm run backend:start`. Do not reset the database.
- Ports occupied: stop this project with `npm run backend:stop`; inspect conflicting processes before stopping anything else. Ports are defined in [Supabase config](../supabase/config.toml).
- Hosted URL detected in `.env.local`: preserve that file and use a separate checkout for local setup. The setup script refuses to replace it.
- Login link missing: open the local email inbox, verify the address used in the app, and request a fresh link. Local mail is not delivered externally.
- Blank or stale app: confirm the intended export was rebuilt and restart the preview process if its configuration changed. Browser demo data and Supabase data are separate.
- Integration fixtures remain after a killed test: use a disposable development stack; inspect ownership before cleanup. Do not delete unrelated workspaces or reset a shared database.

Follow [testing](testing.md), [deployment](deployment.md), and [recovery](recovery.md) for the next steps.
