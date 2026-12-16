# Customer Checkout Experience & Conversion Optimization

Phase 1 discovery · Owner review · December 16, 2026

Baseline: origin/main `3676523bc1c2bef76566470b18edee634d716ee8`. Worktree: `/private/tmp/servonas-checkout-discovery`, detached at that revision. This report is the only added file. No application changes, migrations, deployments or pushes were made.

## 1. Executive summary

The manual review exists because the customer form submits to obtain a quote, then submits again to authorize the booking. Keep the existing server pricing and payment contracts. Add a read-only quote path to the form lifecycle, retain the returned amounts and signed acceptance where applicable, and enable the final payment or reservation action only when the quote matches current pricing inputs. Keep the server revalidation on submit. Restore the power option cards using the historical markup and CSS while retaining current eligibility and inventory behavior.

Confirmed from source inspection. Direct rentals and package carts share the large public booking client and checkout entry point, but their financial and reservation paths differ. Mixed and standalone package access is gated per tenant. Automatic tax and delivery can involve external services, making input selection and request control essential.

No browser session, live tenant configuration, production database or payment provider was exercised. Visual effects and conversion gains are hypotheses pending local review.

## 2. Historical cards

The closest historical implementation is `components/PartyRentalBookingClient.tsx` at `77a2fcdcaf443f87325e6d51b2f051f0fab7c22d`, with styles in `app/globals.css`. It introduced `PowerOptionIcon`, `PowerIconName`, `rental-power-option`, `rental-power-option-copy` and `rental-power-option-price`. These are SVG plug, lightning and question icons, visually similar to emoji. No literal power emoji was found in searches of reachable TSX history. The owner may mean these icons or an unavailable screenshot.

Historical excerpt (abbreviated)

```tsx
<label className={`rental-power-option${powerNeed==="electricity"?" selected":""}`}>
  <input type="radio" name="power-need" value="electricity" ... />
  <PowerOptionIcon name="plug-zap"/>
  <span className="rental-power-option-copy"><strong>Yes, I have power</strong>
    <small>An outlet is available nearby</small></span>
</label>
```

The three choices answered the power question with available electricity, generator request, or uncertainty. The original Copper State specific question used a fixed $150 label. Commit `3ef25c6eda24e3b824bf3fec3265e616e8ae2e6d` had compact text options. Commit `85ae5fb31bca60f513c3149af185548bef7eae1f` retained the cards and changed the prompt to use product power requirements. Commit `f37e9bf24cb8ca55504480d662de36633a363e48` replaced the card markup with plain labels while introducing tenant electrical configuration, compatibility and persisted answers. The latter merged through [PR 1125](https://github.com/Mbair44/servonas/pull/1125). Later [PR 1144](https://github.com/Mbair44/servonas/pull/1144) added generator ledger work.

The historical CSS selectors remain in the current stylesheet. The icon definition remains in the client, but the current power labels do not use the card classes. Restore presentation around the current handlers and conditions. Do not restore a fixed price or bypass generator availability. The reason for the functional change is evidenced by the commit title and diff. A specific design decision to remove cards is not documented in that diff.

The original card commit is the second parent of the merge for [PR 862](https://github.com/Mbair44/servonas/pull/862), a broad public booking branch. GitHub API commit lookup was unavailable. No screenshots of the cards were identified. The repository does contain [before](checkout-navigation-evidence/checkout-before.png) and [after](checkout-navigation-evidence/checkout-after.png) screenshots for checkout navigation. They show mobile navigation and summary issues, and do not show the historical power cards. Inspect the historical commit locally for the original rendering before approving visual changes.

## 3. Current architecture

```mermaid
flowchart TD
 A[Public booking / booking page] --> B[PartyRentalBookingClient]
 B --> C[Date, cart, options and eligibility]
 C --> D[Direct rental review]
 C --> E[useMixedRentalCart package preview]
 D --> F[Reservation details and agreement]
 E --> F
 F --> G[POST /api/checkout]
 G --> H[Direct server pricing and validation]
 G --> I[Package adapter: mixed-cart/checkout quote]
 H --> J[requiresPriceReview response]
 I --> J
 J --> K[Customer submits again]
 K --> L[Server revalidation and reservation]
 L --> M[Stripe Connect checkout or invoice later]
```

The public booking client owns dates, quantities, option selections, power answers, promo state, setup and delivery state. `components/useMixedRentalCart.ts` requests cart previews through `/api/public-booking/[businessSlug]/mixed-cart`, checks quantity increases, and aborts superseded requests. Its preview is not a final tax or delivery quote. `lib/mixedRentalCart.ts` expands selections and validates preview shapes.

Individual rentals use `app/api/checkout/route.ts` for validation, rental date prices, promo, delivery, tax, setup, inventory reservation and payment. It returns `requiresPriceReview` when accepted amounts differ or are absent. Reservation uses the applicable database RPC, including `create_public_booking_quantities_timed`, `create_public_booking_with_customer_addons`, or bundle variants. Payment uses the saved booking and allocation, connected account and an idempotency key.

Standalone packages and mixed carts enter the package adapter in the same route. It delegates to `app/api/public-booking/[businessSlug]/mixed-cart/checkout/route.ts` with action quote or submit. `lib/mixedCheckoutQuote.ts` expands packages, checks tenant permissions, inventory, add-ons, electrical compatibility, destination, promotion and setup, then computes tax through `lib/mixedCheckoutFinance.ts` and `lib/bookingTaxProvider.ts`. The quote endpoint returns a signed identity and a 30 minute expiry. Submit regenerates the quote and verifies identity before accepting the reservation. `lib/mixedCheckoutIdentity.ts`, `lib/mixedCheckoutFinalization.ts`, `lib/mixedCheckoutStripe.ts` and recovery code protect the payment attempt and its evidence.

Seasonal Christmas bookings carry the offer and fixed schedule into pricing. The server checks seasonal eligibility and rejects unsupported mixed seasonal carts. Ordinary online rentals are limited to one rental day; seasonal exceptions and configured extensions require separate validation. Preserve the fixed dates and tenant rules. Check `lib/seasonalFurnitureOffer.ts`, `lib/thanksgivingRentalOffer.ts`, `lib/rentalDatePricing.ts` and the checkout route for the applicable offer.

Related endpoints include rental-prices, rental-availability, customer-addons, delivery-quote, setup-service/quote and `/api/checkout/promo`. The client uses `lib/checkoutAccessoryState.ts`, `lib/checkoutNavigation.ts` and `lib/bookingDraft.ts` for selection and navigation safeguards. Public package loading and availability use `lib/publicRentalPackages.ts`, `lib/packageAvailability.ts` and `lib/mobileRentalPreview.ts`.

Entry pages are `app/book/[businessSlug]/page.tsx` and `app/book/[businessSlug]/booking/page.tsx`. The latter hydrates the same client in checkout mode from the cart and date handoff. The public path uses route handlers rather than a checkout server action. Direct booking calls the timed reservation RPC or the appropriate bundle or add-on RPC, then records financial, electrical and consent snapshots. Package acceptance calls `accept_mixed_checkout_quote` through `lib/mixedCheckoutIdentity.ts`. Mixed payment recovery freezes Stripe parameters and uses `freeze_mixed_checkout_session`, `attach_mixed_checkout_session` and `finalize_mixed_checkout`. The SQL contracts live in the corresponding Supabase migrations.

The direct route uses `quoteBusinessDelivery` which can persist a delivery quote. The mixed quote uses `quoteBusinessDeliveryReadOnly`. Use the latter or an equivalent read only mode for automatic direct quotes. Stripe automatic tax creates a tax calculation and reads its line items. Avoid invoking this for incomplete addresses or unrelated form edits.

## 4. Root causes

* The first form submission doubles as a pricing request. `app/api/checkout/route.ts` returns `requiresPriceReview` and the client stores `updatedQuote`, requiring a second click.
* The form clears `updatedQuote` on any input, including notes. This can force a new review for unrelated edits. Other invalidation effects cover setup, promotions, accessories and delivery.
* The power question is rendered in the cart review and checkout using the same state. The later electrical configuration changed the card markup to plain labels while old CSS remained.
* Promo entry appears in the package cart and checkout; summary sections and a second updated pricing section can repeat amounts. Add-on totals can be grouped because the direct response returns aggregate amounts while the cart has separate catalog selections.
* Delivery success uses an assertive alert styling, and setup restrictions can appear even when no actionable setup choice is available. The checkout screen uses a narrow single column and repeats instructions. These are source observations, with visual severity unverified.

## 5. Automatic authoritative pricing

Add an explicit quote-only branch to the direct checkout route before any reservation or payment side effects. Extract or reuse the existing validation and financial calculation so quote and submit run the same rules. Retain the existing package quote action behind its gates. Return a normalized display model and an opaque signed identity with expiry where supported. For direct rentals, current accepted total/deposit comparison is weaker than a full signed snapshot. Bind a direct quote to tenant, normalized pricing inputs, line amounts, financial settings, customer tax identity and expiry using server authentication. Prefer reusing existing signing patterns after reviewing compatibility. Never trust client amounts as authority.

Required inputs are a hydrated valid cart, dates and times, applicable options and operators, resolved accessory selections, eligible setup and generator choices, delivery address and applicable offer. Email can affect promo and tax exemption, so include it when relevant. Agreement, notes, SMS consent and names do not normally affect price. The mixed identity currently binds names and phone as well as email and address. Either collect those before requesting its quote or explicitly separate financial identity from authorization identity with equivalent server checks. The smallest initial change keeps the existing identity contract and waits for its required identity fields.

Quote must not create a booking, reserve inventory, redeem discounts, create Stripe sessions, or authorize payment. Existing quote paths may perform geocoding, delivery and tax provider calls and tax review notifications. Audit side effects before exposing them to automatic requests. Keep final authorization, reservation and payment on the existing submit path.

## 6. Request lifecycle

1. Normalize a stable key from tenant, sorted selections and quantities, dates and times, offer, options, operators, setup, power, promo, address and relevant customer identity. Use the existing payload builder for both quote and submit.
2. Mark the displayed quote invalid immediately when its key changes. Wait for required inputs and existing eligibility checks. Debounce typed address and email changes, approximately 500 ms. Trigger discrete selections promptly after state settles.
3. Deduplicate identical in-flight requests and reuse a still valid quote for the same key only within its server expiry and safe freshness window. Avoid cross-customer or cross-tenant caches. Keep responses in memory.
4. Abort superseded fetches and increment a request generation. Accept a response only when both generation and key match the current state. Abort alone does not prevent a completed response from arriving late.
5. Schedule refresh before expiry while checkout is active. If the tab resumes after expiry, invalidate and refresh. Avoid periodic calls on hidden or abandoned forms. On failure show a retry action for the failed request and keep payment disabled.
6. On submit capture the accepted key and quote, lock duplicate submissions, and send the same inputs and acceptance. Recompute on the server. Reject expired or mismatched quotes and changed prices, return a fresh quote where safe, clear agreement if material terms change, and require a new customer authorization. Never automatically pay after a changed quote.

Server delivery validation may recheck a Place ID; reuse verified address data only within an appropriate server controlled scope. Reuse existing delivery and promo previews for display where safe, but never substitute them for final tax or inventory validation. Use provider idempotency and existing payment recovery on submit.

## 7. Single payment action

Use one primary action after the exact due today and balance are visible and required agreement is accepted. Show “Pay $192.87 & Reserve Now” for a positive deposit, the full amount for full payment, and “Reserve Now” for zero due or invoice later. Explain invoice timing and distinguish a zero total from deferred collection. Derive the label from the current authoritative quote and server payment policy, never an estimate. `lib/rentalPaymentPolicy.ts` defines the modes. Setup may be excluded from deposit calculation in deposit mode, while full payment includes it.

Keep server checks for agreement, signed identity, inventory, tenant gates, payment account readiness, allocation and idempotency. The existing direct path compares accepted amounts and recalculates before creation. The mixed path binds a wider snapshot and can reject changes in identity fields. On mismatch display updated amounts and request fresh consent. Zero due must not create a Stripe session. Verify the actual tenant payment policy for zero percent and disabled online payments.

## 8. Question and state ownership

| Question | Current owner and duplication | Recommendation |
| --- | --- | --- |
| Electricity | Power answer keyed to selected equipment and schedule, session storage, rendered in review and checkout | Render once in checkout after equipment resolution. Preserve keyed answer and revalidate on changes. |
| Generator | Power answer plus catalog add-on quantity, also in add-on picker | Use the eligible catalog selection as the billable source. Sync the answer with it, prevent duplicate charging, retain physical inventory checks. |
| Promo | Draft code and active code, separate promo quote, visible in package cart and checkout | Present one entry in checkout with applied state in the summary. Preserve active code across navigation. |
| Accessories | Catalog quantities and banner selections, resolved against current eligibility; picker and summary appear in review | Keep selection in the cart or review once, show read-only lines in checkout. Require explicit removal or reselection of stale choices. |
| Setup and teardown | Setup boolean or selected product IDs, setup quote and tenant gates | Present once in checkout for eligible products. Preserve selected IDs and minimum charge rules. Do not show irrelevant warnings. |
| Delivery | Date/time and preferred window, address form and delivery quote state | Collect the address once in checkout. Keep selected operational window separate from the event schedule. Preserve verified address only while unchanged. |
| Rental dates | Date and time state in storefront, draft and URL handoff | Select in storefront, show a change link in checkout. Preserve fixed seasonal dates and allowed extensions. |
| Agreement | Checkout form and acceptance state | Show once after exact amounts. Reset on material quote or terms changes. |

Browser back and forward must restore the latest draft rather than resurrect stale quantities. Preserve existing navigation guards, unresolved accessory handling, cart hydration and request cancellation. Customer contact and notes should persist across steps without being included in price keys unless required by the server identity.

## 9. Responsive layout and summary

Use the existing checkout screen with a form column and sticky desktop summary. Keep a single summary component shared with the review preview. Render rental quantities, package names and contents where available, each accessory and generator, setup, discounts, delivery, tax, total, due today, remaining balance and its actual payment timing. `lib/mixedCheckoutQuote.ts` returns line data; direct checkout needs a normalized line response for parity. Avoid double counting package components or inclusive tax. Show estimates explicitly until the matching authoritative response arrives. During refresh show the previous amount as updating or hide it, and disable payment.

On mobile place a compact total and primary action near the bottom with safe area spacing, and an expandable itemized summary. Ensure the customer can see exact amounts and terms before the action, and that the sticky control does not obscure fields or the keyboard. Use native radio inputs with full card labels, visible keyboard focus and responsive wrapping. Use neutral status messages for successful delivery calculations and actionable errors for actual failures. Retain progress indicators for existing steps and mark checkout current.

## 10. Files likely to change

* `components/PartyRentalBookingClient.tsx` — shared payload builder, quote lifecycle, single CTA, deduplicated questions and consent handling.
* `components/CheckoutPriceSummary.tsx`, `components/CheckoutSetupBreakdown.tsx`, `components/MixedBookingLines.tsx` — assess reuse for itemized summary. Add a small shared summary and quote hook if useful.
* `app/globals.css` — restore existing card selectors and add responsive checkout layout.
* `app/api/checkout/route.ts` — read-only quote entry and accepted quote validation, reusing calculation code.
* `app/api/public-booking/[businessSlug]/mixed-cart/checkout/route.ts`, `lib/mixedCheckoutIdentity.ts` — reuse existing quote and expiry contract, change only if necessary for identity sequencing.
* `lib/checkoutPriceReview.ts`, `lib/rentalPaymentPolicy.ts`, `lib/checkoutAccessoryState.ts`, `components/useMixedRentalCart.ts` — preserve contracts and reuse existing helpers.
* Add focused unit and integration coverage in `tests/` and existing GitHub CI. No production migration is proposed.

## 11. Dependencies and release blockers

| Ticket | Evidence and treatment |
| --- | --- |
| #8 tax | Main includes tax calculation, classification and response remediation in PRs 1133 and 1135. Reuse the tax provider and snapshots. Automatic tax cost is a practical constraint, not a reason to await unrelated work. |
| #39 setup | PR 1104 and later setup work provide authoritative selection and payment allocation. Preserve per product selection, minimums and gates. Restricted package setup is a real blocker for that combination only. |
| #45 inventory | Direct reservation RPCs and mixed availability plus final acceptance enforce inventory. Preview checks cannot replace atomic reservation. No evidence that the entire ticket blocks UI discovery. |
| #46 standalone | Standalone package checkout is explicitly gated and checked for standalone content. Preserve tenant enablement and package revision checks. |
| #103 cart | Package cart preview and quantity validation already exist in useMixedRentalCart. Reuse its state and do not promote its estimate to final pricing. |
| #104 / #144 | PRs 1134 and 1136 cover accessory acceptance and navigation; PR 1144 coordinates generator inventory. Unresolved or incompatible selections must block checkout until resolved. |
| #154 furniture | Seasonal package visibility and eligibility affect available catalog entries. Preserve server eligibility; validate tenant and seasonal cases. No evidence it blocks pricing for ordinary rentals. |
| Christmas | Fixed dates, seasonal prices and restrictions are server checked. Seasonal mixed carts are rejected in quoteMixedCheckout. Keep this restriction. |
| Electrical / generators | Electrical configuration and ledger validation must remain authoritative. Missing or incompatible generators cannot be presented as available paid items. |
| Stripe Connect | Account readiness, accepted quote, payment allocation, idempotency and reconciliation are required for paid flows. Preserve the existing contracts and webhook handling. |

Local remote branch names relevant to investigation include `origin/codex/jira104-144-navigation-gate`, `origin/codex/jira8-tax-response-remediation` and `origin/codex/jira144-153-generator-ledger-publication` where present. Main is the implementation baseline. Branch existence alone does not establish an active blocker. Current JIRA status and deployment state were not independently verified. Verify branch ancestry and tenant flags before release.

The local remote refs were compared with main using `git rev-list --left-right --count`. The navigation, tax, generator ledger, furniture promotion, package setup, signed identity and #103 cart refs each had zero commits absent from main. They were respectively 19, 21, 1, 65, 17, 215 and 269 commits behind main. This establishes ancestry for the available refs, not whether other work is active or deployed.

## 12. Regression risks

* Stale responses and browser restoration can show incorrect prices. Use key and generation checks, aborts, expiry and server revalidation.
* Automatic calls can increase tax and address costs. Gate on complete inputs, debounce, deduplicate and avoid background refresh.
* Quote-only calls could accidentally reserve stock or create payment sessions. Separate side effects explicitly and verify with mocked integration coverage.
* Package and direct contracts differ. Keep adapters and tenant restrictions, including unsupported options, operators and mixed seasonal carts.
* Display can misstate tax inclusive totals or setup deposit allocation. Use server line and allocation data and reconcile all amounts.
* Signed mixed identity includes contact fields. Preserve its binding or obtain a reviewed contract change before relaxing it.

## 13. Implementation phases

1. Extract shared request construction and read-only quote calculation, preserving existing submit behavior. Add direct quote identity and expiry only where required.
2. Add quote lifecycle, invalidation, deduplication, expiry and final CTA. Validate locally with mocked providers and existing CI.
3. Restore historical cards, consolidate question placement and render one itemized summary with responsive layout.
4. Run the acceptance matrix in local or disposable environments and GitHub CI. Review with the owner before any deployment or tenant gate changes.

## 14. Acceptance matrix

| Area | Automated coverage | Manual acceptance |
| --- | --- | --- |
| Direct / standalone / mixed | Quote and submit contract tests for each enabled path and disabled gates | Reserve each supported cart type with exact totals |
| Quote lifecycle | Fake timers, rapid changes, out of order responses, deduplication, expiry and retry | Change address, quantity and promo while loading |
| Unrelated inputs | Notes and consent do not trigger pricing; identity changes follow server contract | Edit notes without losing the amount |
| Tax and delivery | Inclusive/exclusive, exemption, automatic provider failure, delivery outside area | Compare itemized totals and destination feedback |
| Setup and power | Per product minimum, restricted setup, compatible generator, shared inventory shortage | One power question and no duplicate generator charge |
| Payment | Deposit, full, invoice later, zero total, duplicate click, changed quote and expired identity | Exact amount before consent, one primary action |
| Navigation | Back/forward, stale accessory, hydration and changed cart | Restore latest selections and resolve unavailable items |
| Seasonal | Fixed dates, eligible furniture, unsupported combinations | Christmas date display and permitted extensions |
| Accessibility | Radio labels, focus, status announcements and disabled payment | Keyboard and screen reader, narrow screen and zoom |
| Infrastructure | Mock provider counts and verify no quote side effects | Inspect local request count and mobile sticky control |

## 15. Owner decisions

1. Confirm whether the historical SVG icons match the preferred emoji appearance. The available source shows SVG icons.
2. Approve placing the power question once in checkout and keeping accessories in the cart with read-only checkout lines.
3. Confirm wording and timing for deferred balances from existing tenant terms.
4. Approve the proposed summary placement and mobile action behavior.

## Evidence limits

Findings come from the fetched main revision, reachable local Git history and source inspection. No live JIRA board, screenshots, tenant settings, production records, browser rendering or runtime test results were available. The historical PR association is based on merge ancestry. Exact design rationale and the current status of external tickets remain unconfirmed. No implementation has started.
