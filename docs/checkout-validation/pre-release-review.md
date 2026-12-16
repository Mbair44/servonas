# Phase 2 pre-release review

## Scope and findings

The reviewed base is `d2a1157134d2924305b235f2f56a7b8015d4da52`. A fresh fetch confirmed this was the current origin/main at review time. The candidate is based directly on it, preserving its tax, setup, seasonal and electrical changes.

Two issues were corrected during review. Automatic direct delivery quotes now use the read-only helper. Direct submissions require a valid signed quote even when a caller omits the action, and the signature includes the bundle and extended-period inputs. The existing mixed flow regenerates the server quote and verifies its tenant, session, connected account, financial allocation and payment mode before finalization.

The quote branches return before booking RPCs and Stripe checkout session creation. Tax calculations may call Stripe Tax and tax-review notifications may be recorded. These calls do not create payment intents or inventory holds. Inventory availability is checked again during the existing atomic reservation operation.

The client debounces for 500 ms, keys requests by pricing inputs, aborts superseded requests, caches up to eight quotes and refreshes before expiry. Failed requests require an explicit retry. Consent is cleared when the key or returned quote changes. Submission uses an in-flight guard and the existing server reservation and payment idempotency mechanisms.

## Original 23 files reviewed

| Files | Review |
|---|---|
| app/api/checkout/route.ts | Read-only quote branch, server repricing, signed submission and tenant checks |
| components/PartyRentalBookingClient.tsx | Input capture, consent, CTA, submission lock and error handling |
| components/CheckoutPriceSummary.tsx | Exact amounts and timing |
| components/useAutomaticCheckoutQuote.ts | Debounce, cancellation, refresh and explicit retry |
| lib/automaticCheckoutQuote.ts | Request keys, bounded cache and stale-response protection |
| lib/checkoutQuoteToken.ts | HMAC verification and expiry |
| lib/mixedCheckoutIdentity.ts | Tenant, session, account and financial terms binding |
| lib/mixedCheckoutQuote.ts | Tenant payment mode in authoritative quote |
| docs/customer-checkout-phase1-discovery.md | Discovery reference |
| docs/customer-checkout-radio-comparison.html | Illustrative comparison only |
| tests/automaticCheckoutQuote.test.ts | Key, expiry, failure and signature tests |
| tests/bookingTaxCheckout.test.ts | Real route with isolated I/O, tax, delivery and reservation assertions |
| tests/checkoutPriceReview.test.ts | Updated presentation expectations |
| tests/copperStatePowerRequest.test.ts | Electrical and automatic pricing expectations |
| tests/directRentalCheckout.test.ts | Rewritten submission and stale-consent tests |
| tests/mixedRentalCart.test.ts | Updated dependency fixtures |
| tests/partyRentalCheckoutConversion.test.ts | Payment summary and CTA expectations |
| tests/promotionBookingHandoff.test.ts | Promotion handoff expectations |
| tests/rentalCheckoutAgreement.test.ts | Consent expectations |
| tests/rentalCompletionBilling.test.ts | Balance timing expectations |
| tests/setupCheckoutPricingDisplay.test.ts | Setup pricing presentation |
| tests/standalonePackageCheckoutGate.test.ts | Package eligibility expectations |
| tests/standalonePackageHttpAcceptance.test.ts | Signed package and mixed checkout route tests |

The prior commit replaced several manual-review tests and changed source assertions. Some scenario-specific assertions were removed during that rewrite. See the regression classification for count reconciliation. The review adds read-only delivery, unsigned legacy submission and mixed payment-mode checks.

## Local browser acceptance

Chrome was run against the real checkout component with mocked API responses. This validates UI behavior and request ordering, with no live booking or payment.

| Flow | 375 | 390 | 430 | 1280 |
|---|---|---|---|---|
| Individual rental | Pass | Pass | Pass | Pass |
| Standalone package | Pass | Pass | Pass | Pass |
| Mixed cart | Pass | Pass | Pass | Pass |
| Christmas package | Pass | Pass | Pass | Pass |

The matrix checks automatic initial pricing, a single payment CTA, address changes, renewed consent and duplicate-click protection. An additional 390px test checks unrelated notes, rapid address edits, failure recovery and expiry refresh. Navigation and native validation browser tests also passed. Real generator selection, promo application, delivery and tax provider responses remain to be tested in a seeded environment.

## Build and test results

The local production build and TypeScript check passed. Relevant lint reported 13 warnings and no errors, compared with 13 warnings on the baseline. The build also reported existing CSS autoprefixer and webpack cache warnings. A complete baseline production build was not run to compare those build warnings.

The full suite reported 2,648 passed, 32 failed and 12 skipped. The exact baseline reported 2,601 passed, 76 failed and 12 skipped. See [regression classification](regression-classification.md) for the failure-by-failure assessment and the effects of prior test rewrites.

## Stripe acceptance

| Scenario | Local evidence | Live test mode |
|---|---|---|
| Deposit and exact amount | Isolated HTTP fixtures pass | Pending |
| Full payment | Package and mixed fixtures pass | Pending |
| Deferred payment | Invoice-later fixtures pass | Pending |
| Zero-dollar booking | Financial logic covered by existing tests | Pending |
| Connected account | Fixture and identity checks pass | Pending |
| Duplicate submission | Browser and handler tests pass | Pending |
| Failed payment recovery | Existing reconciliation tests | Pending |
| Expired quote and changed terms | Token and mixed identity tests pass | Pending |

The local environment has no STRIPE_SECRET_KEY, Supabase URL or service role key, or Google Maps key. The local production server returned 404 for a booking tenant without its data source. No live Stripe calls or charges were made.

## Manual acceptance procedure

Use an approved isolated Supabase environment and Stripe test-mode connected accounts. Confirm the account is test mode before proceeding. Seed two tenants with distinct inventory, tax settings, payment modes and seasonal offers.

1. At desktop and 375, 390 and 430 pixels, exercise individual, package, mixed and Christmas bookings. Change quantities, accessories, generators, address, setup and promo codes. Check exact amounts and balance timing before consent.
2. Force a slow quote and change inputs rapidly. Confirm only the latest total is actionable. Fail a quote, retry it, then allow a quote to expire. Verify consent resets.
3. Navigate back and forward and reload. Verify selections persist and availability is rechecked.
4. Submit deposit and full-payment bookings using Stripe test cards. Verify the connected account, amount and currency in Stripe against the server snapshot. Check deferred and zero-dollar bookings create no charge.
5. Double-click submit and retry after a declined card. Verify one booking and one successful payment at most, with inventory and tax snapshots intact. Change tenant payment terms between quote and submit and verify rejection. Test a cross-tenant token and an expired token.
6. Confirm CI results and review the historical card screenshots with the owner before any release decision.

## Release decision

**NO-GO** for production until the isolated Stripe and seeded browser checks pass and GitHub CI is reviewed. No merge or deployment is authorized.

## GitHub CI follow-up

The first PR run stopped at a baseline lint error in the Stripe tax test. An explicit undefined initialization fixes the lint error without changing test behavior so the build workflow can proceed. The independent financial workflow failed its employee onboarding identity gate. That SQL and its application code are unchanged by this candidate.

The subsequent build run reached the full-suite comparator. Its inventory also expected older checkout test names, so the core submission and consent scenarios were restored under their original names with assertions for the automatic flow. The comparator additionally reports pre-existing failures and missing tests outside Phase 2. Its approved inventory was left unchanged.

The build comparator still rejects baseline failures and missing inventory entries outside this change. The employee onboarding gate also failed again. Main advanced to `8408c77b` after the rebase. Its intervening changes touch refund and invoice code only. A local merge-tree check found no conflicts with the candidate.
