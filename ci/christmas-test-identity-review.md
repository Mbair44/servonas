# PR #1116 test identity review

The seven removed identities in `issue-101-expected-tests.json` asserted the former December 25 pricing or public date-range behavior. The replacement identities below are passing tests for the approved December 23 single-day policy. This changes the expected test inventory only; it adds no approved failure or exception.

| Removed identity (test name) | Replacement identity (file and test name) | Coverage retained |
| --- | --- | --- |
| extended Christmas checkout persists the reviewed amount and charges only the deposit | `tests/bookingTaxCheckout.test.ts` · Christmas checkout rejects extended dates | Invalid extended requests cannot allocate inventory or open payment. The companion White Castle route test verifies the accepted total, deposit, allocator dates, and Stripe session. |
| Christmas promotion preselects Dec 23–26 and keeps the Dec 25 price | `tests/christmasRentalOffer.test.ts` · Christmas uses December 23 pricing and the fixed December 23–26 occupied window | Fixed delivery/pickup dates and independent pricing/occupancy. |
| Christmas promotional pricing only applies to the corrected rental window | `tests/christmasRentalOffer.test.ts` · Christmas date, tenant, product, and expiry restrictions reject manipulation | Exact window, tenant, inflatable eligibility, and cutoff. |
| server promotion context keeps the Dec 23–26 reservation window but prices Dec 25 once | `tests/christmasFlowWiring.test.ts` · allocator retains the occupied dates and shifts only the campaign pricing lookups | The allocator keeps real reservation dates while changing the pricing lookup. The PostgreSQL CI rehearsal verifies the resulting price and conflict behavior. |
| Christmas extensions use the configured holiday base and existing rate rules across weekdays and weekends | `tests/christmasRentalOffer.test.ts` · public rentals are single day unless the exact authorized promotion applies | Public extensions are rejected and the fixed campaign window remains allowed. |
| extended Christmas line quantities reconcile with the booking total and payment split | `tests/christmasRentalOffer.test.ts` · White Castle $185 rental produces a $92.50 deposit without altering tax or delivery | Approved price and deposit split; the companion route test verifies persisted checkout and Stripe session creation. |
| party rental booking supports a date range, item-aware calendar, and checkout delivery time selection | `tests/partyRentalDateAwareFlow.test.ts` · party rental booking selects one public date, keeps item-aware availability and delivery times | One-tap date replacement, item-aware availability, and operational time selection. |

The comparator's approved-failure baseline and critical-test inventory are unchanged. No assertion was weakened to make a failing test pass.
