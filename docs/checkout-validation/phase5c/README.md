# Phase 5C review evidence

## Findings

Checkout waited for accessory eligibility before showing the form, and the page waited for the complete booking dataset before rendering its shell. The new route streams a shell after tenant settings are available. A short-lived, display-only handoff can show known cart lines while the catalog loads. The form can render while accessory validation runs, but payment still requires current eligibility and an authoritative quote.

Recommended rentals used a separate selection and confirmation action. Add now selects one unit, with quantity controls and direct entry committed on blur or Enter. Mixed-cart increases still require inventory validation. Generator and banner controls are unchanged.

Delivery and checkout could independently verify the same Google place and request the same route. A bounded, tenant-scoped cache coalesces verified places and identical route requests. Delivery begins on address selection and exposes duration-only server timing for tenant, address, settings, route cache, provider and rules. The browser measures selection to display. Complete pricing still controls payment, and cart-dependent delivery rules prevent an early unvalidated fee from being shown. The initial quote no longer waits for the 250 ms refresh debounce.

## Controlled local timing

Three fresh contexts per browser and width. Click to visible first-name field, p50 milliseconds. The fixture deliberately delays the accessory endpoint by 450 ms. These figures include local fixture navigation and rendering and do not measure production infrastructure or provider latency.

| Browser | Width | Before | After | Browser API requests before / after |
|---|---:|---:|---:|---:|
| Chrome | 390 | 874 | 140 | 6 / 6 |
| Chrome | 1280 | 900 | 132 | 6 / 6 |
| WebKit | 390 | 832 | 119 | 6 / 6 |
| WebKit | 1280 | 827 | 122 | 6 / 6 |

Raw samples are in [before](local-before.json) and [after](local-after.json). Run `node scripts/benchmark-checkout-phase5c.mjs` for the candidate. Each sample made one setup-service, smart-upsells, rental-prices, customer-addons, rental-availability and funnel request before the form became visible. Provider coalescing is server-side and is not represented by this count.

A read-only production navigation attempt could not complete the rental selection in the automated session. No candidate is deployed, so production before/after delivery, Stripe Tax and checkout timings remain unverified. The 500 ms shell and one-second delivery targets require measurement in the intended environment. No payment or booking was submitted.

## Environment and safeguards

Read-only inspection of the NRS Rentals Supabase project found `public.resolve_rental_date_prices(uuid,uuid[],date)` present. The migration ledger did not list the repository's `20261217020000` version. Function presence establishes availability, not the migration's exact provenance or a successful production call. No migrations were run.

The local targeted suite passed 85 unit tests, TypeScript and 21 browser tests. Browser fixtures cover Chrome and WebKit, desktop and mobile, individual rentals, packages, mixed and Christmas bookings, payment modes, consent, quote freshness and navigation. The browser APIs are simulated; Stripe and Google were not charged or exercised with real customer data. Three older source-string assertions also failed on the unchanged main baseline during exploratory testing, including the old payment summary and delivery override assertions. The targeted gate excludes those unrelated pre-existing failures.

## Screenshots

Local fixture screenshots, with synthetic data and no customer information.

- [Before desktop recommendations](before/recommended-1280.png) · [After desktop recommendations](after/recommended-1280.png)
- [Before mobile recommendations](before/recommended-390.png) · [After mobile recommendations](after/recommended-390.png)
- [Before desktop header](before/header-1280.png) · [After desktop header](after/header-1280.png)
- [Before mobile header](before/header-390.png) · [After mobile header](after/header-390.png)
- [Complete desktop checkout](checkout-1280.png) · [Complete mobile checkout](checkout-390.png)

## Recommendation

GO for owner code review. Hold production release until warm-environment navigation and delivery measurements, provider timings and migration provenance are verified. No merge or deployment is included.
