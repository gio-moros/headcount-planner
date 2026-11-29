# Security policy

## Report a vulnerability privately

Use [GitHub private vulnerability reporting](https://github.com/gio-moros/headcount-planner/security/advisories/new). Private reporting is enabled for this repository. Include the affected commit/version, a minimal reproduction using fictional data, impact, and any suggested mitigation. Do not open a public issue containing exploit details, credentials, compensation or live user information.

There is no guaranteed response SLA or long-term support branch yet. The maintainer assesses reports against the current main branch and coordinates a fix and disclosure. For an active incident in your deployment, also contact your designated service owner through your organization's private incident channel.

## Security boundaries

- Every workspace member can read compensation. Use separate workspaces when that access is inappropriate.
- PostgreSQL RLS and security-definer RPC authorization enforce permissions. Client-side restrictions supplement them.
- Public Supabase keys are designed for the client; service-role keys, database passwords and administrative access tokens are not.
- Snapshot immutability and revision checks protect history and concurrent edits; they are not substitutes for backups.
- Exports and audit history contain sensitive planning information. Manage their storage, retention and access under your organization's policy.

## Development and release controls

Use synthetic fixtures. Keep `.env*` credentials out of Git; only `.env.example` belongs in the repository. Do not paste raw Auth links or exception payloads into issues. Unit and backend tests cover authorization, invalid RPC inputs, revision bypass, immutable snapshots and account-switch isolation.

CI performs a runtime dependency audit, pull-request dependency review and CodeQL scanning. Dependabot proposes updates. These checks do not certify security or replace staging authorization tests. Enable and verify GitHub secret scanning/push protection and repository rules in the [release checklist](docs/release-checklist.md); repository files cannot prove those settings are active.

If a secret is exposed, revoke or rotate it first, assess affected systems and contact the service owner. Removing it from the current file does not remove it from Git history, artifacts or forks. Coordinate history cleanup after containment; never publish the secret again in an incident record.
