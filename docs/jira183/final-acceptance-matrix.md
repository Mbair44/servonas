# Jira #183 acceptance review

Formal acceptance remains **0/30**. Local evidence supports implementation review.
Matthew records acceptance separately. Muse verifies only authorized read-only
production evidence after an independently approved release. Manual provider
receipt and production financial scenarios require separate approval. See the
[controlled checklist](manual-production-acceptance.md).

| # | Criterion | Existing automated evidence | Matthew review | Muse verification |
|---|---|---|---|---|
| 1 | Specific decline reason | Outcome and delivery unit tests, web view review | Check reason wording | Compare to available provider evidence |
| 2 | Intent, error and timestamp | Reconciliation migration and PG evidence | Review redacted evidence | Check persisted provider fields, including nulls |
| 3 | Insufficient funds | Classifier, PG and prior Stripe sandbox | Check correct wording | Verify authoritative decline only |
| 4 | Expired card | Classifier and prior Stripe test mode | Review display | Verify classification evidence |
| 5 | Other definitive failures | Generic decline classifier | Check generic wording | Confirm no invented reason |
| 6 | Reconcile records, attempts, operations | PG reconciliation and HTTP retry | Review redacted timeline | Compare linked records |
| 7 | Release safe locks | Outcome and PG claim tests | Review retired intent evidence | Confirm no collectible prior intent |
| 8 | Preserve uncertain locks | Timeout, processing and authentication tests | Inspect blocked recovery | Check unresolved claims remain protected |
| 9 | Original link and completed job | PG and prior hosted sandbox | Open approved synthetic link | Confirm lifecycle unchanged |
| 10 | Pay after decline | Prior hosted sandbox and signed replay | Review synthetic payment evidence | Verify reconciled payment |
| 11 | Different payment method | Prior hosted sandbox and balance unit | Review alternate method flow | Check one-time authorization boundaries |
| 12 | Current outstanding balance | PG amendment race and balance unit | Compare displayed amount | Verify current obligation at claim |
| 13 | Remove obsolete scheduled messaging | Balance unit and prior browser fixture | Inspect completed recovery view | Check no stale scheduled warning |
| 14 | Prevent concurrent collection | PG shared claims and HTTP replay | Review race evidence | Inspect competing claim safeguards |
| 15 | Financial synchronization | PG invoice/job projection and prior tax/ledger replay | Compare paid views | Verify ledger, tax, invoice and booking |
| 16 | Authorized immediate push | Stubbed provider, PG role and worker checks | Actual receipt only if separately authorized | Verify recipient authorization and delivery record |
| 17 | Correct push destination | Delivery and navigation unit tests | Verify device navigation only with approved push | Confirm booking and tenant destination |
| 18 | Eligible recovery SMS | Stubbed Twilio worker and template tests | Actual receipt only if separately authorized | Inspect eligible delivery evidence |
| 19 | Consent and opt-out | PG suppression and consent resolver tests | Review consent and suppression | Confirm no submission when ineligible |
| 20 | No sensitive SMS decline details | Exact template test | Review redacted template | Inspect redacted delivery content |
| 21 | Deduplicate communications | PG concurrent claims and replay, stubbed providers | Review replay evidence | Verify one incident/channel submission |
| 22 | Authorized failure dashboard | PG role checks and authenticated native HTTP | Check authorized web view and denied roles | Verify tenant and permission enforcement |
| 23 | Resolve active alerts | PG canonical payment replay | Inspect alert clearance | Verify resolution follows authoritative payment |
| 24 | Preserve incident timeline | PG incident and delivery history | Review historical display | Verify timestamps and outcomes |
| 25 | Original regression safeguards | Synthetic Job 139 PG and prior hosted sandbox | Review synthetic scenario | Verify evidence without changing actual Job 139 |
| 26 | Sync job payment status | PG projection and invoice replay | Inspect paid job view | Compare job projection with ledger |
| 27 | Paid on web and native | Browser fixture, native API HTTP and type checks | Verify web. Native UI needs candidate JS | Verify API projection and identify installed UI limitation |
| 28 | Clear active warnings | PG paid projection and incident resolution | Inspect cleared warnings | Verify no active alert after full payment |
| 29 | Preserve historical failures | PG history and ledger assertions | Inspect history | Verify failed attempts excluded from obligations |
| 30 | Complete lifecycle without duplicates | Prior Stripe sandbox, PG and HTTP, stubbed delivery | Review combined evidence and remaining gates | Verify reconciled records and delivery audit |

## Evidence limits

The latest local run passed 18/18 `tests/jira183*.test.ts` and both
`scripts/test-jira183-postgres.sh` and
`scripts/test-jira183-notifications-postgres.sh`. Prior Stripe test-mode and
9/9 tax/receipt replay evidence are recorded in [the tracker](acceptance-tracker.md).
Provider delivery was stubbed. No actual Expo or Twilio receipt is established.
The network decline code 51 is synthetic when Stripe does not return it.
Build 12's runtime match does not establish candidate UI installation. No
production functionality was activated. The targeted migration rehearsal and
remaining release gates are documented in [PR readiness](final-pr-readiness.md).
