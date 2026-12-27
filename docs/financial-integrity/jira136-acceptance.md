# Jira #136 acceptance tracker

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

## Coordinated additions

| Requirement | Local disposition | Remaining gate |
|---|---|---|
| Existing editor and amendment contracts | Preserved; full-schema synthetic taxable replacement and concurrency rehearsal | Issued invoice, fully paid, refund and advanced custody workflows remain restricted |
| Authorization visibility | Web and native history, timestamps, amount and status for authorized owners/admins | Physical device and authenticated acceptance |
| Authorization confirmation notifications | Durable queue and in-app event with recipient checks and replay fixture | Delivery worker/device acceptance and release activation |
| Authorization request resend | Existing guarded request flow and delivery uncertainty boundary retained | Authenticated workflow acceptance |
| Authorization reminders | Draft configuration, disabled by default; durable dedupe and suppression candidate | Matthew must approve exact schedule; delivery worker and consent recheck integration pending |
| Customer Manage Booking and confirmation | Existing approved flows preserved | Saved-card, updated confirmation, consent and device acceptance remain open |
| Discount transparency and consolidated quantities | Existing records and editor preserved | Complete customer presentation and amendment-history acceptance |
| Smart Upsell checkout | Legacy unversioned execution remains blocked | Revision-bound quote, customer acceptance, checkout claim and paid commit required |
| Financial delivery address | Unlinked unchanged-fee operational updates retained | Revision-bound quote, tax, invoice and customer approval contract required |
| Migration history | Existing mapping identifies 20261223190034 as repository 20261223184053 | Verify equivalent definitions before any separately authorized history reconciliation |

Production functionality reported verified by the owner remains separate from local candidate evidence. The 34 original rows above retain their historical status. No new formal acceptance is claimed. No historical booking was changed. Closure requires Matthew and Muse.

## Continued local evidence

Manage Booking now displays accepted line discounts only when the saved tax lines reconcile, consolidated physical quantities and committed change timestamps. Linked delivery addresses can be quoted for review without a write. Financial saves remain blocked. An owner-only draft form and unregistered reminder worker use current authorization evidence and existing consent checks. Synthetic worker tests cover suppression, duplicate claims, uncertainty and disabled operation. No schedule was activated or message sent.

Smart Upsell, financial address commits and atomic replacements require additional revision-bound database contracts. Advanced financial and custody cases, native editing, updated confirmations and full acceptance remain open. All original 34 scenarios remain above. No formal acceptance was added.

## Local contract continuation

The revision-bound Smart Upsell and customer delivery contracts now pass disposable synthetic database fixtures. The native editor is implemented behind default-off gates. The full chain and the supported standalone and draft-invoice cases do not establish issued-invoice, refund, powered equipment, package content, custody or physical-device acceptance. These remain open. Updated customer confirmations and approved reminder activation remain outstanding. Preserve all 34 original scenarios and the previous production evidence. See [the local handoff](final-local-report.md).

## Final draft review
Web and native editors can request an optional revision-specific confirmation. A disposable PostgreSQL opt-in/replay fixture and stubbed worker tests passed. Delivery remains disabled by default. Issued-invoice execution, refund handling, post-dispatch and partial-return custody, advanced package changes and physical acceptance remain open. New review guidance identifies unsupported invoice/custody/refund states without authorizing changes. All 34 original scenarios remain tracked. See [PR readiness](pr-readiness.md).

## Production security correction and iOS acceptance — December 26, 2026 (Arizona)

Matthew confirmed that the installed iOS application successfully opens bookings after the database permission correction. The reported “Booking unavailable or access has changed” regression is resolved for the tested iOS booking access path. This does not establish full native amendment or Android acceptance.

Production migrations 20261227040444, 20261227042107 and 20261227042320 retain service-only legacy booking details, restrict privileged RPCs and restore scoped operational label reads. Synthetic owner, manager, employee and cross-tenant checks passed. Anonymous PostgREST denial and public booking page availability were verified. Financial snapshots remain restricted.

Remaining acceptance and independent Muse review stay open. No ticket closure is recorded.

## Consolidated correction review

Reported Muse web subset 3 PASS / 4 FAIL / 4 BLOCKED (11 observations), separate from the 34 original scenarios. Matthew confirmed physical iOS PASS for launch, dashboard, booking detail, items/quantities, editor, add/remove preview, revised pricing and revised payment information. No amendment was committed. Android and controlled committed amendments remain outstanding. Local #1252 reuse and preview guidance do not establish production acceptance. Issued invoices, refunds, advanced packages and post-dispatch custody remain gated.

Reported aggregate counts cannot be mapped to individual formal rows without Muse’s row-level results. Preserve earlier evidence and keep the ticket open. See [correction report](production-acceptance-corrections.md).
