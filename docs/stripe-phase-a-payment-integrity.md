# Phase A subscription integrity

## Scope and release status

Local candidate only. Public registration remains open. No production migration, provider configuration, deployment or charge is authorized by this work.

The production receipt RPC omitted the required processing_state column. The repository migration included it, demonstrating schema drift. The deployed implementation also rejected a fresh processing row if the default timestamps differed. The production price mapping table was empty at the prior read-only inspection. Read-only inspection also found authenticated execution on the deployed unguarded ensure_pilot_entitlement helper, and on the legacy owner-callable trial helper. The migration restricts both unused application helpers to trusted execution. The application previously wrote subscription state independently on return and through several non-atomic paths.

## Configuration checklist for Matthew

1. In the platform Stripe account, inspect existing products and recurring prices in the intended mode. Reuse active USD monthly prices with interval count 1, Growth 5000 cents and Scale 15000 cents. Starter is free and has no Stripe price. Do not create duplicates or change existing prices. Confirm the account ID and mode.
2. In the isolated test environment set STRIPE_SECRET_KEY to the platform test secret, STRIPE_SERVONAS_BILLING_ACCOUNT_ID to its acct ID, STRIPE_SERVONAS_BILLING_MODE=test, and STRIPE_SERVONAS_GROWTH_PRICE_ID and STRIPE_SERVONAS_SCALE_PRICE_ID to the verified test price IDs. Keep test data in a separate Supabase project. The account and mode pins are new required settings.
3. Configure a separate subscription webhook endpoint at /api/stripe/subscription-webhook for checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, invoice.paid and invoice.payment_failed. Set its signing secret in STRIPE_SUBSCRIPTION_WEBHOOK_SECRET. The existing merchant payment endpoint and STRIPE_WEBHOOK_SECRET remain independent.
4. Confirm the matching active rows in servonas_subscription_plan_prices in that environment. Inspect with SELECT stripe_price_id,plan_key,active FROM public.servonas_subscription_plan_prices. Any insertion or activation is a separately approved operator action. Never put test price IDs in production.
5. Keep the existing SERVONAS_TRIAL_DAYS policy unchanged. Verify the checkout's eligibility check against prior platform customer subscription history. Confirm SERVONAS_SUBSCRIPTION_BILLING_ENABLED only under separate release authorization. Merchant Connect is not required for a Servonas subscription.
6. For live release, repeat read-only checks with live account credentials and live prices, set mode=live and the live endpoint's signing secret through the approved secret-management process. Do not enable platform fee collection or modify the 3% / $99 cap.

Run node scripts/stripe-subscription-config-check.mjs with the intended environment securely injected. It only reads Stripe objects. It does not test webhook delivery or modify Stripe. Do not paste secret values into tickets or chat.

### Mapping entry template

After separate approval, substitute the verified IDs in the intended environment. Review existing rows first. This template was not executed.

```sql
begin;
insert into public.servonas_subscription_plan_prices(stripe_price_id,plan_key,active)
values ('<VERIFIED_GROWTH_PRICE_ID>','growth',true),
       ('<VERIFIED_SCALE_PRICE_ID>','scale',true)
on conflict (stripe_price_id) do nothing;
select stripe_price_id,plan_key,active
from public.servonas_subscription_plan_prices
where stripe_price_id in ('<VERIFIED_GROWTH_PRICE_ID>','<VERIFIED_SCALE_PRICE_ID>');
-- Confirm both returned rows match before committing.
rollback;
```

Replace ROLLBACK with COMMIT only in the separately approved operator procedure. A conflicting mapping must be investigated, never silently overwritten.

## Coordinated release

Rehearse the exact migration on disposable Supabase with the effective production schema and independent PostgreSQL sessions. Test signed Stripe test webhooks and authenticated browser checkout before approval. The local PGlite fixture is serial and is not a production-equivalent migration rehearsal.

Schedule a short subscription-billing-only maintenance window. Pause subscription checkout, billing mutations and subscription webhook delivery/retry processing through approved operational controls. Preserve registration, merchant checkout and existing websites. Confirm no in-flight old workers, inspect effective definitions and grants, then apply the single forward migration 20261221221314_stripe_payment_integrity.sql and deploy the matching application. This migration revokes direct client writes and requires the new app; do not leave old billing writers running. Verify account/mode configuration, mappings, effective RPC grants and paused state before resuming subscription operations. Replay failed Stripe events and verify receipt and entitlement audit records. Resume only after owner approval.

If deployment fails, keep subscription operations paused. Prefer roll-forward to a compatible build. Do not restore client write grants or replay historical migrations. The repaired legacy receipt RPC remains available, but old app writes are incompatible with the revoked client permissions. A rollback requires a separately reviewed compatibility migration and reconciliation of any processed events. Existing merchant checkout and Connect are outside this migration.

## Acceptance and follow-up

Exercise Growth and Scale paid, failed card, abandoned checkout, duplicate delivery, reordered events, conflicting version, recovery, suspended/manual and Pilot tenants, cancellation back to Starter and repeat checkout without another trial. Verify web and mobile status refresh without sign-in. Confirm invoice line/price association for the Stripe API version in use. An active subscription with a zero-paid invoice is intentionally not treated as proof of payment; owner review is needed for credits or discounts. Plan changes retain prorated billing behavior and may remain pending until a matching paid invoice is available.

Update the existing subscription webhook and entitlement audit Jira work items after checking the master board. Add the exact migration, test evidence, provider acceptance and any remaining recovery gaps. No tickets were created.
