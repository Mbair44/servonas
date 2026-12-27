# Jira #127 acceptance

P0 · Owner Matthew Bair · Developer Codex · Independent QA Muse

Phases 2 and 3 retain Matthew's local acceptance. Phase 4 has local candidate evidence below. Phase 5 release readiness and Phase 6 independent production acceptance remain open. No production acceptance or closure is recorded.

| Gate | Local evidence | Remaining acceptance |
|---|---|---|
| Financial management and separate administration | #127 candidate SQL, authorization fixture | Independent catalog and route review |
| Grant, revoke and existing sessions | Live identity, membership and permission checks; local concurrent grant/revoke | Authorized environment verification |
| Collection | Synthetic partial, full, duplicate, overcollection, attribution, banned identity and revoked membership checks | Full-schema concurrent cash/card and end-to-end ledger acceptance |
| Operational presentation | Existing Phase 3 fixture and native HTTP contract | Physical device acceptance and independent review |
| Booking links and mutation boundaries | Prior Phase 2 evidence; restricted legacy swap remains blocked | Supported #136 replacement and #39 financial address contract |
| Historical paid holds | Existing read-only classifier retained in Phase 2G evidence | Owner authorization for any historical reconciliation |
| Release | Local candidate only | PostgREST effective grants, independent security review, release approval and Muse production acceptance |

Preserved evidence includes [Phase 2 tracker](../jira127-phase2c-acceptance-tracker.md), [Phase 2G](../jira127-phase2g-compatibility.md) and [Phase 3](../jira127-phase3-completion.md). Closure requires Matthew's authorization and Muse acceptance.

## Continued local evidence

PostgREST 16.8 on loopback passed synthetic cross-tenant reads, direct field denial, same-token manager and collection revocation, partial cash, duplicate and overcollection checks, and final check settlement. Read-only SQL confirmed attribution and reconciled booking, invoice and job state. The final settlement exposed a generated-column guard defect, corrected in the existing local candidate. Independent catalog review, final migration rehearsal and Muse acceptance remain open. No production acceptance is recorded.

## Final local validation

The fresh full-chain loopback PostgREST rehearsal passed direct field denial, same-session grant/revocation, tenant isolation, collection replay, overcollection and ledger attribution. Independent review and production acceptance remain open. See [the local handoff](final-local-report.md).

## Final draft review
Local authorization and collection evidence is retained. The focused CI assertion repairs and synthetic Smart Upsell safety checks passed. Full split-tree CI and independent review remain open. No production acceptance or closure is recorded. See [PR readiness](pr-readiness.md).

## Production security correction and iOS acceptance — December 26, 2026 (Arizona)

Matthew confirmed that the installed iOS application successfully opens bookings after the database permission correction. The reported “Booking unavailable or access has changed” regression is resolved for the tested iOS booking access path. This does not establish full native amendment or Android acceptance.

Production migrations 20261227040444, 20261227042107 and 20261227042320 retain service-only legacy booking details, restrict privileged RPCs and restore scoped operational label reads. Synthetic owner, manager, employee and cross-tenant checks passed. Anonymous PostgREST denial and public booking page availability were verified. Financial snapshots remain restricted.

Remaining acceptance and independent Muse review stay open. No ticket closure is recorded.

## Consolidated correction review

Reported Muse web subset 7 PASS / 6 FAIL / 3 BLOCKED (16 observations). Local corrections address financial outlook visibility, billing access, operational payment indicators, financial notification restrictions, authorized history and reconciliation. The exact Muse row mapping was not supplied. Grant/revoke, independent collection, cross-tenant/direct API, positive operational workflow and actual production totals remain controlled acceptance gates.

Reported aggregate counts cannot be mapped to individual formal rows without Muse’s row-level results. Preserve earlier evidence and keep the ticket open. See [correction report](production-acceptance-corrections.md).
