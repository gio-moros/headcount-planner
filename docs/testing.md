# Testing and CI

Use Node.js 24 and `npm ci`. Tests use fictional data. A passing suite proves only its stated boundary; browser discovery, jsdom interaction, and hosted verification are separate evidence.

## Test matrix

| Command                          | Boundary and important cases                                                                                                                                                                                                                                                                                          | Prerequisites                              |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `npm run verify`                 | Formatting, docs, generated schema, types, coverage tests, web export                                                                                                                                                                                                                                                 | Node/npm; current build configuration      |
| `npm test`                       | Pure calculations, date/FX rules, exports, local repository, React components, PGlite permissions                                                                                                                                                                                                                     | No backend required                        |
| `npm run test:coverage`          | Same tests with application and domain coverage thresholds                                                                                                                                                                                                                                                            | No backend required                        |
| `npm run test:integration`       | Real Auth/mail, CloudRepository, PostgreSQL RLS/RPCs, concurrent edits, invalid inputs, shared screen workflow                                                                                                                                                                                                        | Running local Supabase; never hosted       |
| `npm run test:e2e`               | Twelve demo journeys including selected-plan comparisons, concurrent tab saves, cross-team allocations and milestones, planning/hiring, snapshot persistence, import errors and pricing, downloads, compact navigation, keyboard forms, scrolling a 24-month financial table at two widths and 36/100-team portfolios | Demo export and Chromium                   |
| `npm run test:e2e:shared`        | Real email-link navigation, shared planning, hiring, downloads, two-tab conflict, lost save confirmation, immutable review, viewer invitation and open-tab revocation, sign-out                                                                                                                                       | Shared local export, Supabase and Chromium |
| `npm run backend:recovery-drill` | Consistent backup/restore, ownership, data/policy reconciliation and restored authorization                                                                                                                                                                                                                           | Local Docker Unix socket and Supabase      |
| `npm run schema:check`           | Generated JSON Schema equals the committed contract                                                                                                                                                                                                                                                                   | Node/npm                                   |
| `npm run docs:check`             | Repository Markdown relative file links and referenced npm script names                                                                                                                                                                                                                                               | Git and Node                               |
| `npm run workbook:check`         | Generate and decode a 36-team Excel workbook and reconcile all 34 organization and team periods                                                                                                                                                                                                                       | Node/npm                                   |
| `npm run benchmark`              | Representative 36-team portfolio calculation                                                                                                                                                                                                                                                                          | Node/npm                                   |

`npm run benchmark:check` verifies full output hashes captured before the indexing optimization for the four historical engines and the current engine (only the version label is normalized for unchanged reference fixtures), four portfolios and eight derived reports, with conservative timing ceilings. Two more cases with the engine label normalized to 2.1.1 compare full 36-team and 100-team forecasts against `dcf7543` when every team faces an impossible incoming handoff. They require the same staffing decisions, delivery dates, charges and capacity, with 7-second and 20-second regression ceilings respectively. Quarterly FTE must equal the exact closing month. The check validates calendar coverage and pricing metadata separately. For the legacy checksum only, it excludes that new metadata and replays the old floating-point FTE sum, keeping the original reference intact for all other fields. It writes `test-results/performance.json`. `npm run benchmark -- --complex --teams=100` measures a 100-team portfolio with effective changes and leave. These are regression guards, not service-level guarantees.

`npm run workbook:check -- --teams=100` runs the larger synthetic workbook locally. The [workbook check](../scripts/check-workbook.ts) adds $300.07 of shared software each month. After decoding the export it checks cost-line counts, category sums, expense, running totals, shared charges, closing FTE and headcount. It writes aggregate measurements to `test-results/workbook.json`. Generation time excludes forecasting, download and decoding. The [period tests](../tests/periodReporting.test.ts) separately cover partial years and quarters, missing prices, empty teams, ending positions and transfers. CI uses 36 teams to limit memory during Excel decoding.

`npm run test:e2e:docker` verifies container deep links and source-refresh behavior after `docker compose build app`. Use a disposable checkout: the test temporarily edits a label and restores it. `./scripts/docker-dev.sh check` runs the non-browser verification suite in Docker.

`npm run benchmark -- --deadline-pressure` exercises the staffing-search path. Timings depend on hardware and are not an SLA. The docs checker does not fetch external links or validate heading anchors.

PGlite runs selected SQL migrations with simulated identities. It does not replace Supabase's real `pg_jsonschema`, PostgREST or Auth. Integration tests exercise all migrations and disposable real identities. The shared jsdom workflow replaces platform storage, navigation, icons and download delivery; it verifies actual database writes and decoded exports, but not browser rendering or downloads.

The [local startup tests](../tests/localNetwork.test.ts) use isolated Docker and Supabase command fixtures. They cover new and reused networks, wrong ownership, wildcard and additional IPv6 bindings, missing ports, credential suppression and failed starts or migrations. The shared CI job exercises the same launcher against real Docker containers before the backend workflows.

## Reference assertions

The [closing balance tests](../tests/closingBalances.test.ts) move 99 people into a single team during a leap February. They verify unchanged organization FTE, known payroll and zero apparent savings between alternatives. An authenticated integration test saves both 2.1.1 and 2.1.2 reviews, reloads and copies them, denies edits and checks the monthly, quarterly, annual and team worksheets. The browser test checks 36 teams with different fractions.

The [financial model](financial-model.md) specifies the 20-person-week capacity case and $120,000 plus 20% employer-cost case. Tests also cover overlapping priority allocation, zero/part-time capacity, hiring lead time and ramp-up, transfers, effective compensation, leap-year proration, unknown costs/FX, exact attribution, milestones and historical engine compatibility.

The [large import reconciliation](../tests/importReconciliation.test.ts) uses integer cents and exact fractions to check synthetic USD and CAD contracts for 100 teams. It prices 800 positions and 300 expenses from January 2027 through December 2028, including partial months, leap day, proposals, one-time costs, variable FX, and hourly and fixed fees. Every imported row, monthly category, monthly export value and quarterly and annual closing balance must agree. The expected 24-month cost is $32,661,030.59.

The shared import workflow previews a half-time employee and a contractor starting mid-month. The preview adds $31,450 over three months to a plan already costing $12,300 per month. After saving and reloading, the monthly values must be $24,450, $21,950 and $21,950. The demo browser journey checks a 51-row file with an unpriced final position and rejects a row with conflicting compensation terms.

Authorization tests check owner/editor/viewer/outsider behavior, owner-managed membership, last-owner protection, null/stale revisions, snapshot immutability and independent copies. A new permission fix must be demonstrated through an authenticated API call, not only a hidden button.

A comparison case combines a four-month operating plan, a later four-month alternative and a prior-year review. It verifies the three common months of the selected pair, the effect of a quarter-time hire ending in April, the final $5,000 difference and every monthly CSV and Excel field. The shared viewer exercises a different selection and confirms that a $10,000 monthly hire reaches a $30,000 three-month difference. Additional cases cover repeated names, missing FX, version differences, unconfirmed assumptions and pagination.

## Coverage

V8 measures TypeScript in `app/` and `src/`, excluding only the fictional domain sample and type definitions. It includes routes, screens, UI components, the data layer and the planning model. Files outside the unit and component workflows count as uncovered even when exercised in a separate browser or Supabase run.

| Checked files             | Statements | Branches | Functions | Lines |
| ------------------------- | ---------: | -------: | --------: | ----: |
| Application overall       |        84% |      77% |       78% |   85% |
| Domain modules separately |        98% |      92% |      100% |  100% |
| Supabase adapter          |       100% |     100% |      100% |  100% |
| Planner context           |        98% |      96% |       95% |  100% |

All thresholds must pass in the same run. HTML, LCOV and JSON reports are in ignored `coverage/` and the CI artifact **application-coverage**. The [planning screen tests](../tests/planningScreens.test.ts) use the local repository with in-memory storage. They exercise grouped effort edits and milestone recalculation, portfolio funding, baseline approval, progress, leave, monthly capacity and roadmap exports. Browser tests separately exercise navigation, rendered charts and file downloads.

The [adapter tests](../tests/cloudRepository.test.ts) run the Supabase JavaScript client over simulated transport responses. They check expired access, wrong workspace, mismatched revision or engine, canceled writes and missing responses. [Integration tests](../tests/integration/cloudRepository.spec.ts) discard the response after a real local database commit and verify one salary change, one new revision and one matching audit entry. The [shared browser tests](../tests/e2e-shared/planner.spec.ts) drop a committed expense response, save a separate plan and reload the original. They check the recovered charge against the database and financial CSV. Simulated transport coverage is separate from live integration evidence.

## Browser commands

For demo journeys, use a clean checkout with no Supabase public environment settings:

```sh
npm ci
npm run build
npx playwright install chromium
npm run test:e2e
```

For shared journeys, use a separate checkout or rebuild for local Supabase:

```sh
npm run backend:start
npm run build
npx playwright install chromium
npm run test:e2e:shared
```

Both configurations use port 4173. Run them sequentially, and stop an old preview before testing a different checkout. In CI, Playwright must start its own server; locally it can reuse a running one. Shared fixtures use administrative access only in the Node test process and remove their own temporary users/workspaces. No production credentials are required.

GitHub Actions now executes both browser suites in isolated runners. The [initial run](https://github.com/gio-moros/headcount-planner/actions/runs/46323068285) passed all six demo journeys and exposed a shared-test race: reloading immediately after a client-side link click could reload the previous route. The navigation helper now waits for the destination URL and asserts snapshot controls before and after reload. Inspect the [latest workflow result](https://github.com/gio-moros/headcount-planner/actions/workflows/verify.yml) for the current commit; an earlier successful run does not certify a changed commit. Before release, also manually review desktop/compact layouts, keyboard-only navigation, readable financial tables, loading/error/retry states and assistive labels on the deployed origin.

The browser suite observes worker startup and termination. The 100-team case switches to a one-expense plan while a forecast is pending, verifies that the old worker closes and the new CSV contains only the selected plan, then checks all 24 months on returning to the large portfolio. The report attachments include single-run timings for plan switching and recalculation. The Docker suite compares two scenarios with an exact $144,000 salary and employer-cost difference over 24 months.

## Release artifact checks

`npm run build:production` checks the exported files as well as the environment. CI uses fictional public configuration and makes no requests to a hosted project. The release tests use temporary files and simulated responses to exercise stale bundles, missing routes, bad headers, invalid targets and incorrect asset types. The media checks include fonts referenced by lazy routes, scaled images, corrupted bytes and unexpected symbolic links.

Run `sh scripts/docker-release-test.sh` with Docker Compose 2.24.4 or later and OpenSSL 3. The Quality job runs this same command. It builds the [release image](deployment.md#container-release), generates a temporary certificate for `release.test` and starts the service on a private Docker network with no published ports. A separate container trusts that certificate for the test and compares actual HTTPS responses to the build. It checks all eleven routes, response headers, MIME types, deferred scripts, workers, fonts, images and cache policy. It also checks that four missing or private files return 404. The script removes the test containers, network and certificate on exit. The report at `test-results/release-container.json` lists the verified paths without response bodies or credentials.

The rehearsal calls `sh scripts/check-image.sh IMAGE` after building the image. The scanner reads a temporary archive of the final runtime image, without access to the Docker socket or checkout. It downloads the package advisory database to a disposable Docker volume. Reserve several GB of Docker disk space. CI stops on a failed scan or a high or critical finding, including findings without a published fix. The npm audit runs separately. To pick up newer Alpine packages, review the pinned base digest and version floors in the [Dockerfile](../Dockerfile) and rebuild with `--no-cache`. Recheck the exact target architecture after any update.

The isolated test does not exercise a production identity provider. Use `npm run deployment:check` with a configured HTTPS origin for the live checks described in [deployment](deployment.md).

## CI contract

[Verify planner](../.github/workflows/verify.yml) runs on pushes to main, pull requests and manual dispatch. Feature branches run through their pull request to avoid duplicate full backend/browser runs:

| Check                          | Required behavior                                                                                                                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Quality                        | Formatting, docs links/scripts, generated schema, TypeScript, actionlint workflow validation, npm audit, runtime package scan and HTTPS test of the production image                                   |
| Unit and domain coverage       | Unit/component/PGlite suite and coverage thresholds                                                                                                                                                    |
| Demo browser                   | Demo build and twelve Playwright journeys, including monthly comparisons, financial keyboard navigation, concurrent saves, 36-team navigation, 100-team cancellation and reconciled CSV/XLSX downloads |
| Shared backend and recovery    | Local Supabase startup, seed, integration, shared build and browser journeys, and isolated restore drill                                                                                               |
| Forecast performance contracts | All supported versions retain baseline outputs; forecast/report timings stay below regression ceilings                                                                                                 |
| Docker development             | Non-root image build, container verification, deep links, live source refresh and background scenario comparisons                                                                                      |
| Release checks                 | Succeeds only when all six preceding jobs succeed; a skipped/cancelled/failed dependency fails the gate                                                                                                |

The recovery step still runs after an earlier test failure if the backend started successfully. Cleanup runs on success or failure. Coverage, browser reports, release container results, forecast timings and the exact hidden recovery evidence JSON are retained for 14 days. Browser artifacts contain only disposable fictional fixtures; never point these workflows at real workspace data. Recovery evidence omits raw data and credentials. CI does not upload `.env.local` or the entire hidden working directory.

[Security](../.github/workflows/security.yml) runs CodeQL for JavaScript/TypeScript on pull requests, main pushes and a weekly schedule. Pull-request dependency review rejects newly introduced high/critical vulnerabilities. The runtime audit checks the full current production dependency tree. [Dependabot](../.github/dependabot.yml) proposes weekly npm, Docker base image and GitHub Actions updates; review and merge them normally.

Actions are pinned to verified commit SHAs, checkout does not persist credentials, job tokens use minimal permissions, and no workflow executes untrusted pull-request code with `pull_request_target`. The protected main branch requires **Release checks**, **CodeQL**, and **Dependency review** for pull requests, with an up-to-date branch and no direct pushes. These settings were verified on 2026-12-28. Rules are a hosting setting, not something the YAML alone enforces. CodeQL findings also require security-alert review; successful analysis means the scan ran, not that every finding was remediated.

## Failure triage

Read the first failing step before rerunning. For formula failures, inspect input assumptions and pinned engine version. For integration failures, inspect local service health and applied migrations without printing keys. For browser failures, inspect the trace/report and verify build mode. For coverage failures, open the HTML report. For recovery failures, follow [recovery](recovery.md); do not reset the source database. Attach the commit, command, exit status and sanitized evidence to the pull request.
