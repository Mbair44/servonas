# P0 completion financial safeguards

This candidate is stacked on the inventory and security PRs. It does not relax status or custody guards, enable scheduled collection, or activate the technician equipment sheet.

## Collection

Office financial access follows the existing owner/admin capability. Web and mobile offer immediate collection for an authorized outstanding balance and allow deferral. The server checks the role again. Assigned technicians continue through the tenant's existing billing policy and receive no new financial controls. A saved card alone does not establish customer consent.

A completion receipt is captured with the status transition. A single claimant runs the canonical billing workflow. Interrupted or ambiguous operations require authorized review. Existing completed jobs are not backfilled. Explicit retries use the existing financial actions and do not reopen jobs.

The payment claim locks the booking and invoice, checks the current obligation, customer authorization, currency, account and pending ledger entries, and reuses the canonical provider identity. A verified canceled Stripe intent is required before a retry can create a new identity. Previous ledger rows and retry evidence are retained. Unknown outcomes remain quarantined.

Hosted booking checkout claims coordinate with completion and invoice payments. Claims remain active after an ambiguous provider error. Signed webhook processing releases them after successful reconciliation or verified expiration. Unattached or ambiguous claims require investigation with Stripe evidence. No automatic expiry is assumed.

## Migrations

- `20261217060000_p0_completion_payment_claim.sql`
- `20261217060001_p0_verified_payment_retry.sql`
- `20261217060002_p0_checkout_collection_coordination.sql`
- `20261217060003_p0_completion_billing_receipts.sql`

Apply only after owner approval and the security/inventory migrations. No historical cleanup is included. Review lock contention and existing payment entry points during rollout. Retain receipts and ledger records on rollback.

## Validation

Run `node --test tests/p0CompletionPayment.test.mjs` for embedded PostgreSQL behavior. Run `PG_BIN_DIR=/usr/lib/postgresql/16/bin bash scripts/test-p0-completion-payment.sh` on an isolated Linux runner for native authorization, balance, retry and concurrent claim checks. The P0 GitHub workflow also rehearses the full disposable migration chain, checks versions, typechecks web/mobile and compares the seven known financial failures with main.

Physical-device acceptance remains pending. The native return sheet stays disconnected until release gates and owner authorization. No production SQL, payments or scheduled collection activation are authorized.
