# Jira 38 configuration review

No production SQL has been executed. The SQL file ends in ROLLBACK.
It contains an UPDATE for review and is not a read-only script. Review
the trigger definitions and underlying trigger functions before authorizing
any execution. Database rollback cannot undo external effects of triggers.

## Separately authorized release

1. Deploy and verify the application first. Confirm all instances use the
   mileage resolver. Review in-flight quotes and prevent unsafe checkout
   through a separately approved operational control if necessary.
2. Capture the pre-change rule and trigger evidence in the restricted change
   record. Check the tenant, rule ID, active status, minimum, categories,
   all zone values, timestamp and other active rules. Abort on drift.
3. Matthew must authorize the exact configuration change and execution
   procedure separately. The reviewed script rolls back. A separately
   approved execution copy may replace the final ROLLBACK with COMMIT only
   after checking the assertions and trigger behavior.
4. After an authorized commit, verify the stored row and fresh quote-only
   results. The SQL change bypasses the server action's
   revalidateTag("public-promotion-inventory"). Use the approved application
   cache invalidation mechanism for that tag if available. Otherwise wait
   at least the public booking cache's 300-second TTL, reload and verify
   fresh data before accepting the change. Check all serving instances.
   Checkout reads current pricing independently.
5. Muse independently checks all 20 original acceptance items. No payment
   submission or customer communication is authorized by this assignment.

## Rollback

Stop the rollout if fees, minimums, tax, deposits or availability disagree.
Use the approved application rollback process. If the configuration was
changed, obtain separate authorization to restore the recorded prior value
using the same tenant/rule and unchanged-field guards. Review the risk that
restoring zero under the old application reintroduces undercharging. If
safe pricing cannot be maintained, seek approval to suspend affected online
checkout. Invalidate the public cache or wait for its TTL and verify again.
Do not change historical bookings, ledger entries or balances.
