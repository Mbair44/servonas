# Release readiness

## Recommendations

| Decision | Recommendation |
|---|---|
| Draft PR | GO after local gates and preview suppression |
| Production SQL | NO-GO pending separate approval and a compatibility plan |
| Merge | NO-GO pending targeted CI, security review and owner approval |
| iOS OTA | NO-GO pending release approval and device acceptance plan |
| Native build and Android release | NO-GO |

## Build 11 compatibility

Node 24 local iOS fingerprint `4554768ed8197fe4ca26bbd52975a321e85a274d` exactly matches the recorded Build 11 runtime for build `d4234013-7c41-4015-82af-d82350c2ddf3`. No sensitive environment variables were retrieved. This establishes a local native fingerprint match, not a production-environment fingerprint or a device acceptance result.

The distributed app routes technician job messages through the general conversation screen. The new office-only API denies its inbox/history, so that old entry point cannot work after enforcement. The candidate routes assigned technicians through the new job-only composer. Office clients retain the legacy list RPC signature. Verify the actual distributed bundle and test old and new clients before release. A fingerprint match does not establish API compatibility.

## Proposed sequence

1. Reconcile main, SMS and assignment workstreams. Confirm the P0 ticket and review SQL, preflight and rollback. Run read-only preflight immediately before any approved change.
2. Decide how to handle old technician clients. The current migration enforces restrictions immediately, and the new backend requires its RPCs. Do not apply it to production until an owner approves a coordinated maintenance window or an independently reviewed additive staging plan. A staged plan would introduce compatible RPCs first, deploy a compatible backend, separately authorize an OTA for eligible clients, verify uptake, then enforce RLS. This split is not implemented in the supplied migration.
3. With explicit approvals, apply required SMS and assignment migrations if not already installed, then the reviewed messaging migration and compatible application in the approved order. Verify schema, policy, API and client behavior at each gate. Never use real customer sends for validation.
4. Run read-only verification and separately approved device acceptance. On failure stop. Rollback restores broad access and is an emergency operation requiring approval. Reconcile uncertain sends through the canonical service without automatic retries.

Preview suppression is configured for branch `codex/jira173-phase6b2` in root vercel.json for both repository projects. No production release actions are authorized.
