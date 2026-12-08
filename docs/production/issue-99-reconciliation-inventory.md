# Jira #99 reconciliation inventory

Updated after production acceptance of the eight-booking historical reconciliation batch.

| State | Bookings | Count |
| --- | --- | ---: |
| Resolved | 58, 100, 119, 122, 123, 124, 125, 129 | 8 |
| Previously resolved | 111, 114, 116 | 3 |
| Fully paid; missing ledger record | 44, 103, 112, 120 | 4 |
| Unidentified payment source | 25, 37 | 2 |
| Aggregate mismatch | 6, 48, 76, 93 | 4 |
| Refunded booking exception | 88 | 1 |
| **Total outstanding** | **44, 103, 112, 120, 25, 37, 6, 48, 76, 93, 88** | **11** |

Current inventory: **9 resolved, 11 outstanding**. Jira #99 remains open. No additional production writes are authorized by this inventory update.

The next review scope is bookings **#44, #103, #112, and #120**. Their payment classification is intentionally not preselected; classification must come from the approved Stripe/webhook evidence and the booking/payment context.
