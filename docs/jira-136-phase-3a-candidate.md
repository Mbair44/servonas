# Jira #136 Phase 3A local candidate

## Status

Local backend candidate for owner review. Production release is **NO-GO** pending
full-schema integration testing, a fresh authoritative tax quote, and owner
approval of release and collection handling. No production changes were made.

## Booking #182 / job #154

Read-only production evidence identifies booking
`39501b97-b4ab-44be-a1ea-db94c51b0a9d`, confirmed, with scheduled operations.
The rental runs December 25, 2026 00:00 through 23:59 Arizona time. The saved
package is Seating for 12 at $45.00, plus four chairs at $2.50 each. Existing
physical quantities are two tables and sixteen chairs. The requested change
adds one 6 FT Plaste Rectangular Table and four White Folding Chairs.

The assisted pricing snapshot records $55.00 subtotal and $16.50 discount.
The effective discount is 30%. The saved tax lines allocate $11.10 to chairs
and $5.40 to tables, each 30% of its gross allocation. The booking's separate
discount_cents field is zero, so using that field alone would lose the
accepted discount. The snapshot does not independently record whether the
original UI used a percentage or a fixed amount. The owner authorized
extending the effective 30% rate to these additions.

| Amount | Saved | Proposed |
| --- | ---: | ---: |
| Rental subtotal | $55.00 | $75.00 |
| Discount | $16.50 | $22.50 |
| Tax | $3.20 | $4.36* |
| Booking total | $41.70 | $56.86* |
| Paid | $20.85 | $20.85 |
| Outstanding | $20.85 | $36.01* |

Additional gross $20.00 less $6.00 discount leaves $14.00 taxable.
The original automatic-tax breakdown totals 8.3%, implying $1.16 additional
tax at the same jurisdiction and rounding. These starred figures are a
reconstruction, not a fresh Stripe Tax calculation. A live authoritative
provider quote is required before execution. No setup fee is selected in
the saved snapshot. Current catalog stock is 31 tables and 210 chairs;
availability must be rechecked under the reservation lock at commit.

The original successful checkout is linked to the $20.85 payment. The booking
has a scheduled authorized balance collection. The candidate clears the old
automatic authorization and schedule on amendment, requiring a new
authorization for the revised amount. This avoids silently charging more.
The owner must approve this collection policy before release.

## Candidate design

Owner/admin-only workspace routes prepare a server quote and persist a
proposal after a matching displayed-summary hash. The existing acceptance
route records customer acceptance. A separately gated commit uses the
canonical booking financial lock, checks the revision and current price
configuration, checks shared resource demand under the canonical inventory
lock, and rejects pending payments, active checkout claims, unresolved
operations, existing invoices, mixed checkout bookings and powered equipment.

The transaction inserts booking items, reservations and bundle revenue
allocations, updates booking totals and scheduled operation summaries,
clears the prior automatic collection authorization, and records canonical
financial adjustment and audit evidence. Existing payment rows, booking
identity and Manage Booking links are untouched. The original assisted
snapshot remains available; the current amendment totals are stored
separately. No payment or refund is initiated. The #8 final-payment outbox
recognizes the additive tax only after the full ledger is settled and the
connected-account evidence is verified.

Both environment gates are off by default. The proposed migration has not
been run against production. The existing invoice case is blocked until
invoice-line reconciliation is implemented and verified. No web editor or
native interface is included in this increment.

## Validation and limitations

Run `node --experimental-transform-types --test lib/bookingManage/packageAmendmentPlan.test.ts` with Node 24,
and `bash scripts/test-jira136-package-postgres.sh` with local PostgreSQL
binaries on PATH. The script creates a disposable cluster, exercises the
candidate migration and canonical capacity and #39 inventory triggers against
a reduced fixture, tests rollback, idempotency, stale prices and inventory,
permission grants, concurrent payment locking and competing reservations,
and checks deferred #8 tax recognition. It stops the cluster and leaves its
temporary logs for inspection.

The reduced fixture stubs the proposal lifecycle helpers and final-paid
ledger predicate. It does not replace a full Supabase schema rehearsal.
Full repository typecheck currently fails on missing workspace dependencies
and unrelated implicit-any errors in the available installation. No new
errors were reported for the candidate files. No production provider call,
web UI acceptance, native acceptance or deployment was performed.

## Acceptance matrix

| # | Scenario | Phase 3A status |
| ---: | --- | --- |
| 1 | Add to unpaid booking | Pending full-schema acceptance |
| 2 | Add to partially paid booking | Synthetic transaction passed |
| 3 | Add to fully paid booking | Pending end-to-end acceptance |
| 4 | Remove item | Deferred |
| 5 | Increase quantity | Additive quantity supported; UI pending |
| 6 | Decrease quantity | Deferred |
| 7 | Replace product | Deferred |
| 8 | Add/remove accessories | Standalone additions only; removal deferred |
| 9 | Add/remove generators | Deferred electrical review |
| 10 | Tables/chairs quantities | Synthetic additive case passed |
| 11 | Modify package contents | Deferred; historical package preserved |
| 12 | Setup/teardown | Deferred |
| 13 | Reject unavailable stock | Synthetic passed |
| 14 | Concurrent inventory | Local concurrent test passed |
| 15 | Preserve agreed prices | Synthetic package baseline passed |
| 16 | Tax, discounts, fees | Discount tested; live tax and fees pending |
| 17 | Additional balance | Synthetic passed |
| 18 | Overpayment | Deferred |
| 19 | Historical deposits | Synthetic passed |
| 20 | No automatic charge/refund | No provider execution path; integration pending |
| 21 | Scheduled collections | Authorization cleared; reauthorization required |
| 22 | Booking/invoice/job/ledger | Booking/job fixture passed; invoice case blocked |
| 23 | Delivery/pickup manifests | Scheduled operation summary updated; UI pending |
| 24 | Physical custody | Pre-dispatch only; delivered blocked |
| 25 | Manage Booking links | No token changes; end-to-end pending |
| 26 | Duplicate amendments/notifications | Replay passed; no notification dispatch |
| 27 | Concurrent payments | Local lock and pending-payment test passed |
| 28 | Authorization and tenants | Owner/admin route guards and RPC grants; full RLS tests pending |
| 29 | Failed amendment rollback | Injected failure passed |
| 30 | Desktop/mobile web | Editor and acceptance pending |
| 31 | Native iOS | Deferred |
| 32 | Native Android | Deferred |
| 33 | Audit history | Synthetic audit evidence passed |
| 34 | Existing booking regression | Full suite pending |

Keep Jira #136 open. #138 retains advanced repricing, credits and refunds;
#116/#170 retain refund review and execution controls. #183 retains payment
recovery, and #185 retains customer pay-in-full authorization.
