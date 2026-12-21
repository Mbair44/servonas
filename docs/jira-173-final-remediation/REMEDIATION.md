# Jira #173 — Final remediation review

## Decision

**GO for PR review after Matthew authorizes publication. NO-GO for production execution pending separate approval.** No production writes, charges, communications, deployments, builds, OTA publications, or PRs were performed.

The approved base is `95f84cc929437cc79dba80fcdfa0717e33d95140`. The final local candidate SHA is provided with the review handoff. Build 11 production iOS fingerprint remains `4554768ed8197fe4ca26bbd52975a321e85a274d`, verified using EAS production fingerprint generation. Existing Build 11 metadata independently reported the same runtime.

## Payment evidence and correction

Production read-only checks found booking #185 / job #156 pending_payment / unpaid, with an accepted agreement, one succeeded $105.60 Stripe deposit and a $105.59 balance. Stripe Connect showed a $3.36 processing fee and $102.24 net; the ledger stores 0 and $105.60. The existing payment-received push event is complete. The job has two sent payment-request emails and one sent payment-request SMS, with no booking-confirmation or payment-receipt communication event found in the read-only job query.

The previous local replay logic substituted stored fees after an identity check. This could conceal a real fee discrepancy. The revised webhook compares the complete identity, amount, method, currency and fee values with verified Stripe evidence. It rejects conflicts, records a failed webhook with a specific reconciliation reason, and uses the existing internal alert path. It does not replace provider values with stored ones. It also validates charge, intent and balance-transaction amounts and source. Stripe fee details are separated once, with ambiguous breakdowns rejected. See [Stripe's balance transaction definition](https://docs.stripe.com/api/balance_transactions/object).

No existing repository RPC corrects processing fee and net on a succeeded payment. The existing resolve_rental_payment_reconciliation function clears a booking flag and records evidence, but does not change fees. The proposed one-off, separately approved DBA transaction in 01-fee-reconciliation.sql uses the existing billing audit table. It locks the booking and payment, validates the exact tenant and payment identity, requires independently verified Stripe account, intent, charge, balance transaction and review references, updates only fee/net fields, and records before/after evidence and operator database role. An identical approved replay is a no-op. A conflicting identity or unexpected state aborts. This is a proposed controlled administrative procedure, not a general-purpose reconciliation API.

For a later authorized execution, independently retrieve the successful charge and its balance transaction from the correct connected account in read-only mode. Verify amount 10560, currency USD, processing 336, application fee 0 and net 10224. Record the evidence reference. Run 01 with psql variables `approved=true`, `verified_account`, `verified_intent`, `verified_charge`, `verified_balance_transaction`, and `review_reference`. It defaults to ROLLBACK. Only a separately approved execution may specify `commit=true`. The SQL cannot verify Stripe evidence itself.

Then separately review and authorize 02-booking-repair.sql with `approved=true` and its own `review_reference`; it also defaults to ROLLBACK. The script requires the fee audit, original successful payment, unchanged balance, no refunds, accepted agreement, no existing operations or custody hold, no scheduled charge authorization, and unchanged schedule. It calls the canonical confirmation function, updates the existing job's derived payment status, asserts the resulting operations and event, resolves the existing internal alert and records a no-automatic-resend audit marker. Repeating the repair stops on changed preconditions. Use 03-verify.sql for read-only post-checks. No new charge, refund, payment, job or receipt is created.

## Expected side effects

The canonical booking status change generates exactly one delivery and one pickup operation for the existing job, with no employee assignments. The production trigger generates suggested windows on Dec 25, 2026 in America/Phoenix: delivery 00:00–02:00 and pickup 21:59–23:59. Both remain unconfirmed. The customer event is 13:00–17:00. Matthew must approve these generated defaults or separately arrange authorized scheduling. The repair refuses changed generated windows.

The existing customer-origin booking creates one booking_confirmed push event. Production notification control was enabled at inspection. The existing worker may send it to eligible owner/admin and opted-in manager installations under the current recipient policy. The previously completed booking_payment_received event is not recreated because the paid amount stays unchanged. The SQL does not invoke customer email, SMS or receipt senders. A repair audit marker prevents later deposit webhook retries from automatically resending those communications. Existing communication recovery remains a separate, explicitly authorized action. Existing SMS consent enforcement stays intact.

The booking status change also runs existing item synchronization and profitability triggers; job status synchronization can produce job activity/timeline audit records. Tax enqueue requires a final-payment tax snapshot, which was absent for this booking and is guarded. The scheduled-balance trigger requires authorization and saved Stripe payment credentials, all absent and guarded. No automatic collection is requested. The repair does not execute the webhook's communication or analytics path.

## Mobile

Operational upcoming defaults retain confirmed and pending bookings, including rentals overlapping today. Historical and explicit test filters remain available. A tenant-scoped custody summary highlights unresolved return holds even for past or canceled bookings, and opens a dedicated paginated review. The restricted hold/receipt lookup uses a privileged client only after active office authorization and returns IDs or a boolean; booking details still use the caller's RLS-bound client. Calendar remains date-scoped. No unresolved holds were found in the read-only platform-wide check. Dashboard remains navigation-only when operation projections are unavailable.

## Validation

Native PostgreSQL 17.12 ran the actual repository ledger, confirmation, operation-generation and payment-event functions against a disposable local schema. Two independent sessions contended on the same payment and booking. Tests covered duplicate replay, fee, amount, identity and tenant conflicts, guarded fee reconciliation, repeated repair rejection, job sync, operation windows, audit records and notification counts. A real local PostgREST instance verified custody filtering and cross-tenant exclusion. No production write was involved.

The macOS host rejects System V shared-memory allocation even for a minimal segment. The native server used a process-local POSIX-backed interlock shim for the small System V header. PostgreSQL's transaction engine, row locks and concurrent sessions were native. The shim does not emulate general System V semantics and is for disposable tests only. Standard native PostgreSQL without the shim remains desirable on CI before release. No branch was published for CI.

70 focused Node tests passed. Root and mobile TypeScript and focused lint passed. See scripts/test-jira173-native-postgres.sh for the reproducible native test. Set JIRA173_PG_INTERLOCK=1 only on affected macOS hosts. POSTGREST_BIN and, if needed, POSTGREST_LIBRARY_PATH enable the optional real PostgREST check.

## Release sequence

Obtain approval for the fee correction, generated windows and staff push side effect. Deploy the backend first only after separate approval, then perform the audited fee correction and guarded booking repair under the approved operational procedure. Recheck the ledger and event states with 03-verify.sql. Publish a compatible iOS OTA only after separate authorization and backend health verification. Matthew's physical iPhone acceptance remains open. Phase 6 stays on hold.
