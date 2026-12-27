# Consolidated production correction dispositions

## Evidence boundaries

Read-only production aggregate, Copper State Bounce, December 26 Arizona session:
13 eligible unbilled bookings total 50,683 cents, zero issued invoice balances
and zero eligible draft invoice balances. The sales outstanding query includes
unbilled bookings; invoice aging includes issued invoices only. This explains
the reported $506.83 / $0 in the inspected snapshot. No records were changed.
The dashboard now labels the scopes. Synthetic scope regression:
`tests/fixtures/acceptance-dashboard-scope.sql`.

The full disposable migration chain now includes an ACL-only legacy fixture.
Existing definitions are retained; missing signatures raise if invoked. The
fixture tests permission DDL, not production legacy function semantics. The
seven original production/security migrations are not rerun in production.
Synthetic authorization, delivery, upsell, outbox and claim checks run after
the chain. This is not proof of production schema equivalence.

## Muse findings

Each entry identifies candidate disposition and regression evidence. Source
contract tests do not establish browser acceptance. Muse must retest after a
separately approved release.

| Finding | Disposition and regression |
|---|---|
| Job Edit 404 | Scoped authorized job lookup restored; route contract test, job edit schedule tests; browser retest pending. |
| Job detail crashes for staff/manager | Scoped server reads and operational projection; route contract and payment presentation tests; browser retest pending. |
| Assisted booking inventory/add-ons | Price-blind create-only path and authorized catalog; assistedRentalBookingAction and database fixtures. |
| Owner reconciliation unavailable | Financial workspace gate before tenant-scoped server reads; route contract, financial dashboard tests. |
| $506.83 versus $0 | Explained by read-only scope aggregate above; dashboard scope SQL fixture. |
| Restricted Financial Outlook displayed zero | Hide entire section; route contract test. |
| Billing settings direct access | Deny before data fetch; route contract and authorization SQL fixture. |
| Financial/tax/payment notifications | Restrictive RLS policy plus recipient checks; authorization SQL and route contract. |
| Zero-dollar job #146 | No payment required projection; authorization SQL and payment presentation tests. |
| Operational payment indicators | Reconciled projection with fail-closed missing evidence; payment presentation tests and SQL fixture. |
| Owner payment history and reconciliation | Authorized scoped reads and recorded attempts; route contract and financial dashboard tests. |
| General item editor missing | Reused #1252 editor and revision contracts; amendment fixture and confirmation tests. |
| Job edit/detail blocks editor | Shared routing/read correction; route contract test; live retest pending. |
| Amendment history/consolidated quantities | Reused committed history and quantity presentation; amendmentReview tests. |
| $57.50 collection preview unclear | Explain revised balance delta; amendmentReview tests; controlled preview retest pending. |
| Authorization versus immediate payment unclear | Separate authorization controls and payment evidence; Manage Booking presentation and authorization tests. |
| Empty failures/history and quarantines | Separate recorded attempts and uncertain operations; route contract and automatic outcome tests. |
| Job #95 recovered payment missing failed attempt | Show historical attempt independently, no new collection for paid invoice; route contract and outcome tests. |
| Completed jobs outstanding | Dashboard scope explained; authorized reconciliation and payment history; scope SQL and outcome tests. |
| Failed notification settings | Explain automatic delivery and consent separately; notification policy and delivery tests. Actual receipt remains unverified. |
| Lifecycle conflates authorization and payment | Separate evidence and operational state; payment presentation and outcome tests. |

The supplied aggregate Muse counts do not identify every formal matrix row.
Do not infer individual formal PASS/FAIL changes. Preserve the original
matrices and request row-level retest evidence. #183 formal acceptance remains
0/30. Physical iOS passes remain recorded, with no committed amendment.

## #1252 comparison

Selectively incorporated editor, native editor route and booking controls,
revision review guidance, optional confirmation outbox/worker, and disabled
authorization reminder drafts/worker. The outbox has a new migration timestamp.
Do not run the original outbox migration as well. No automatic reminder schedule
or delivery policy is activated. Issued-invoice execution, refunds and
overpayments, advanced package changes, and post-dispatch/partial-return custody
remain gated. Physical Android and controlled committed amendments remain open.
Keep #1252 unchanged until separate supersession review.

## Release recommendation

Draft review GO. Merge/deployment NO-GO pending successful applicable CI,
security review and explicit owner approval. Three new SQL migrations are
required in order 20261227050000, 20261227050100, 20261227050200, after the
existing security migrations. Verify grants, RLS and contracts before activating
application code. Preserve audit and outbox rows on rollback and use reviewed
forward corrections for applied SQL. New native editor functionality requires
an approved native update for installed clients to receive it; no update or
build is authorized now.

## Remaining acceptance

- Muse: retest owner, manager and assigned employee job detail/edit and assisted
  booking; deny cross-tenant/direct financial access and billing settings.
- Muse: verify dashboard scope, reconciliation, redaction, notification access,
  zero/partial/failed/uncertain states, historical recovery without recollection.
- Matthew: verify Android and remaining physical scenarios; preserve iOS passes.
- Matthew: separately authorize controlled synthetic committed amendments,
  inventory/ledger synchronization and authorization/revocation scenarios.
- Muse: validate consent, deduplication, safe lock recovery and authorized
  notification receipt using approved evidence. Never fail a real payment.
- Matthew: approve any merge, production migration, deployment, native release
  and eventual ticket closure separately. Keep all tickets open.
