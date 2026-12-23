# Jira #136 acceptance matrix

Local results use synthetic data. Production acceptance remains pending.

| # | Scenario | Status |
|---|---|---|
| 1 | Add to unpaid booking | PostgreSQL pass |
| 2 | Add to partially paid booking | PostgreSQL pass |
| 3 | Add to fully paid booking | Same path, dedicated acceptance pending |
| 4 | Remove rental item | PostgreSQL pass, eligible standalone |
| 5 | Increase quantity | PostgreSQL pass via standalone addition |
| 6 | Decrease quantity | PostgreSQL pass, partial taxable line |
| 7 | Replace product | PostgreSQL pass, atomic taxable replacement |
| 8 | Add/remove accessories | Supported for independently priced nonpowered inventory; dedicated acceptance pending |
| 9 | Add/remove generators | Blocked pending electrical/operational reconciliation |
| 10 | Tables and chairs | Synthetic PostgreSQL pass |
| 11 | Modify package contents | Deferred, protected |
| 12 | Setup/teardown services | Deferred, protected |
| 13 | Unavailable inventory | Canonical resource validation; existing regression coverage |
| 14 | Concurrent overselling | Canonical locks reused; full production concurrency acceptance pending |
| 15 | Preserve agreed prices | Planner and PostgreSQL pass |
| 16 | Tax, discounts, fees | Synthetic tax/discount pass; live Stripe Tax pending |
| 17 | Outstanding balance | PostgreSQL pass |
| 18 | Overpayment | Rejected for financial review |
| 19 | Historical deposits/payments | PostgreSQL pass |
| 20 | No automatic charges/refunds | PostgreSQL and code-path checks pass |
| 21 | Scheduled collection | Authorization cleared and audited in PostgreSQL tests |
| 22 | Booking, invoice, job, ledger | PostgreSQL pass for eligible draft invoices and payment ledger preservation |
| 23 | Delivery/pickup manifests | Scheduled operation equipment summary updated; full authenticated manifest acceptance pending |
| 24 | Physical custody | Post-dispatch and powered changes blocked; advanced custody deferred |
| 25 | Manage Booking links | PostgreSQL token preservation pass; live customer flow pending |
| 26 | Duplicate amendments/notifications | PostgreSQL idempotency pass; no notification sent |
| 27 | Concurrent payments | PostgreSQL checkout lock and concurrent commit pass |
| 28 | Authorization and tenant isolation | PostgreSQL role, grant and tenant rejection checks pass |
| 29 | Failure rollback | PostgreSQL rollback pass |
| 30 | Desktop/mobile web | Synthetic Chrome pass with mocked API |
| 31 | Native iOS | Deferred |
| 32 | Native Android | Deferred |
| 33 | Audit history | PostgreSQL audit checks pass |
| 34 | Existing booking creation/editing | Full migration replay passes; 17 checkout harness failures match clean main, authenticated regression pending |

Jira #136 remains open. Advanced financial, package and custody scenarios retain their original acceptance criteria.
