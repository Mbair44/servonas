# Phase 3C reservation foundation

## Phase 3C.7 customer integration status

The customer package-cart panel now has a server-backed checkout entry point at
`/api/public-booking/[businessSlug]/mixed-cart/checkout`. It preserves the
existing cart and contact fallback while returning a controlled error when the
server release gate is disabled. The gate is enforced server-side through
`MIXED_PACKAGE_CHECKOUT_ENABLED` and, optionally, a comma-separated
`MIXED_PACKAGE_CHECKOUT_BUSINESS_IDS` allow-list; browser state cannot enable it.

The route intentionally fails closed until the full customer identity, accepted
quote, and connected-payment rollout is enabled together. No reservation,
payment attempt, or customer communication is created by the gated path.

### Phase 3C.7b implementation

### Existing checkout integration correction

The existing `/api/checkout` route now dispatches package-bearing submissions
through the already implemented gated mixed transaction adapter. It forwards
the same customer form payload (including address, email, dates and package
selections) to authoritative quote acceptance and durable payment recovery;
individual-only requests continue through their original path. The gate remains
off by default, so this dispatch cannot create a reservation or payment in the
current environment.

The package cart now enters the existing checkout screen instead of rendering
or requiring a second customer-facing checkout page. Its submission contract
includes the package selections alongside the legacy `items` array, and the
existing checkout route rejects those selections unless the server gate is
enabled. Individual-only checkout remains unchanged. Package transaction
dispatch remains gated pending the final adapter that maps these selections to
the accepted-quote transaction while reusing the existing delivery, tax,
deposit and payment pipeline.

The gated route now supports `action: "quote"` and `action: "submit"`. Quote
requests run `quoteMixedCheckout`, issue a signed server identity bound to an
HTTP-only checkout-session cookie, and return the authoritative financial
snapshot. Submission verifies that identity and calls `acceptServerMixedCheckout`
before recovering or creating the durable Stripe attempt through
`startOrRecoverMixedStripe`; invoice-later and finalized states return without
creating Stripe objects. The route remains default-off and rejects incomplete
addresses, changed fingerprints, unsupported configurations, and cross-tenant
identities before any reservation/payment side effect.

Customer form wiring and connected Stripe/browser verification remain deferred;
the public gate is not enabled by this change.

Public mixed checkout remains gated in the booking client and the checkout
route. The Phase 3B preview is still read-only. The new SQL entry point is a
service-role-only reservation boundary, with no public caller.

Apply 20261203000100 after the Phase 2 migrations and the existing bundle,
date-pricing and amendment-hold migrations. It resolves fixed component
quantities under package row locks, checks visibility, revision and package
price, aggregates direct and package demand, and calls the existing
calendar-day allocator. That allocator uses the existing physical inventory
locks and its amendment-hold trigger. At the reservation-foundation stage, a conflicting alias selection failed
closed under the allocator's legacy shared-listing rule. Phase 3C.4
addresses that restriction for mixed reservations. The pending
reservation, versioned package snapshot and replay receipt commit together.
The receipt stores a request fingerprint. The same key and request returns
the original reservation and a different request with that key conflicts.
The fixture exercises independent connections competing for the same stock.

Version 2 of the existing snapshot stores package lines, component names,
quantities and standard-rate weights, alongside direct customer-facing lines.
The customer management view understands these rows. Physical booking rows
are still the allocator's grouped equipment rows. Do not use them as payable
invoice lines for version 2. Invoices, receipts, confirmations, historical
revenue attribution, and administrative amendment paths still need version-2
support. The management view hides its add-rental control for version 2.

## Critical gates before wiring checkout

- Phase 3C.2 implements the internal `quoteMixedCheckout` calculation using
  the existing date resolver, package resolver, catalog add-on rules, promo
  validator, delivery quote and booking tax calculator. The public gate
  remains in place. The reservation foundation currently writes a pending
  rental subtotal and does not bind the full financial quote.
- Reconcile projected inventory with the calendar-day allocator, including
  shared aliases and restrictions. Existing gates must remain for checkout-only
  options and add-ons whose constraints cannot yet be enforced atomically.
- Add a durable payment-attempt state to coordinate the reservation with the
  existing Stripe Connect flow. Use one booking-scoped Stripe idempotency key
  and the existing platform fee contract. On an ambiguous Stripe timeout,
  reconcile the attempt before releasing inventory or permitting a retry.
  Resume an existing session after browser refresh. Release inventory only
  after confirmed failure, cancellation or expiry through existing lifecycle
  handlers. Use the existing verified webhook and reconciliation paths for
  payment confirmation and capture conversion once per booking UUID.
- Verify customer documents and block unsafe server-side amendments before
  enabling mixed bookings. Verify discounts, taxes, deposits, duplicate webhook
  delivery, fee caps and refunds with mocked or isolated payment fixtures.

No mixed Stripe attempt was made in this phase. Full-schema, authenticated
browser and storage validation remain deferred. Do not deploy this migration
or enable mixed checkout from the fixture evidence alone.

## Phase 3C.2 financial handoff

The calculator accepts identifiers and quantities within the verified tenant
context. It returns priced lines, package revisions and component weights,
the delivery and tax snapshots, discount, total, deposit, remaining balance,
and the existing public-rental eligible payment allocation when money is due.
It allocates each package's price across its components using the same
integer-cent weights as legacy bundle checkout. The tax calculator applies
component tax treatments and discounts once. Selected-item coupons match
the priced line IDs, never component IDs inside a package. Order-wide coupons
include delivery under existing rules; catalog add-ons are excluded.

Public rental checkout currently uses percentage deposits (100% for full
payment and 0% for invoice later). It does not have an existing fixed deposit,
separate refundable security deposit, or general booking-fee policy to
inherit for this flow. Inventory-backed add-ons are excluded by the existing
public catalog rule. Explicit selections for operators, themed banners,
booking options, special event offers, overnights and extended hours are
rejected. Required/default operator selections and required booking options
also fail closed. Automatic tax provider errors block the internal quote.

Before enabling checkout in 3C.3, canonicalize the tenant, cart, dates,
package revisions, verified destination, and financial outputs into a
server-side quote fingerprint. Exclude volatile provider timestamps from
replay identity, while preserving the accepted provider/tax snapshots.
Persist the accepted quote and bind its fingerprint to the same reservation
receipt transaction. Reject stale quotes and reserve any coupon redemption
atomically or with a recoverable state transition. Start Stripe only from
the persisted deposit amount and allocation, using a stable booking-scoped
key. A retry must reuse the stored quote and attempt or request fresh price
acceptance before a new reservation. The current migration still needs this
binding before it is safe for mixed payments.

## Phase 3C.3 payment foundation and release status

**Public mixed-package checkout remains disabled. Phase 3C.3 has open P0
requirements.** The service-only payment coordinator and internal Stripe adapter
are implemented locally. The checkout endpoint still refuses mixed submissions
and the booking client still uses its existing fallback.

### Accepted quote and payment attempt

Apply `20261203000250_mixed_checkout_payment_state.sql` after
`20261203000100_mixed_package_reservation.sql` in a disposable environment
first. The service role can read attempt state and execute the three narrowly
scoped functions. Anonymous and authenticated roles cannot read or mutate it.
The migration adds no new source of collected-revenue or fee accounting.

`accept_mixed_checkout_quote` takes a server-generated quote. It locks the same
tenant and request key as the reservation function. The pending booking,
physical reservations, bundle snapshot, reservation receipt, booking totals
and tax snapshot, and immutable payment state commit together. The SQL checks
integer-cent totals, tax, deposit, balance, and deposit allocation. A first
acceptance stores a SHA-256 fingerprint and the full quote. Identical financial
replays resolve to that attempt even if the provider regenerated calculation
metadata. A changed quote cannot replace one already accepted. Unbound receipts
from the prior reservation-only function require reconciliation. The future
caller must bind a stable server-issued request identity to retries across tabs
and refreshes and verify fresh quote acceptance before allowing a changed cart.

Stripe session creation uses the persisted deposit and the existing payment
allocation and platform fee contracts. Full payment is a 100% deposit.
Invoice-later state creates no Stripe object. The attempt advances from
`ready` to `submitted` by storing the Stripe parameters before the first
Stripe call. Retries reuse those parameters and the booking-scoped Stripe
key. A known session is retrieved on its original connected account. An
unknown session may be retried with the same key only during the original
checkout deadline and conservative idempotency window. Once either deadline
passes, the adapter returns review instead of creating or replacing a session.

The signed webhook retrieves mixed sessions from Stripe under the known
connected account, checks the persisted tenant, booking, fingerprint,
session, amount and currency, and records the result idempotently. Verified
payment enters `paid_review`. Verified Stripe expiry enters
`terminal_review`. Review states do not confirm a booking or release equipment.
Mixed session metadata and its durable pointer are kept separate from the
legacy fulfillment lookup. Existing individual checkout and payment processing
remain on their existing paths.

### Release blockers and recovery

- **P0 paid fulfillment and invoice later.** Add idempotent fulfillment that
  reconciles the durable payment allocation, validates the reservation and
  applies the existing booking confirmation contract. Invoice later also
  needs authoritative booking confirmation. A mixed Stripe session still
  requires end-to-end fee capture, reconciliation and refund verification.
- **P0 abandoned, expired and disputed attempts.** No automatic mixed hold
  release or refund is enabled. Reconcile the session, PaymentIntent and charge
  on the stored account before releasing stock. If payment succeeded and the
  reservation cannot be honored, use the existing authorized refund path,
  reconcile the associated fee and allocation, and verify the recorded refund
  before closing the incident. An unresolved attempt requires review and a
  verified terminal result before a replacement payment may be created.
- **P0 acceptance and submission identity.** The internal adapter has no
  public caller. The final caller must enforce tenant checkout entitlement
  and account ownership and consistently reuse the accepted attempt across
  tabs and refreshes. Independently generated request IDs are separate
  obligations, even when their carts look identical.
- **P0 promotions and accessories.** The financial calculator supports eligible
  selections. Payment acceptance rejects them until promotion redemption and
  accessory charge lines can be persisted atomically with the reservation.
- The existing mixed shared-listing restrictions and version-2 customer document
  and amendment limitations remain. These findings can inform Phase 3C.4, but
  Phase 3C.3 evidence is insufficient to enable mixed checkout.

### Local validation

The focused Node suite covers existing checkout regressions, deposit,
allocation, webhook and fee/refund behavior, and mocked mixed payment retries.
The mixed mocks exercise simultaneous submissions, a lost Stripe response,
a failed post-provider database write, session recovery, blocked older retries,
invoice later, Stripe amount and identity validation, and deposit tax cents.
The fixture uses PostgreSQL with independent connections for concurrent
acceptance. It verifies identical replay, changed quote rejection, immutable
allocation, forced rollback, authorization, and idempotent payment evidence.
Reproduce with the existing local PostgreSQL 16 harness.

```sh
TEST_RENTAL_RECOVERY=1 TEST_RENTAL_PACKAGE_TRANSACTIONS=1 \
TEST_MIXED_PACKAGE_RESERVATION=1 TEST_MIXED_CHECKOUT_PAYMENT=1 \
bash scripts/test-assisted-rental-booking-v2.sh
```

The harness is a disposable fixture, not full-schema Supabase validation.
No Stripe payments, storage operations or authenticated browser sessions
were executed. No migrations were run against production.

Root and shared TypeScript checks, the production build, and
`git diff --check` passed. The focused Node run passed 172 tests with no
skips. The PostgreSQL run passed the 38-assertion reservation harness and
the transactional package administration, mixed-package reservation,
mixed payment state and profitability fixtures. Separately reproduced
baseline failures were the cron markup assertion, nine mocked checkout-tax
cases with a missing Thanksgiving dependency, and the stale product-audit
price-label assertion. Behavioral cron authorization tests passed.

## Phase 3C.4 shared-listing allocation

The legacy allocator rejected two listing IDs that mapped to the same
physical resource before its existing aggregation and capacity checks ran.
Mixed reservations now use the same allocator with a verified tenant scope,
which permits shared aliases. The original routine and call signature retain
the legacy guard for individual and assisted callers.

Apply `20261203000300_mixed_shared_listing_allocation.sql` after the mixed
reservation and payment-state migrations. It preserves the installed
date-pricing and booking snapshot logic when moving the allocator behind
the existing entry point. The migration aborts if the expected allocator
anchors are absent. The private allocator has no direct execution grant for
anonymous, authenticated or service roles. The existing service-only
reservation and legacy database entry points remain available.

The allocator captures listing-to-resource mappings once per transaction.
It sums listing quantities multiplied by the mapping quantity for each
physical resource ID, takes the existing advisory locks in resource ID
order, and checks the total against overlapping reservations and stock.
It keeps separate booking rows for listing IDs, with each reservation row
retaining its listing ID and consumption multiplier. The existing
amendment-hold trigger still blocks writes against a live hold. Package
parents do not consume resources a second time. The accepted quote and
component snapshots remain independent of inventory aggregation.

Public and administrative package previews, mixed-cart previews and
checkout quotes use the same resource identity and multiplier semantics.
They check availability across the tenant-local rental days with the
reservation buffer and treat active amendment holds as exclusive, matching
the write guard. A preview remains read-only and can become stale before
the reservation. Non-package mobile availability retains its current
timed preview and legacy shared-listing conflict behavior.

### Phase 3C.4 validation

Run the existing disposable PostgreSQL 16 harness with the shared-listing
fixture enabled.

```sh
TEST_RENTAL_RECOVERY=1 TEST_RENTAL_PACKAGE_TRANSACTIONS=1 \
TEST_MIXED_PACKAGE_RESERVATION=1 TEST_MIXED_CHECKOUT_PAYMENT=1 \
TEST_MIXED_SHARED_LISTINGS=1 bash scripts/test-assisted-rental-booking-v2.sh
```

The fixture exercises additional direct equipment, multiple packages and
package quantities, distinct listings with a shared resource, consumption
multipliers, exact capacity and a one-unit overage, overlapping reservations,
scheduling buffers, maintenance blocks, live and expired amendment holds,
cancellation, rollback, tenant isolation and concurrent allocation from
independent connections. It verifies retry receipts, historical payment
state, allocation and booking snapshots. The relevant production date-pricing
patch runs before the new migration in the fixture.

Public mixed checkout remains gated. Phase 3C.5 can build on shared-listing
allocation. The Phase 3C.3 payment and fulfillment blockers remain, and
full-schema Supabase and authenticated browser validation are still deferred.

The focused regression run passed **174 tests**, including the 172 prior
checks and two executable tests that mock the availability data source.
Root, shared and mobile TypeScript checks, the production build, and
`git diff --check` passed. Separate baseline runs reproduced the cron
markup assertion, nine checkout-tax cases with the missing Thanksgiving
mock dependency, and the product-audit price-label assertion. Behavioral
cron authorization coverage passed.

## Phase 3C.5 booking documents and management

The version-2 presentation resolver reads the saved customer rental lines,
package quantities, component names and unit prices. Customer documents
present components as included equipment. Staff views distinguish those
charges from physical reservation rows grouped by resource ID. Authorized
staff can open a mixed booking from Revenue Reconciliation before a job
exists and can view linked bookings on the job page. Provider secrets and
accepted checkout parameters stay server-side.

The customer portal, checkout return and public receipt use the snapshot.
The checkout return verifies the Stripe session against the accepted attempt
and keeps `paid_review` in review. Confirmation email, SMS and job details
use snapshot names and contents. Mixed confirmation and receipt delivery
require an eligible confirmed booking. No mixed confirmation is sent from
the payment review path.

For a confirmed booking with settled invoice eligibility and a completed
job, the existing invoice workflow can create a draft through
`create_mixed_booking_invoice`. The transaction uses the existing numbering
and completed-job invoice constructor and writes the saved rental lines,
package descriptions, tax, delivery, payments, and balance without repricing.
An inconsistent snapshot rolls back the complete invoice. The existing
invoice pages, browser print-to-PDF controls, invoice emails, receipt
renderer and secure invoice links consume its stored rows. Sending a mixed
draft preserves accepted tax rather than recalculating it from current
settings. Automatic mixed billing is gated. The currently implemented
eligible attempt state is `invoice_later` on an already confirmed booking.
Phase 3C.6 must add a verified settled Stripe state and authoritative
confirmation before paid mixed attempts can enter this flow.

Staff job notes remain available. Existing edit, payment request and
reconciliation paths block mixed-booking date/time, delivery, item, quantity,
financial changes and cancellation. The booking guards prevent these
changes from modifying the financial snapshot or releasing inventory while
payment may remain unresolved. Safe mixed cancellation, address changes,
customer reassignment, and other financial amendments still need their
existing workflows extended with mixed-specific validation. Confirmed
booking fixtures were seeded directly in disposable PostgreSQL to exercise
rendering inputs and invoicing; the application does not finalize mixed
bookings in this phase.

### Migration and local validation

Run the pending mixed reservation, payment state, shared allocation and
booking document migrations in order. The untracked payment migration was
renumbered to `20261203000250_mixed_checkout_payment_state.sql` without
changing its contents because its old version collided with the tracked
safe-rescheduling migration. The document migration is
`20261203000400_mixed_booking_documents.sql`. It uses existing invoice and
booking tables and adds no financial ledger. Validate full migration
history and ordering before release.

```sh
TEST_RENTAL_RECOVERY=1 TEST_RENTAL_PACKAGE_TRANSACTIONS=1 \
TEST_MIXED_PACKAGE_RESERVATION=1 TEST_MIXED_CHECKOUT_PAYMENT=1 \
TEST_MIXED_SHARED_LISTINGS=1 TEST_MIXED_BOOKING_DOCUMENTS=1 \
bash scripts/test-assisted-rental-booking-v2.sh
```

The disposable PostgreSQL fixture passed invoice replay, exact tax and
balance reconciliation, mixed package descriptions, denied cross-tenant
invoice access, forced invoice rollback, blocked amendments and
cancellation, historical pricing, and allowed note updates. The reservation
and profitability fixtures passed in the same run. Full-schema Supabase,
authenticated browser and PDF rendering verification remain deferred.

The 174 focused tests passed. The additional invoice, amendment, payment
and receipt suite passed 76 of 78 tests, including four new presentation
tests. The two failures reproduced from an untouched HEAD archive. One
expects the token hash algorithm inline in the portal module and the other
expects earlier completion-billing message text. The separately known cron
markup, nine checkout-tax mock, and product-audit price-label failures also
reproduced. No real payment or communication was sent.

Phase 3C.6 can build on the document and management interfaces. Paid
fulfillment, invoice-later finalization, safe release/refunds for unresolved
attempts, and end-to-end reconciliation remain release blockers. Public
mixed checkout remains gated.

Root, shared and mobile TypeScript checks, the production build and
`git diff --check` passed.

Phase 3C.5 changed the following paths.

- Shared presentation and customer views. `lib/rentalBookingPresentation.ts`,
  `components/MixedBookingLines.tsx`, `components/StripeCheckoutSuccess.tsx`,
  `app/manage-booking/[token]/page.tsx`, and `app/receipt/[token]/page.tsx`.
- Staff views and invoice workflow. `app/app/[businessSlug]/invoices/actions.ts`,
  `app/app/[businessSlug]/invoices/new/page.tsx`,
  `app/app/[businessSlug]/jobs/actions.ts`,
  `app/app/[businessSlug]/jobs/[jobId]/page.tsx`, the reconciliation list,
  details and actions under `app/app/[businessSlug]/financials/reconciliation`,
  `lib/financial/recurringBilling.ts`, and `lib/rentalBookingJob.ts`.
- Confirmation and receipt rendering. `lib/communications/rentalBookingEmailService.ts`,
  `rentalBookingConfirmationSms.ts`, `rentalPaymentRequest.ts`,
  `bookingPaymentReceiptEmailService.ts`, `invoiceEmailService.ts`, and
  `paymentReceipt.ts` in the same directory.
- Amendment boundaries. The items, delivery-address, pay and setup-intent
  handlers under `app/api/manage-booking/[token]`, plus
  `lib/bookingManage/addRentalItems.ts` and `lib/bookingManage/amendmentPreview.ts`.
- Migrations, fixtures and tests. The migration files and harness listed above,
  `tests/fixtures/mixedBookingDocuments.sh`, `tests/mixedBookingPresentation.test.ts`,
  `tests/mixedPackageReservationContract.test.ts`, and
  `tests/assistedRentalPaymentTotal.test.ts`.

## Phase 3C.6 payment finalization and recovery

Public mixed checkout remains gated. The signed Stripe webhook now
retrieves Checkout, PaymentIntent, Charge and applicable Application Fee
evidence on the attempt’s connected account. It validates the accepted
quote fingerprint, booking and session, exact captured cents, currency,
charge identity and fee. The service-only finalization RPC serializes on
the tenant’s booking and attempt. It locks the physical resource IDs in the
canonical allocator’s order and verifies the frozen reservation rows,
buffered capacity, maintenance and active amendment holds. Booking items,
the booking, payment, payment allocation, fee capture and fulfillment
receipt advance in one transaction. Existing payment and fee ledgers remain
authoritative. Initial payment net proceeds are left for existing settlement
reconciliation because the accepted deposit and application fee do not
establish Stripe processing costs or payout amounts.

The migration captures exact reservation rows and multipliers for new
attempts. Previously accepted attempts lack this proof and require
reconciliation. A verified payment with missing, expired or unusable
equipment records the payment and enters `refund_required`. The booking
does not become confirmed and inventory is never reacquired implicitly.
A late charge with a previously released application fee also requires
platform fee reconciliation. The authorized reconciliation detail supports
verification of an original Stripe session and verification of a completed
connected-account refund. It can record verified refunds and use the
existing proportional application-fee refund workflow. It cannot create a
customer refund from an ambiguous checkout. An administrator checks prior
refunds and issues a necessary customer refund in the existing Stripe
dashboard. The app verifies the full refund and fee ledger before marking
the booking refunded. Recorded refund IDs and fee ledger events are stable
across webhook, worker and administrative retries.

Invoice later is allowed only for a tenant with a 0% rental deposit policy.
A valid invoice-later booking confirms atomically without a Stripe request or
payment row and retains its full outstanding balance. Finalized bookings
are eligible for the existing snapshot invoice workflow. Remaining balances
use the existing invoice path. Automated future card charging still needs
the release integration to handle the existing rental authorization policy.

The interim state progression is `ready → submitted → session_attached`
for online payments, followed by `finalized`, `released` or
`refund_required` after verification. `paid_review` stores an observed
paid session while deeper provider or financial verification is pending.
`terminal_review` holds a session whose terminal payment outcome still
needs proof. The existing 15-minute platform-fee reconciliation worker also
processes the mixed checkout queue. It can release a never-submitted intent
after one hour or a verified expired session with no PaymentIntent or a
canceled PaymentIntent. An admin can cancel an unsubmitted booking. Both
release paths preserve booking snapshots and write an audit entry. Payment
creation with an unknown outcome keeps its inventory and stable Stripe key.
After the original retry deadline, automatic processing can verify a known
session and an admin can supply the original session identifier for
verification. No recovery worker creates a replacement charge.

The booking and fulfillment claim are committed before notifications.
Existing job creation, conversion event keys, confirmation email, SMS and
receipt delivery provide their existing idempotency. Failed fulfillment
remains visible and eligible for retry. An ambiguous SMS send is held for
manual delivery review instead of being sent a second time. No mixed
confirmation is sent while payment remains under review.

The internal server-issued checkout token binds a trusted checkout session
and expiry, the tenant, the accepted quote and window, and the connected
account. Financially equivalent retries use the same database request UUID
even when tax provider metadata refreshes. A changed quote demands a new
token. Phase 3C.7 must connect the server contract to a trusted browser
checkout session and explicit quote acceptance. The public checkout path
does not call it yet. Discounts and noninventory accessory charges remain
rejected at mixed reservation acceptance because their atomic persistence
and redemption are outside this patch.

### Migration order and test coverage

Apply `20261203000500_mixed_checkout_finalization.sql` after
`20261203000400_mixed_booking_documents.sql` and the preceding mixed
reservation, payment and shared-allocation migrations. The migration also
depends on the existing payments, audit and platform fee ledgers. Its new
functions are service-role-only. Pooled stock uses the existing lock keys.
The migration does not backfill previously accepted reservation snapshots.

```sh
TEST_RENTAL_RECOVERY=1 TEST_RENTAL_PACKAGE_TRANSACTIONS=1 \
TEST_MIXED_PACKAGE_RESERVATION=1 TEST_MIXED_CHECKOUT_PAYMENT=1 \
TEST_MIXED_SHARED_LISTINGS=1 TEST_MIXED_BOOKING_DOCUMENTS=1 \
TEST_MIXED_CHECKOUT_FINALIZATION=1 bash scripts/test-assisted-rental-booking-v2.sh
```

Actual disposable PostgreSQL validation passed the 38-assertion reservation
harness, transactional package administration, mixed reservation, payment,
shared listing, document, finalization and profitability fixtures. The new
fixture exercised fee capture and cap math through the existing ledger RPCs,
concurrent finalization and cancellation from independent connections,
invoice-later invoicing, missing stock, late paid release, refund replay,
and a separate customer/application-fee refund reconciliation. Mocked
providers tested session evidence, mismatches, uncertain expiry, replay
after a write failure, full refund verification, server identity, and
notification retries. Earlier Stripe retry tests covered unknown
creation outcomes and stable idempotency. No real payment or communication
was sent. Full-schema Supabase, connected Stripe and authenticated browser
verification remain deferred.

### Phase 3C.7 boundaries

Phase 3C.7 can integrate the gated server contract. Before public release,
verify the production-shaped schema, connected-account fee evidence and
settlement, trusted browser checkout identity, invoice-later delivery,
and the partial-payment authorization policy. Legacy snapshots and fee
discrepancies keep their gates. Manual refund resolution is provided for
verified late or unfulfillable payments. Paid cancellations and broader
financial amendments still require reviewed existing workflows. Existing
pending migrations and the unrelated mobile configuration edit were
preserved.

The focused regression run passed 175 tests. The additional invoice,
amendment, payment and receipt run passed 82 of 84 tests, including six
new mixed finalization, identity and fulfillment tests. The two known
assertions about token hash source placement and older completion messages
still fail. The separate baseline run reproduced the cron markup
assertion, nine checkout-tax failures for the missing Thanksgiving mock
dependency, and the product-audit price-label assertion.

Phase changes are in the finalization migration, the
`lib/mixedCheckout{Evidence,Finalization,Fulfillment,Identity,Worker}.ts`
modules, the existing mixed Stripe and recovery adapters, the booking job
and presentation helpers, and the existing platform fee refund helper.
Entry points are the Stripe webhook, platform-fee reconciliation cron,
administrator refund route, and the existing financial reconciliation
list, detail page and actions. Coverage is in
`tests/mixedCheckoutFinalization.test.ts`,
`tests/fixtures/mixedCheckoutFinalization.sh`, the existing PostgreSQL
harness, and the mixed booking presentation test.
## Phase 3D Smart Upsells

Package recommendations reuse the existing public package loader and booking
client. Only packages marked `checkout_upsell_eligible` are considered, and
recommendations remain behind the mixed checkout rollout flag. Adding a
recommendation creates a normal package cart line and triggers existing cart
availability revalidation; no inventory is reserved until checkout. Existing
product and accessory upsells remain unchanged.

Phase 3D.2 adds package and trigger-category controls to the existing Smart
Upsells settings form. Package targets are tenant-scoped, ordered and active;
only published packages with `checkout_upsell_eligible` are selectable. Trigger
category selections are stored independently from public catalog visibility.
Phase 3D.3 connects configured categories to customer recommendations through
a tenant-scoped read-only endpoint. Empty category configuration produces no
package recommendations; a cart must contain an item whose category matches an
active trigger. Gate and tenant checks remain server-enforced.
Phase 3D.4 adds a batched pre-display availability request for package
recommendations. It evaluates each candidate against the complete current cart
using the existing shared-resource availability service, selected rental
window, reservations, holds and package demand. Date/cart changes abort the
previous request; failures suppress recommendations without blocking checkout.
Phase 4A introduces the reusable `rental_delivery_rules` model and
`lib/rentalDeliveryRules.ts` classification/evaluation helpers. Legacy delivery
behavior remains unchanged when no active rule exists; configured rules can
enforce furniture-only minimums, pickup eligibility/minimums and fee overrides.
Phase 4A.2 applies the active tenant delivery-rule fee override before the
existing checkout tax calculation. The resulting delivery amount therefore
flows through totals, deposits, balances, payment allocation and booking
snapshots consistently with the displayed authoritative quote. Legacy delivery
behavior remains unchanged when no active rule is configured.
Phase 4B adds tenant-scoped optional setup/teardown configuration and a shared
integer-cent physical-quantity evaluator in `lib/rentalSetupService.ts`.
Phase 4B.3 adds tenant-scoped product-level setup pricing overrides. Overrides
take precedence over category pricing and support inherit (no override), free
(explicit null/blank), and custom integer-cent prices. Customer setup purchase
remains gated until the complete accepted-charge persistence and document
contract is finished.
Phase 4B.3b adds immutable setup-service snapshot support to the shared
evaluator. Customer purchase remains server-gated until the existing checkout
quote, tax, payment allocation and booking snapshot contracts are extended to
carry the optional service line end-to-end.
Phase 4B.3d persists the setup snapshot inside the authoritative individual
booking tax snapshot and mixed accepted quote snapshot. Mixed finalization already
compares the accepted quote snapshot with the persisted booking snapshot, so the
setup selection and charge remain immutable across retries and configuration
changes.

Phase 4B continuation validation: the customer setup quote now returns server-
derived fee, total, deposit and remaining-balance values; stale responses are
discarded and individual checkout rejects setup selections while the setup
checkout gate is disabled. Receipt queries expose the immutable setup snapshot
for mixed booking receipts. Focused setup, mixed-finance, payment-recovery and
booking-presentation tests pass locally. Full-schema database, browser, storage
and connected Stripe validation remain deferred to Phase 6. Invoice/receipt
coverage for every legacy individual document path and richer administrative
job-detail presentation remain follow-up work.

## Phase 4B.8 setup financial integrity

Phase 4B is functionally complete in local validation. The release defaults for
`SETUP_SERVICE_CHECKOUT_ENABLED` and `MIXED_PACKAGE_CHECKOUT_ENABLED` remain off.
Production readiness is pending Phase 6.

### Accepted setup contract

- Individual and mixed checkout save the same version 1 snapshot in
  `bookings.tax_snapshot.setupService` for eligible purchases, complimentary
  purchases, and eligible offers explicitly declined. The snapshot carries the
  stable `rental_setup_service` identifier, offer and selection state, accepted
  name and description, physical quantities, and accepted pricing. Declines
  create no tax or invoice charge line. A configured zero rate is eligible,
  while a null product override excludes the product.
- Unversioned snapshots written by the original checkout are accepted only
  under the historical purchase-only contract. The original writers saved the
  full named snapshot with quantities, category prices, minimum charge, and fee
  only on selection. Missing or invalid historical data produces no inferred
  setup charge. Historical bookings without a snapshot cannot be backfilled from
  current tenant rates.
- Reservations, mixed payment attempts, Stripe deposits, and remaining balances
  use the accepted quote. Mixed submissions replay the same signed quote and
  expiry. Persisted setup, tax lines, and the payment allocation reconcile before
  a mixed attempt is created. Individual deposit finalization checks the paid
  session against the accepted booking and preserves subsequent payments on
  replay. Existing invoice checkout collects the persisted balance.
- Generated individual and mixed invoices include one identified setup line
  using accepted pricing and tax data. Individual completed-job invoices split
  the setup portion out of the prior combined visit line. Public and staff
  print views use persisted invoice lines and can split a reconcilable historical
  visit line. Booking confirmations, confirmation and receipt emails, receipts,
  booking management, and administrative booking and job details share the
  accepted-state reader. Staff with job access can see setup equipment and
  instructions. Fee visibility continues to follow the existing office-role
  check.

### Local validation

| Illustrative scenario | Setup charge | Total | Initial payment | Remaining balance |
| --- | ---: | ---: | ---: | ---: |
| Eligible and purchased | $24.00 | $139.00 | $69.50 | $69.50 |
| Eligible and declined | $0.00 | $115.00 | $57.50 | $57.50 |
| Complimentary and purchased | $0.00 | $115.00 | $57.50 | $57.50 |

The tests use a $90 rental subtotal and $25 delivery fee, with setup for four
tables and 24 chairs. Focused tests also cover taxable setup, product
ineligibility, the minimum applied once, delivery minimum exclusion, quote
review, disabled gates, and settings changes after acceptance.

The focused Node run passed 75 tests with zero failures. This includes the
required setup display, document, mixed finance, mixed payment recovery, and
mixed booking presentation suites. It also includes the individual checkout and
webhook recovery, mixed finalization, direct checkout, balance fulfillment and
scheduling, invoice payment, and allocation regressions. The existing native
PostgreSQL harness passed its base assertions and the enabled mixed reservation,
shared listing, payment, booking document, setup invoice, and finalization
fixtures. The setup fixture checks durable quote replay, duplicate deposit
finalization, complimentary and declined invoice-later bookings, and individual
and mixed invoice reconciliation. TypeScript and whitespace checks passed.

Phase 6 still owns the full production build, full-schema Supabase validation,
browser validation, storage validation, and connected Stripe test-mode
validation. The PostgreSQL run used the existing disposable fixture schema.

## Phase 4C rental loading, delivery, and pickup

Phase 4C is functionally complete in local validation. Office job details show
the equipment manifest and checklist progress. Assigned technicians can save
loading and pickup progress on their existing job-detail screen. Dispatch and
technician routes continue to link to those screens. A rental job carries both
checklists and displays its saved pickup time when available.

- Accepted version 2 package components and direct selections reconcile to
  booking items. Allocation rows supply the authoritative physical resource
  IDs and quantities, including shared resources. Counts are consolidated by
  physical ID. Package parents are never added to the equipment list.
  Legacy individual and expanded bundle booking items provide the fallback
  where allocations were never recorded. Incomplete mixed snapshots or
  partial allocation sets produce an unavailable manifest.
- Existing themed banner reservations and generator add-on records contribute
  accessory quantities. New allocations snapshot the resource name. Older
  bookings use an accepted name when present, or identify the current catalog
  name as a reference when a historical label is missing. Catalog images are
  optional. Neither images nor current labels determine counts.
- Loading records partial or complete quantities. Pickup records collected
  quantities, damage among collected equipment, and notes. Missing quantities
  are derived from the manifest count and the saved collected count. Progress
  writes are separate from booking quantities, inventory, billing, and job
  status. The job and booking must still be linked in the same tenant at write
  time. Stale observations are suppressed if the required count changes.
- The technician view uses the immutable accepted setup snapshot, including
  complimentary purchases and accepted equipment quantities. It shows the
  stacked-equipment instructions only for an explicit eligible decline.
  Historical bookings without setup evidence get no purchase or decline label.
  The technician manifest excludes financial data.
- The existing mobile job detail GET accepts `?include=rentalManifest` for
  read-only access to the same projection. The default response shape remains
  compatible with existing strict mobile clients.

Migration `20261204000200_rental_equipment_manifest.sql` adds the resource-name
snapshot trigger and server-only progress table. It must be applied before
the manifest can be used in a deployed environment.

Local validation passed 60 focused Node tests, including nine manifest tests
and the existing technician, route, mobile authorization, booking
presentation, and setup document regressions. The existing disposable
PostgreSQL harness passed with `TEST_RENTAL_MANIFEST=1` and its mixed checkout
fixtures enabled. That run checked rename stability, separate loading and
pickup persistence, tenant and job isolation, and unchanged booking totals,
allocation quantities, and job status. TypeScript and whitespace checks
passed.

Both checkout release gates remain disabled by default. Phase 6 still owns
the full production build, full-schema Supabase validation, browser validation,
storage validation, and connected Stripe test-mode validation.

## Phase 5A rental performance

The **Performance** tab in Rental Inventory reports individual products,
packages, categories, component attribution, setup, complementary rental
attachment, recorded Smart Upsell offers, and physical equipment recovery.
It uses the existing owner, admin, manager, and platform-admin financial
access rules. The existing inventory and package recovery cards now use the
same attribution for their lifetime figures. Acquisition-cost settings and
reviewed profitability calculations keep their existing definitions.

### Reporting definitions

- **Booking cohort.** Dates are inclusive calendar dates in the workspace
  time zone, applied to booking creation time. Paid, confirmed, completed, and
  refunded bookings qualify. Test bookings, pending holds, and bookings linked
  to deleted or canceled jobs are excluded. Collections and refunds are the
  amounts recorded to date for those bookings. This report does not group
  collections by their payment date or by the rental event date.
- **Rental revenue.** Booked rental value is after rental discounts and before
  refunds. Net booked rental value deducts the rental share of recorded refunds.
  Collections apply the same proportional booking-value methodology used by
  recovery reporting to rental payments net of refunds, capped by the booking
  receivable. Delivery, setup, operators, and other charges are excluded from
  attributed equipment receipts. Refundable security deposits are outside the
  booking rental receivable. The report does not change tax, processing-fee,
  or platform-fee calculations.
- **Packages.** Accepted direct and package prices and accepted component
  tax lines are used for mixed bookings. When the older accepted package has
  no line adjustments, saved component weights can be apportioned with the
  existing bundle allocator. Legacy individual and bundle bookings use saved
  item/allocation values and the booking-level rental pool when line tax or
  discount data is unavailable. Package and component tables are alternative
  views of the same allocation. Incomplete rental allocations are flagged and
  excluded from those totals.
- **Setup and attachment.** Setup revenue is the accepted booked charge.
  Paid and complimentary purchases count as purchases. The conversion
  denominator uses eligible bookings with a reliable purchase or decline
  state. Attachment counts each qualifying booking once, including accepted
  package components. Booking-time category snapshots are preferred.
  Historical fallback to the current category is disclosed on the report.
- **Smart Upsell.** The existing offer lifecycle supplies first views and
  first checkout starts. An applied amendment linked to an accepted offer
  supplies the accepted rental price, excluding delivery and tax. Amendment
  dates govern attributed revenue and completed-job counts. Stable offer IDs
  and booking IDs deduplicate retries. Inline and package recommendation
  impressions, selections, removals, and conversions are unavailable because
  the current event stream has no durable attribution to accepted bookings.
  The report presents attachment rates separately.
- **Investment recovery.** The resource allocation weights distribute rental
  collections to individual physical assets. Setup and package-parent charges
  do not enter recovery as additional revenue. The existing recovery widget
  compares cash attributed to each asset with acquisition cost and displays
  recovered and remaining investment, recovery percentage, and completed
  rental usage. Recovery is a recovery measure rather than a profit measure.

Migration `20261204000300_rental_performance_reporting.sql` follows the Phase
4C manifest migration. It captures categories on new booking items and
authorized swaps, adds scoped read-only reporting functions, and restricts
legacy inventory revenue RPC access to financial roles. It performs no
historical category backfill.

### Local validation

The focused reporting suite passed nine tests. The existing native disposable
PostgreSQL harness passed with the reporting fixture enabled, including the
legacy RPC authorization check, booking date and status filters, tenant
isolation, accepted category stability, and offer replay deduplication.
TypeScript and whitespace checks passed.

The broader regression run reported 128 passed, two failed, and one skipped.
The two existing source assertions expect the former Sales Performance chart
label and a retired amendment reference in the financial cron route. Neither
target was changed in this phase. The optional PGlite profitability test was
skipped because its fixture dependency path was unset.

Both checkout release gates remain disabled by default. The full production
build, full-schema Supabase validation, browser validation, storage validation,
and connected Stripe test-mode validation remain deferred to Phase 6.
## Phase 5B — Rental category and local SEO landing pages

Phase 5B local landing-page validation added tenant-scoped configuration helpers in `lib/rentalLandingPages.ts` and migration `20261204000400_rental_landing_page_configuration.sql`. Existing category landing pages, location pages, custom-domain routing, metadata, canonical URLs, and sitemap routes remain the public delivery path. The new persisted fields support selected complementary categories, optional service-area association, hero image, delivery information, and FAQs; unpublished/empty pages remain non-indexable. Catalog pricing remains read from the published inventory/package tables at request time, and booking links continue to use the existing booking route. No Copper State Bounce page was published.

Illustrative unpublished configuration: `table-and-chair-rentals` (primary furniture category plus selected complementary category), with location variants `table-and-chair-rentals-gilbert-az`, `table-and-chair-rentals-queen-creek-az`, `table-and-chair-rentals-mesa-az`, and `table-and-chair-rentals-chandler-az`; content must be tenant-authored before publication.
## Phase 6A — Final local release-readiness audit

Audit date: 2026-12-04 (America/Phoenix). Repository: `/Users/mbair/Documents/servonas-phase1-complete`; branch: `codex/rental-reschedule-reminder-safeguard`. The workspace contained 159 pre-existing tracked/untracked changes; they were preserved, including `apps/mobile/app.json`. No reset, stash, deployment, commit, push, merge, production migration, live-data write, real payment, or communication was performed.

The only release-blocking source correction made during this audit was moving the `"use server"` directive to the first statement in `app/app/[businessSlug]/invoices/actions.ts`; this was required by the production build. The build then completed successfully. Existing warnings remain non-fatal. `git diff --check` passed.

### Ordered migration manifest

Relevant migrations are ordered as follows: `20261016000100_rental_bundles.sql`, `20261016000200_marketing_pages.sql`, `20261017000100_smart_upsells_foundation.sql`, `20261017000200_smart_upsell_financial_amendments.sql`, `20261017000300_smart_upsell_sms_delivery.sql`, `20261017000400_smart_upsell_settings_management.sql`, `20261106000100_fix_smart_upsell_immutable_price_override.sql`, `20261109000100_rental_inventory_power_requirements.sql`, `20261114000200_public_seo_service_areas.sql`, `20261117000100_sales_performance_smart_upsells.sql`, `20261117000200_fix_sales_performance_smart_upsells.sql`, `20261117000300_revenue_attribution_ledger.sql`, `20261202000100_assisted_rental_booking_v2.sql`, `20261202000200_assisted_rental_booking_v2_tenant_guard.sql`, `20261202000300_manual_booking_allowance_retry.sql`, `20261202000400_assisted_rental_v2_stock_addon_guard.sql`, `20261202000500_rental_gallery_platform_admin_auth.sql`, `20261202000600_rental_bundle_inventory_admin.sql`, `20261202000700_rental_inventory_recovery_report.sql`, `20261202000800_transactional_rental_package_admin.sql`, `20261203000100_mixed_package_reservation.sql`, `20261203000250_mixed_checkout_payment_state.sql`, `20261203000300_mixed_shared_listing_allocation.sql`, `20261203000400_mixed_booking_documents.sql`, `20261203000500_mixed_checkout_finalization.sql`, `20261203000600_authoritative_assisted_rental_tax.sql`, `20261203000700_smart_upsell_package_targets.sql`, `20261203000800_rental_delivery_rules.sql`, `20261203000900_rental_delivery_rule_zone_overrides.sql`, `20261204000100_rental_setup_checkout_integrity.sql`, `20261204000200_rental_equipment_manifest.sql`, `20261204000300_rental_performance_reporting.sql`, `20261204000400_rental_landing_page_configuration.sql`.

The disposable PostgreSQL harness applied the relevant chain successfully. No production compatibility or backfill guarantee can be made until Phase 6B connected-schema validation. Main risks are dependency ordering across the mixed checkout/payment/document functions, existing production data shape, and lock duration for function/table alterations.

### Gates and validation

`MIXED_PACKAGE_CHECKOUT_ENABLED` is checked server-side before mixed quote/submit processing, with `MIXED_PACKAGE_CHECKOUT_BUSINESS_IDS` allow-list enforcement in `mixedPackageCheckoutEnabled`. `SETUP_SERVICE_CHECKOUT_ENABLED` is checked in individual checkout, mixed checkout, and setup quote/service routes. Defaults remain disabled when unset, and direct API requests receive rejection responses. Individual checkout remains available.

Executed `npm run build`: passed; 132 static pages generated. Executed `node_modules/.bin/tsc --noEmit --incremental false`: passed. Executed `npm run lint`: exit 1 because of six existing lint errors (mobile `require()` and five test `Function`-type assertions) plus warnings; no new build error. Executed `git diff --check`: passed.

Executed focused rental regression tests through the existing resolution hook: 60 tests, 59 passed, 1 failed. The remaining failure is the stale `tests/smartUpsellFinancial.test.ts` source assertion expecting `booking_amendments` in the financial cron, while the current cron intentionally reports `scheduledBalancesProcessed` and does not initiate off-session billing. The full repository suite completed: 2,104 tests, 2,018 passed, 76 failed, 10 skipped. Most failures are stale source-shape assertions and unrelated pre-existing feature suites; they require separate triage before broad green status. The disposable PostgreSQL harness completed successfully for rental recovery, mixed package reservation/payment/shared listings/documents/finalization, manifests, and performance reporting.

### Phase 6B preparation

Phase 6B requires a disposable connected PostgreSQL/Supabase environment at the production schema baseline, the ordered migration chain above, two isolated test tenants, owner/admin/manager/employee/customer roles, published individual products and packages, shared inventory, delivery zones, setup rules, tax/deposit settings, accepted mixed quotes, payment-attempt fixtures, and public/custom-domain website settings. Required checks include migration application, RLS/RPC grants, cross-tenant reads/writes, concurrent reservations, expired holds, retries, duplicate webhooks, historical snapshots, and rollback/forward-recovery rehearsal. Credentials and connected Stripe test-mode access must be supplied by the user; no secrets belong in this report. Browser, storage, and connected Stripe validation remain deferred.

### Decision

**CONDITIONAL GO for Phase 6B.** The production build and rental disposable-database validation pass, but the full repository suite and lint remain non-green, and connected full-schema validation is still required. This is not a production deployment approval.
## Phase 6B — Controlled deployment preparation

The read-only production verification script is `docs/phase-6b-production-schema-verification.sql`. It checks applied migration versions, required tables/columns, routines, indexes, RLS flags, constraints, routine grants, and duplicate migration versions. It contains no mutation statements and has not been executed against production.

Setup activation now supports an optional server-side `SETUP_SERVICE_CHECKOUT_BUSINESS_IDS` allow-list through `lib/setupCheckoutGate.ts`. With `SETUP_SERVICE_CHECKOUT_ENABLED=false` (the required deployment default), activation is denied. If enabled, only listed business IDs may use setup quoting, public configuration, individual checkout, and mixed checkout. Mixed checkout retains its existing `MIXED_PACKAGE_CHECKOUT_BUSINESS_IDS` allow-list. Neither gate was enabled.

Controlled deployment order: verify Supabase backup/PITR, run the read-only SQL script, apply migrations in the manifest order from Phase 6A, deploy the application, verify migration versions and RPC grants, run existing individual checkout smoke tests, then manually validate admin, public, employee, reporting, and SEO workflows. Rollback must use application rollback plus database forward-recovery or restoration; reverting application code does not undo migrations. Stop and restore/forward-recover on migration failure, unexpected RLS/grant changes, individual checkout regression, duplicate financial totals, or cross-tenant access.

Manual validation requires existing individual inflatable checkout, taxes, delivery, deposits, booking management, admin access, furniture/package administration, shared inventory, setup configuration, reporting, draft SEO pages, and employee manifests. Copper State activation should use `SETUP_SERVICE_CHECKOUT_ENABLED=true` plus `SETUP_SERVICE_CHECKOUT_BUSINESS_IDS=<Copper State business UUID>` only after authorization; do not activate during this preparation.

Phase 6B decision: **CONDITIONAL GO pending user-authorized manual production checks**. Full connected-schema, browser, storage, and Stripe test-mode validation remain outstanding.
