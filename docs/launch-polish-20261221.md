# Launch polish review

## Public entry points

Homepage, demo, shared video overview, navigation and footer use the public rollout state. Paused visitors go to Early Access, which does not create an account. Existing login and valid invitation flows remain available. The server-side provisioning guard remains authoritative.

## Fees

The public catalog describes a 3% fee on eligible online payments with a $99 cycle cap. Collection is independently gated in `lib/pricing/platformFeeEngine.ts` by test-mode configuration, a Stripe test key, a non-legacy workspace plan and the workspace rollout flag. `lib/pricing/paymentTransparencyServer.ts` reports that effective gate; the fee panel can therefore say collection is disabled even when pricing advertises the fee. Read-only production inspection found 48 legacy pricing profiles with rollout disabled and one active Starter entitlement without a pricing profile. No financial settings were changed. A deployment environment listing does not prove a Stripe charge included an application fee.

## Trials

`lib/platformBilling.ts` defaults to 30 days and accepts an environment override of 1–365 days. `ensure_servonas_trial` in `supabase/migrations/20260730000150_servonas_subscription_billing.sql` accepts 1–90 days. Paid checkout in `lib/pricing/servonasCheckout.ts` checks the Stripe price is active, USD and monthly at the catalog amount, then passes trial days to the checkout session. It removes repeat trials when the associated Stripe customer has subscription history. Different Stripe customer identities are not globally deduplicated. The catalog does not itself determine eligibility. No trial-days override or Stripe price IDs were visible in the project environment listing; live Stripe price configuration was not independently verified.

Recommend stating that eligible paid-plan customers may receive the configured trial, a payment method is required at checkout, and previous subscriptions on the same billing customer can remove eligibility. Starter is free. Owner review is needed before changing eligibility, reconciling the 90/365-day bounds or making universal trial promises.

## Separate Copper State Bounce follow-ups

1. **Checkout presentation** — Review the reported presentation independently using the existing paired local screenshots in `docs/checkout-validation/phase5/README.md`. Capture the exact step and viewport before proposing a change.
2. **Incomplete delivery address** — `app/api/checkout/route.ts` requires a verified address for authoritative delivery quotes, but other paths can record an address-verification note for staff. Reproduce the reported case with a disposable fixture before changing policy or validation.
3. **Inventory typo** — Obtain the exact product name and intended spelling from the owner. Treat this as a tenant data correction with separate authorization; no inventory records were changed.

Repository documentation and GitHub issue searches did not establish a matching master-board ticket. The Jira master board was unavailable through connected tools. Search it for checkout presentation, incomplete delivery address and the exact inventory name before creating any tickets. No ticket IDs are assigned here.
