# Jira #136 Phase 3B release readiness

## Decision

**NO-GO for production execution.** The local backend candidate passes the synthetic PostgreSQL integration and concurrency gates described below. A live Stripe Tax calculation could not be obtained through the available credential path. No production changes, payment attempts, checkout sessions, tax transactions or notifications were made. Production deployment and migration approval are also outstanding.

## Booking #182 / job #154

Read-only production evidence identifies booking `39501b97-b4ab-44be-a1ea-db94c51b0a9d`, job `2550afba-e700-4561-b258-8fc728e2f348`, Copper State Bounce. Booking is confirmed, job and both rental operations scheduled. Rental dates are December 25, 2026, 00:00–23:59 Arizona time. There are no existing invoices or active checkout claims in the inspected records. One succeeded Stripe payment of $20.85 is recorded. No completed-job collection operation was found.

| Item | Original | Addition | Revised |
|---|---:|---:|---:|
| 6 FT Plaste Rectangular Table | 2 | 1 × $10.00 | 3 |
| White Folding Chair | 16 | 4 × $2.50 | 20 |

Stock is 31 tables and 210 chairs. The booking reserves 2 and 16 respectively; the read-only overlapping-reservation check found no other reservations. Availability is a point-in-time observation and must be checked again under the commit locks. Both products are active, nonpowered, and map to their own physical resources.

The historical assisted pricing snapshot records $55.00 subtotal, $16.50 discount and $41.70 total. The effective discount is 30% of $55.00. The booking's separate `discount_cents` is zero and no discount code or structured discount snapshot was found. The owner explicitly approved extending that effective percentage. The prior tax is $3.20 and delivery is $0.00. No setup service is selected in the inspected assisted snapshot.

| Financial preview | Amount |
|---|---:|
| Historical total | $41.70 |
| Additional gross equipment | $20.00 |
| Approved additional discount | −$6.00 |
| Additional taxable amount | $14.00 |
| Additional tax, **estimate only** | $1.16 |
| Revised total, **estimate only** | $56.86 |
| Historical payment, unchanged | $20.85 |
| Revised outstanding, **estimate only** | $36.01 |

The historical Stripe Tax evidence shows 8.3% across Arizona, Maricopa and Gilbert. The new amounts are $7.00 per product after discount. Applying the historical rate with per-line rounding yields $0.58 each. The available Vercel environment injection reported that production secrets cannot be retrieved, so no new live Stripe Tax calculation was made. Obtain the connected-account calculation from a trusted runtime before treating these figures as authoritative. The server preview uses the existing booking tax provider and fails closed on provider errors.

## Implementation

The Phase 3A commit `f0be6a46af43be036cc0c371ca6750b3e727aaee` remains intact. This branch modifies its still-unreleased migration and gated package proposal, acceptance and commit routes. It adds ledger and refund checks, actor verification, explicit customer acceptance evidence, tax configuration freshness checks, prior authorization evidence, job payment status synchronization and atomic reconciliation for a single unpaid draft invoice. Issued, paid or multiple invoices fail closed and require the existing financial amendment workflow and further integration. Booking #182 has no invoice.

The existing rental price resolver, booking tax provider, Stripe Tax lifecycle binding, shared physical reservation assertion, booking financial lock, payment ledger, amendment revisions, financial snapshots and audit tables are reused. Proposal and execution flags default off. No charge or refund is initiated by this service. Historical payment rows are untouched. The original package snapshot is retained and standalone additions are recorded alongside it.

## Consent and collections

The original authorization was recorded by `customer_checkout` using `assisted_rental_v1` on December 19 at 21:15:58 UTC. Collection was scheduled for December 26 at 06:59 UTC. It does not establish consent to collect the increased amount. The transaction records the old authorization source, version, time, scheduled date and balance in the audit entry, then clears the active authorization and scheduled collection fields. The existing completion payment claim checks current authorization under the same booking lock. An in-flight or uncertain payment, active checkout, unresolved refund or inconsistent ledger blocks the amendment. A plain failed attempt without verified final evidence is also blocked for review.

The customer can open the existing Manage Booking link and select **Pay now** for the revised balance. This uses the existing hosted payment workflow. The current confirmed-booking flow does not offer renewed off-session authorization for a changed amount. Do not restore the old schedule or charge the saved card. Staff-recorded agreement to the amendment is separate from payment authorization. No communication was sent.

## Local validation

- PostgreSQL 17 migration-chain rehearsal, using the repository's normalized legacy baseline and all 545 migrations. Auth, Storage and Vault compatibility stubs are local and inert. This is a full repository schema replay, not a clone of production data.
- Compared column inventories for 19 relevant production tables with the replay. No production-only columns were found. The local legacy booking baseline has nine extra old columns. This comparison does not prove identical triggers, functions or privileges.
- Full-schema synthetic cases exercise the $41.70 booking with $20.85 paid and an unpaid draft invoice variant, reservation totals, job status, manifests, unchanged link and payment records, audit, stale revision, revoked role, active checkout, rollback and replay.
- Native concurrent sessions verified checkout blocks amendment and simultaneous identical commits produce one amendment. Focused PostgreSQL tests also exercise competing inventory reservations and payment locks.
- Four package planner tests pass. Focused regression suite 56/57 passed. The failing checkout policy source assertion also fails on clean main `a458befd24bff6af711c158af0d36c2e01bb79c0`. It is pre-existing.
- Typecheck exits 2 on both clean main and candidate. Both produce the same 88 diagnostic lines in this workspace with its incomplete dependency installation. No candidate-only diagnostics were found.
- Reproduce the local full chain with PostgreSQL 17 and Node on PATH using `bash scripts/test-jira136-native-schema.sh`. The script creates and stops its own Unix-socket-only cluster, then clones its local database for integration tests. Local schema and logs remain in the printed temporary directory for inspection. The focused suite is `bash scripts/test-jira136-package-postgres.sh`.

## Earliest controlled execution

1. Obtain separate owner approval for migration and deployment. Review the exact migration and ensure version `20261223040236` is absent from the production migration history. It was absent during read-only inspection.
2. Deploy the gated backend through the approved release process. Verify the schema, tenant authorization and provider configuration. Keep execution disabled until review.
3. From a trusted runtime, obtain a fresh non-charging connected-account Stripe Tax calculation and canonical inventory/price preview. Resolve any discrepancy and obtain owner approval of the exact total. Reject changes in booking, tax, inventory or payment state.
4. Enable the gated proposal and execution only for the controlled window. Set `JIRA136_PACKAGE_BUSINESS_ID` to the authorized tenant and explicitly enable `JIRA136_PACKAGE_PREVIEW_ENABLED` and `JIRA136_PACKAGE_COMMIT_ENABLED`. An authenticated owner/admin uses the package-proposal route to preview then propose with the displayed summary hash, a unique idempotency key, 3000 discount basis points and an explicit authorization reason.
5. Record actual customer acceptance through the existing acceptance route with the matching summary hash, booking and revision, `customerAcceptanceRecorded: true`, and a factual reason. Do not invent acceptance. The proposing administrator confirms through the package-commit route.
6. Verify booking, physical reservations, job, both manifests, ledger, audit and cleared collection authorization. Check the original Manage Booking link. Any customer communication or payment is a separate authorized action. Disable execution after verification.

These steps are a proposed procedure. No production step has been executed. The general editor, removals, replacements, issued-invoice adjustments and native applications remain outside this increment. The original ticket remains open.

## Acceptance matrix

Local evidence covers the narrow addition path. “Pending” remains part of Jira #136.

| # | Scenario | Phase 3B status |
|---:|---|---|
| 1 | Add to unpaid booking | Local pass, including draft invoice |
| 2 | Add to partially paid booking | Local pass |
| 3 | Add to fully paid booking | Pending dedicated case |
| 4 | Remove product | Pending |
| 5 | Increase quantity | Local pass via additive standalone lines |
| 6 | Decrease quantity | Pending |
| 7 | Replace product | Pending |
| 8 | Add/remove accessories | Addition supported for eligible nonpowered products; removal pending |
| 9 | Add/remove generators | Pending; powered products rejected |
| 10 | Tables and chairs quantities | Local addition pass |
| 11 | Modify package contents | Pending; historical package retained |
| 12 | Setup and teardown | Pending; selected setup rejected |
| 13 | Reject unavailable inventory | Local pass |
| 14 | Prevent oversell | Local concurrent reservation pass |
| 15 | Preserve agreed prices | Local pass |
| 16 | Taxes, discounts and fees | Synthetic tax and discount pass; live tax pending |
| 17 | Additional balance | Local pass |
| 18 | Overpayments | Pending for reductions |
| 19 | Preserve deposits and payments | Local pass |
| 20 | No unauthorized charge/refund | Local guard pass; no provider execution |
| 21 | Scheduled collection | Local authorization clearing and lock checks pass |
| 22 | Booking, invoice, job, ledger | Local pass for no invoice or unpaid draft; issued invoices pending |
| 23 | Delivery and pickup manifests | Local operation summary pass |
| 24 | Physical custody | Pre-dispatch only; delivered amendments pending |
| 25 | Manage Booking links | Local token preservation pass |
| 26 | Duplicate amendments and notifications | Concurrent replay pass; notifications pending |
| 27 | Concurrent payments | Local checkout race pass |
| 28 | Authorization and tenant isolation | Local revoked-role and cross-tenant rejection pass |
| 29 | Failed amendment preserves booking | Local rollback pass |
| 30 | Desktop and mobile web | Pending |
| 31 | Native iOS | Pending |
| 32 | Native Android | Pending |
| 33 | Audit history | Local audit pass |
| 34 | Booking creation/edit regression | Focused checks only; full acceptance pending |
