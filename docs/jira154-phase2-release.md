# Jira #154 Phase 2 release notes

## Schema and deployment order

1. Review the effective production definitions of `reserve_mixed_package_booking`,
   `accept_mixed_checkout_quote`, and `allocate_timed_rental_booking`. The additive
   migration checks its replacement anchors and aborts if the first two differ.
2. Rehearse `20261215000100_seasonal_furniture_offers.sql` against a disposable
   clone of the effective schema and run the booking transaction fixtures.
3. Apply the migration before deploying application code. Until the code is
   deployed, the new offer row does not change the existing Christmas landing.
4. Deploy the application only after the Jira #39 package checkout release gate
   and Jira #126 date/time changes are reconciled and acceptance tests pass.
5. Verify one package quote, checkout reservation, payment, confirmation,
   cancellation and expiration in an approved non-production environment.

## Forward recovery

The migration creates a tenant-owned offer row and extends existing functions.
If the application must be rolled back, first set the offer row `active=false`
through an approved operator change, then roll back the application. Keep the
table and booking snapshots so historical reservations retain their context.
Do not drop the table or restore earlier allocator functions while any seasonal
package reservation is active. Reconcile affected reservations before any
function rollback. No production SQL is part of this local work.

## Validation limits

The local PostgreSQL harness could not start on the development host because
the system shared-memory limit was reached. Migration rehearsal, concurrent
capacity checks, and operational record verification remain release blockers.
