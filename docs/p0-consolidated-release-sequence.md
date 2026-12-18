# P0 consolidated release sequence

The consolidated branch preserves the approved inventory and financial commits.
The security migration is already present on main with the identical SQL body.
This document is a review plan. It does not authorize production execution.

## Migration order

Compare the production migration ledger and deployed definitions with the
approved main baseline before scheduling any release. The repository alone
cannot establish which migrations production has applied.

1. `20261217040000_p0_rpc_security_hotfix.sql` is the security prerequisite
   already on main. Do not reapply it if the ledger confirms it was applied.
2. `20261217050000_p0_rental_return_custody.sql`
3. `20261217060000_p0_completion_payment_claim.sql`
4. `20261217060001_p0_verified_payment_retry.sql`
5. `20261217060002_p0_checkout_collection_coordination.sql`
6. `20261217060003_p0_completion_billing_receipts.sql`

The five missing files are additive and have unique versions. Existing
historical duplicate version groups remain subject to the reviewed
`scripts/normalize-ci-migrations.mjs` dispositions. The disposable rehearsal
uses that normalization and its legacy fixtures. Do not push the disposable
normalized files to production or blindly replay historical migrations.
Reconcile the actual production ledger and approved deployment procedure
before applying only the missing versions in the order above.

## Release gates

- Require the combined P0 CI run, including native PostgreSQL authorization,
  inventory and payment concurrency, and the full disposable rehearsal.
- Review any pre-existing hosted checkout sessions and ambiguous payment
  operations before enabling immediate collection. Preserve ledger evidence.
- No scheduled collection activation, guard relaxation, historical backfill,
  production SQL, or customer charge is authorized by this PR.
- The mobile server gate `P0_MOBILE_RENTAL_COMPLETION_ENABLED` defaults off.
  Keep it off until backend release approval and physical-device acceptance.
  The development flow uses the existing primary technician transition and
  database completion guards. Return evidence may be saved even if a subsequent
  guarded transition is rejected. Retrying can resume without a second receipt.
- The exception path records quantities and leaves the job open. Office
  resolution is required before bulk confirmation after an exception.
