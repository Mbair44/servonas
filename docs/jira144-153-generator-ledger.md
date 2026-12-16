# Generator ledger coordination

The #104/#144 insert and update triggers exclude admin-origin add-ons. Both
customer and office writes now use the existing booking inventory ledger and
resource advisory locks. Standalone allocation remains the authority for
rental items. Generator add-ons require a catalog generator and a linked
booking. A job-only add-on without a linked booking is rejected.

## Proposed rollout

1. Review the read-only `jira144-153-generator-reconciliation.sql` against the
   target environment. Review historical gaps separately. Resolve conflicts,
   incomplete rows, missing mappings and unlinked bookings manually before
   applying the migration. Check the booking #106 deadline, never-expire flag,
   deposit, amount paid and payment evidence in the targeted results.
2. Validate the migration and behavioral/concurrent fixtures on a disposable
   migrated Supabase database. The concurrency setup commits synthetic data
   and requires an empty disposable database. Destroy it afterward. The
   behavioral script rolls its fixtures back.
3. After explicit authorization, apply the migration in a maintenance window.
   The transaction installs the guards and reconciles eligible missing rows.
   Conflicts or a failed locked capacity check abort the whole migration.
4. Repeat the read-only report. Eligible future add-ons should be
   `already_reserved`; historical and expired rows remain separately reported.
   The reconciliation function should return zero on a second authorized run.

The allocator's existing overlap sum can conservatively reject a long window
that overlaps disjoint reservations. A report marked ready does not override
that locked check. Investigate rather than forcing the insert.

## Acceptance gates

The behavioral fixture covers standalone/add-on blocking in both directions,
admin/customer origins, non-overlap, tenant isolation, quantity changes,
rescheduling, cancellation, expiration, removal, idempotency and financial
totals. The concurrent shell fixture uses two database sessions and expects
exactly one claim to succeed. Check electrical and tax snapshots against the
same inputs before and after in the disposable environment.

## Production evidence

Booking #129 is historical if its December 12 rental has ended. Do not
backfill it into active capacity. Booking #143 is expired and excluded.
Booking #106 is a pending-payment hold unless an unpaid request has passed its
deadline and is not marked never-expiring. The assisted unpaid workflow can
set the never-expire flag. The audit supplied no deadline or payment values,
so its actual policy outcome requires the targeted read-only result.
Conflicting net payment evidence requires manual review and retains capacity. An
expiry-due booking should be handled by the existing expiration workflow;
this migration does not change booking statuses.

Existing ledger rows for pending bookings still count until the existing
expiration workflow changes status. No booking prices, tax or electrical
snapshots are rewritten. Future generator operational rows may change after
a profitability snapshot, while historical rows and rental-item guards
remain protected. Review this distinction with #153 before release.
