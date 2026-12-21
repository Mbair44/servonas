# Phase 5.1 mobile technician assignment

Local review candidate based on GitHub main `32f7d3ef0f746cb2ad418ae45debbe102d617306`.

## Review images

The PNG files in `screens/` are browser-rendered previews of the React Native assignment sheet using illustrative fixtures and a browser adapter. They are not iPhone screenshots.

- `pickup-light.png`, `pickup-dark.png`: independent pickup assignment
- `both-review.png`: explicit confirmation for both operations
- `conflict-dark.png`: selected technician with an overlapping operation
- `small-enlarged.png`: 320px viewport with enlarged text

Regenerate with `node scripts/jira173-phase5b-preview/render-phase51.mjs` in an environment with Chrome and the repository's preview dependencies.

## Behavior

The authenticated, RLS-bound mobile route checks workspace membership, office role and the existing job-management entitlement. It reads eligible technicians from the existing directory, excludes off-duty profiles, and checks scheduling conflicts under the existing routing policy. It uses the canonical job and rental-operation assignment RPCs. Delivery and pickup are independent. Selecting both invokes two canonical operations and reports each result separately. Suggested windows remain unconfirmed and are never edited.

The sheet blocks repeat taps, uses stable request IDs for retries, and invalidates the workspace's mobile queries after a response. An assignment is checked against the current primary before writing and verified after the write. Operation RPCs provide database-level request replay protection. The existing parent-job RPC does not provide an atomic compare-and-set or durable request deduplication; concurrent requests from separate clients can still race and may duplicate notification stubs. The parent-job unassign action is withheld when helpers exist to avoid removing them implicitly. Operation assignments can be changed independently.

## Validation and remaining acceptance

Focused local tests exercise role/entitlement gates, tenant scoping, independent assignments, unassignment, inactive employees, stale requests, conflict checks, sequential replay and partial failure. Existing booking/calendar, detail, financial authorization and rental-operation tests are included in the focused regression run. These use fixtures and do not prove deployed RLS or physical device behavior.

Production-environment iOS EAS fingerprint: `4554768ed8197fe4ca26bbd52975a321e85a274d`, matching the supplied Build 11 fingerprint. No build or update was initiated.

Before release, validate actual office roles, technician access, notification behavior and assignment concurrency on a non-production backend and perform owner iPhone acceptance. Review the parent-job concurrency limitation before approving release. No migrations, production mutations, pushes, deployments or OTA publications were performed.
