# Phase 5B review evidence

## Findings and changes

- Catalog already sent a single browser pricing request for up to 50 items, but the server made one tenant lookup plus four database calls per item. The additive SQL function batches canonical prices; the route reads tenant settings and inventory once. Large catalogs are split into batches of 50. The old RPC remains the fallback while the migration is not yet visible.
- The catalog hid known prices while waiting for date pricing. Starting prices now appear immediately, labeled “From” until date pricing is verified. Selection and payment still require server verification. A 15-second browser display cache avoids repeating identical catalog reads during navigation.
- Booking page data waited on independent package, payment, inventory, pricing and blackout reads in sequence. These now start together after tenant resolution. Metadata uses the cached tenant settings instead of loading the entire page. Days are not scanned when there are no blackout windows.
- Availability was refetched when quantities changed even though its URL did not change. Conflict checks now use the existing result. Empty upsell candidate requests and provisional “final price presented” analytics are avoided.
- Quote debounce is 250 ms (was 500 ms); the existing expiring, abortable quote cache remains in use. Direct rental quotes can start before name and phone are entered. Email remains a financial input for tax exemption and promotion eligibility; mixed quotes also bind the customer identity in their signed contract. Removing those dependencies needs a separate identity contract change.
- Recommended add-ons use compact controls without a skip action or forced focus. Progress sticks below navigation; the hosted iframe bridge passes the visible viewport offset to the embedded page.

## Production baseline (read-only)

Five fresh Chrome desktop contexts against copperstatebounce.com, plus one throttled 390px context (150 ms latency, 1.6 Mbps download). No booking or payment was submitted. Times in milliseconds; p95 uses nearest rank and five samples.

| Metric | Desktop p50 | Desktop p95 | Throttled mobile, one run |
|---|---:|---:|---:|
| Booking DOM loaded | 452 | 728 | 3,832 |
| Date click to “Checking price” cleared | 2,572 | 4,669 | 2,137 |
| Continue click to checkout heading and first name field | 6,284 | 6,427 | 3,078 |

Desktop sessions made 47–48 same-origin requests, including 26–27 API requests; four rental-availability and two rental-prices requests per session. The throttled run made 45 requests, including three availability and one pricing request. Attribution traffic is included. These are fresh browser contexts, not proven serverless cold starts. Six direct GET samples for /booking took 325–641 ms and /booking/checkout 360–443 ms; cache headers were MISS. No production Stripe Tax timings were accessible without submitting customer information.

## Local comparisons

- The SQL benchmark uses a local PostgreSQL engine with 24 seeded rentals. Each iteration checks identical canonical results. Before: 97 database calls, 23,240 serialized result bytes. After: 3 calls, 16,487 bytes. First and warm p50/p95 are in [local-sql-benchmark.json](local-sql-benchmark.json). Run `node scripts/benchmark-checkout-phase5b.mjs` to repeat. This excludes network and serverless latency.
- [Browser before](local-browser-before.json) and [after](local-browser-after.json) use the same local Chrome fixture, five desktop contexts and one unthrottled mobile viewport. They record page load, click action completion, form fill to quote readiness and API counts. The API transport is intercepted and financial calculations use seeded PostgreSQL; these are **not** production navigation or Stripe timings. Browser measurements include fixture overhead. No production after measurements are possible before deployment.
- Quote responses expose duration-only `Server-Timing` entries. Direct quotes record address, tenant/policy, delivery/schedule, inventory/pricing/promotion/setup and financial tax; Stripe create and line reconciliation are separately timed. Mixed quotes record stage boundaries and Stripe timings. Nested durations overlap. Set `CHECKOUT_PERFORMANCE_LOGS=1` for duration-only server logs. Browser performance entries record debounce and response processing. A live Stripe Tax bottleneck cannot be established from local fixtures; measure provider timings in the intended environment.

### Browser fixture measurements

Five desktop runs, milliseconds (p50 / p95, nearest rank):

| Metric | Before | After |
|---|---:|---:|
| Fixture page load | 77 / 93 | 79 / 136 |
| Continue click action completion | 225 / 294 | 287 / 390 |
| Form fill to quote readiness | 852 / 864 | 573 / 593 |
| API requests per run | 15 | 13 |

The local click measurement did not improve. It does not include the real Next.js server render or network. The unminified fixture bundle changed from 1,531,605 to 1,529,503 bytes; this is not the production Next.js bundle size. The sixth sample uses an unthrottled mobile viewport and is recorded in the JSON files.

## Screenshots

- Same local fixture: [desktop before](before/local/recommended-1280.png) / [after](after/recommended-1280.png); [mobile before](before/local/recommended-390.png) / [after](after/recommended-390.png).
- [Desktop progress](after/progress-Chrome-1280.png) · [mobile progress](after/progress-Chrome-390.png) · [desktop header](after/header-1280.png) · [mobile header](after/header-390.png).
- Read-only production baseline: [booking](before/booking.png), [date](before/date.png), [checkout](before/checkout.png). Tenant branding differs from the local fixture.

## Validation and release limits

The targeted suite covers date pricing and tenant isolation in local PostgreSQL, financial and tax classification logic, quote expiry and consent, package/mixed/Christmas calculations, and Chrome/WebKit browser checkout flows. Browser payment endpoints are intercepted; live Stripe payment and tax calls were not made. The migration must be applied through the normal reviewed database release process. Production cold/warm serverless, real tax p50/p95 and actual checkout targets remain unverified. Review the migration and measure a representative live provider environment before production GO.


## Changed code

- Catalog pricing: `app/api/public-booking/[businessSlug]/rental-prices/route.ts`, `lib/rentalDatePricing.ts`, `lib/publicRentalCatalogPrices.ts`, and the additive batch migration.
- Rendering and navigation: booking page and loader, `PartyRentalBookingClient`, `RentalPricingFooter`, embedded frame and bridge, and global styles.
- Quote diagnostics: checkout and mixed checkout routes, `lib/mixedCheckoutQuote.ts`, `lib/bookingTaxProvider.ts`, `lib/checkoutTiming.ts`, and `useAutomaticCheckoutQuote`.
- Validation: checkout browser harness and tests, mixed checkout and date pricing fixtures, the SQL benchmark script, targeted workflow, and review evidence. The branch is excluded from Vercel previews in `vercel.json`.

## Recommendation

**GO for owner review. NO-GO for deployment until the migration is reviewed and representative provider timings and payment integrity are verified in the release environment.** The local navigation sample did not demonstrate a speedup; the production navigation and tax targets cannot be claimed from these fixtures.
