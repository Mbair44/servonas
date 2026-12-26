# Jira #38 Phase 2/3 implementation report

## Scope and decision

P1. Candidate is isolated on branch `codex/jira38-delivery-remediation`, based on production commit `3bf0114e367355abb70de4fabe38418cbc0f1ff1`. The containing commit is the review candidate. No push, PR, merge, deployment, production SQL execution, configuration change, customer communication or payment was performed.

**GO for Matthew's code review. NO-GO for release** until Matthew authorizes release, the tenant correction is separately approved, and Muse independently verifies production behavior. Formal acceptance remains **0/20**. Jira #186 is excluded.

## Cause and decisions

The prior save action interpreted a blank general fee as zero. The prior form offered an empty input with an inherit placeholder, and the action only treated the literal string `inherit` as null. This establishes a path that could save the observed zero. It does not identify who saved the production value or prove which historical submission caused it.

Checkout supplied a city to a map keyed by mileage limits. A city could not match the numeric keys, leaving the general zero in effect. The old final fallback could also turn a missing quote into zero. The server recomputed the same incorrect policy, so agreement of totals alone could not detect the error.

The new resolver uses a single charge for the cart. Applicable zone override takes precedence over general override and base pricing. Null inherits, and zero is an explicit free price. Missing or invalid required pricing blocks checkout. Explicitly disabled base delivery may be free. Active rule categories scope the rule to matching cart categories, and mixed carts outside that scope use the tenant base rate. Duplicate active rules block checkout. Zone keys must match configured mileage boundaries. Distance is the same rounded distance used by the base quote.

## Changed files

| File | Change |
|---|---|
| `lib/rentalDeliveryPricing.ts` | Shared precedence, category scope, mileage resolution and fail-closed validation |
| `lib/deliveryQuote.ts` | Return mileage boundaries with the read-only quote |
| `lib/rentalDeliveryRuleForm.ts` | Parse explicit inherit, free and custom values |
| `app/app/[businessSlug]/booking/actions.ts` | Scoped insert/update in saveRentalDeliveryRule, permission and active-rule checks |
| `app/app/[businessSlug]/booking/delivery/page.tsx` | Edit and reload saved rule values and explicit fee modes |
| `app/api/checkout/route.ts` | Verify address, resolve fee, enforce minimum, bind policy and snapshot effective fee |
| `lib/mixedCheckoutQuote.ts` | Same policy for packages and mixed carts, including discounted minimum |
| `lib/mixedCheckoutIdentity.ts` | Bind resolved policy to signed acceptance |
| `app/api/public-booking/[businessSlug]/mixed-cart/checkout/route.ts` | Independently verify current destination |
| `app/api/public-booking/[businessSlug]/delivery-quote/route.ts` | Read-only preview and missing-settings failure |
| `lib/checkoutDeliveryAddress.ts` | Compare provider-verified address to submitted fields |
| `lib/checkoutDeliveryState.ts` | Shared field invalidation and consent eligibility |
| `components/PartyRentalBookingClient.tsx` | Clear dependent address fields and consent, block stale quote submission |

Synthetic tests are in `tests/jira38DeliveryRemediation.test.ts`, `tests/jira38DeliveryRuleSave.test.ts` and the updated booking tax, mixed finance and mixed tenant fixtures.

## Database and configuration

No schema migration is required. Existing nullable `delivery_fee_override_cents` and JSONB `zone_overrides` support the change. No historical bookings or obligations are rewritten.

Separately review `docs/jira38/csb-general-override-review-only.sql`. It scopes the proposed change to the confirmed tenant and rule, checks the expected current values, sets only the general override to null and updates the timestamp. The script ends in ROLLBACK and has not been executed. It requires separate authorization and review before any future production use. Preserve the $40 minimum and zone values. The correction should follow deployment and verification of the new resolver.

## Address and acceptance

Street edits clear city, ZIP, Place ID and the pending quote. Suggested-address city or ZIP edits invalidate the selection and clear the dependent field. Manual entry permits completion of city and ZIP and requires server verification. A new selection clears agreement acceptance and invalidates pending quote state. Reserve requires a current, unexpired quote and matching accepted terms. The server verifies the current address independently and recalculates pricing before reservation.

## Financial safeguards

The existing tax, payment allocation, reservation, inventory and permanent ledger implementations remain in place. The $40 furniture-only minimum is checked before and after discounts. Delivery taxability remains tenant configured, with CSB non-taxable. Percentage deposits exclude sales tax. The PR #1242 taxable package reconciliation and PR #1243 minimum guidance remain in the candidate baseline. Signed quote identity binds the effective fee and pricing source. No refund, charge or historical repricing is proposed.

## Local validation

The focused combined run executed 170 tests, with 167 passing and 3 failing. The three failures are existing source-text assertions reproduced on the unmodified baseline. They expect the former checkout summary component or payment route formatting. The baseline failures were verified in a clean archive of the production commit.

Full TypeScript checking returned exit 2 with 34 lines of diagnostics, identical to the clean baseline. Missing local dependencies include PGlite and mobile packages. Dependency installation could not complete offline or through the restricted registry. No changed-file diagnostics were reported. A production build and browser-based Muse QA remain unverified.

Synthetic scenarios use supplied mileage distances, not live geocoding. Gilbert and Chandler at 15–19 miles produce $25, and Mesa and Queen Creek at 25–29 miles produce $50. Direct, package and mixed fixtures exercise the shared resolver. Save-action tests use an in-memory tenant-scoped database fixture. No live payment provider or production database was used.

## Release and rollback

After Matthew approves implementation and the baseline failures and dependency limitations are reviewed, run the full CI suite and independent Muse staging QA. Obtain separate release authorization. Deploy the candidate through the approved release process, verify resolver behavior, then obtain separate authorization for the tenant correction. Confirm the stored values and fresh quotes with read-only checks. Muse must independently verify production quote and consent behavior without payment operations before formal acceptance.

If verification fails, stop rollout and seek approval for the appropriate rollback. Revert the application to the prior approved deployment. If the configuration was changed, separately review whether restoring the previous value would reintroduce undercharging. Keep affected booking unavailable through an authorized operational action if safe pricing cannot be established. Never rewrite historical financial records as part of rollback.

## Owner decisions

Matthew must review the candidate and decide whether to authorize release. The tenant correction requires separate approval after checking current rule values. Confirm the intended precedence and category scope for any other tenant before expanding rollout. Historical losses remain unverified and require separate evidence before any customer or financial action.

## Acceptance tracker

Local evidence is synthetic and does not constitute formal production acceptance. The numbered items below are a proposed mapping of the requested criteria for owner and Muse review.

| # | Criterion | Local evidence | Formal |
|---|---|---|---|
| 1 | Blank general override saves null | Save action and parser tests | Pending |
| 2 | Explicit free saves zero | Save action tests | Pending |
| 3 | Custom fee saves cents | Save action tests | Pending |
| 4 | Edit and clear reload correctly | Save action and mode tests | Pending |
| 5 | Zone null and zero remain distinct | Parser and resolver tests | Pending |
| 6 | Mileage boundaries resolve | Resolver boundary tests | Pending |
| 7 | Gilbert and Chandler synthetic fees | Resolver fixtures | Pending |
| 8 | Mesa and Queen Creek synthetic fees | Resolver fixtures | Pending |
| 9 | Individual rental pricing | Checkout route fixture | Pending |
| 10 | Furniture package pricing | Package fixture | Pending |
| 11 | Inflatable and mixed policy | Classification and mixed fixtures | Pending |
| 12 | Missing price blocks checkout | Resolver tests | Pending |
| 13 | $40 furniture minimum | Resolver and discounted package tests | Pending |
| 14 | Address invalidation | State tests | Pending |
| 15 | Stale city and ZIP rejected | Address verification tests | Pending |
| 16 | Consent and Reserve readiness | State and quote race tests | Pending |
| 17 | Server revalidates current price | Checkout and signed quote fixtures | Pending |
| 18 | Non-taxable delivery and deposit basis | Direct and mixed financial fixtures | Pending |
| 19 | Package, inventory and ledger safeguards | Existing regression fixtures | Pending |
| 20 | Tenant correction and production verification | SQL prepared for review only | Pending |

Formal acceptance 0/20. Stop for Matthew's review.
