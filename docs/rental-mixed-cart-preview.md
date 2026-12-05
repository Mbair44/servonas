# Phase 3B mixed rental cart preview

The existing tenant booking client retains its individual rental and catalog
add-on storage keys and stores package quantities under a separate,
tenant-keyed entry. Storefront package cards link into that booking client.
The existing date picker drives the whole-cart preview. Changing dates,
quantities, or the promo invalidates the previous preview.

`POST /api/public-booking/:businessSlug/mixed-cart` accepts `start`, `end`,
and `selections`. The timestamps are local to the rental workspace. Each
selection has a `kind` of `rental`, `package`, or `addon`, a UUID `id`, and
an integer `quantity`. The server resolves the booking slug, package
visibility, component identities, shared resource mappings and all prices.
Prices and flattened component lists are not accepted as customer input. An
optional promo code uses the current rental promo validator.

The read-only preview aggregates fixed package components with direct rental
quantities. It uses the existing reservation, hold, block, and buffer
reader to compare summed physical requirements against availability. The
client accepts increases only after validation of the proposed whole cart.
Reducing or removing a selection stays possible when a cart is unavailable.

Direct rental prices use the existing date and duration resolver. Fixed
packages use the existing standalone bundle's price for the start date.
Component duration limits still apply, and savings compare against buying
the same components individually for the same period. Existing public
catalog add-ons use their eligibility rules. Checkout-only choices such as
themed banners and operators remain in the individual checkout flow.

The mixed-cart result is a pre-fee and pre-tax estimate. It does not book or
hold inventory. An active package blocks the existing checkout transition
and submit handler, including when the cart was restored from storage.
Phase 3C must re-resolve the selection contract, verify current prices, and
atomically reserve the aggregated equipment before starting payment.

Full-schema integration, authenticated browser flows, custom-domain cart
handoff and persistence, and actual storage checks remain pre-launch tests.
The public catalog markup assertion passes. The unrelated cron markup and
checkout-tax fixture failures remain documented. The older product audit
also expects the base-price label, while the pre-3B booking card already
uses the date-resolved price.
