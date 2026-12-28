# Forma — Engineering Headcount Planner

Forma helps engineering and finance leaders plan team capacity, project delivery, hiring, and engineering expense. It is a desktop-first React Native / Expo web application with a fictional local demo and authenticated Supabase workspaces.

The current engine is **2.1.2**. Apply migrations through **010** before upgrading a shared workspace. The local setup command does this automatically. See the [audit and remaining release work](docs/system-audit.md) and [financial conventions](docs/financial-model.md).

## Run with Docker

With Docker running and Supabase CLI 2.121.0 installed:

```sh
./scripts/docker-dev.sh
```

Open `http://localhost:8081`. The app runs in a non-root Node 24 container with live refresh; Supabase runs in its local Docker stack. Use `./scripts/docker-dev.sh demo` without a backend, or `./scripts/docker-dev.sh check` to verify inside Docker. See [Docker development](docs/docker-development.md) for setup, persistent data and troubleshooting.

Existing local Supabase installations may need a one-time restart to use the [local-only network](docs/docker-development.md#local-backend-network). Both launchers preserve data volumes.

## Run locally

Use Node.js 24.15+ (24.x) and npm. In a fresh checkout:

```sh
npm ci
npm run dev
```

Open `http://localhost:8081`. Demo changes persist in this browser. Sample people, compensation, employer costs, and exchange rates are fictional. Choose **Scenarios → Blank plan** to start empty.

For shared local persistence, install Docker or OrbStack and the Supabase CLI (CI uses 2.121.0):

```sh
npm run backend:start
npm run backend:seed
npm run build
npm run preview
```

Open `http://127.0.0.1:4173`. Request an email sign-in link for `planner@example.test` and open it from the local inbox at `http://127.0.0.1:55424`. Setup applies pending migrations and writes public configuration to ignored `.env.local`; it preserves existing plans. See [local development](docs/local-development.md) for ports, environment settings, mode changes, and troubleshooting.

## Test and verify

```sh
npm run verify
npm audit --audit-level=high
```

`verify` checks formatting, documentation links, schema drift, TypeScript, unit/component/database tests with separate application and domain coverage thresholds, and the web export. With the local backend running:

```sh
npm run test:integration
npm run backend:recovery-drill
```

Separate Playwright suites cover the demo and shared backend. See [testing and CI](docs/testing.md) for the required build mode, commands, coverage scope, and artifacts. Never run integration or recovery fixtures against production.

## What you can plan

- Teams and positions: employee and contractor costs, FTE, hiring proposals, transfers, and effective-dated compensation.
- Multi-team projects: primary and dependency estimates, owners, milestones, assignments, roles, and delivery timelines.
- Portfolio tradeoffs: roadmap, business units and themes, capacity constraints, efficiency analysis, and independent what-if scenarios.
- Financial forecasts: monthly/quarterly/annual accrual, USD conversion, incomplete-cost warnings, allocation reconciliation, CSV/XLSX imports and exports.
- Shared workspaces: owner/editor/viewer permissions, conflict detection, audit history, and immutable versioned review snapshots.

New workspaces and blank plans require a review of capacity, compensation, hiring timing and exchange rates. A scenario comparison shows spending differences only for overlapping months with complete costs, reviewed assumptions and the same calculation version. CSV and Excel also retain known costs for reconciliation.

All workspace members can see compensation. Availability changes delivery capacity, not contractual pay. Forecasts depend on entered scope and assumptions; spare capacity is not a measured productivity score or guaranteed saving. See the [user guide](docs/user-guide.md) and [financial model](docs/financial-model.md).

## Documentation

| Need                                                   | Guide                                                                                                                               |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Start and troubleshoot development                     | [Local setup](docs/local-development.md), [Docker](docs/docker-development.md)                                                      |
| Use the planning workflows                             | [User guide](docs/user-guide.md)                                                                                                    |
| Understand formulas, rounding, and historical versions | [Financial model](docs/financial-model.md)                                                                                          |
| Understand storage, permissions, and save flows        | [Architecture](docs/architecture.md)                                                                                                |
| Run tests and interpret CI evidence                    | [Testing and CI](docs/testing.md)                                                                                                   |
| Deploy, migrate, and roll back                         | [Deployment guide](docs/deployment.md)                                                                                              |
| Prepare a release and capture approvals                | [Release checklist](docs/release-checklist.md)                                                                                      |
| Diagnose incidents                                     | [Operations runbook](docs/operations.md)                                                                                            |
| Verify backup restoration                              | [Recovery](docs/recovery.md)                                                                                                        |
| Check implemented scope and verification limits        | [System audit](docs/system-audit.md), [release evidence](docs/production-readiness.md), [scope audit](docs/implementation-audit.md) |
| Contribute or report a vulnerability                   | [Contributing](CONTRIBUTING.md), [security policy](SECURITY.md)                                                                     |
| Review changes                                         | [Changelog](CHANGELOG.md)                                                                                                           |

## Release status and ownership

For a Docker release, use the [production image guide](docs/deployment.md#container-release). CI tests this image on an isolated HTTPS network. The production build verifies public configuration and exported assets. After publication, `npm run deployment:check` compares the selected HTTPS origin with the tested release. See the [deployment guide](docs/deployment.md) for its environment and scope. Hosted production certification remains pending. Browser acceptance on the deployed origin, production email/redirects, hosted permissions, monitoring, and hosted restore evidence must pass the [release checklist](docs/release-checklist.md). Passing local tests alone does not close those gates.

Repository owner: [gio-moros](https://github.com/gio-moros). Each deployment must name its operational and finance owners in its release record. No open-source license has been selected; public repository visibility alone does not grant a reuse license.
