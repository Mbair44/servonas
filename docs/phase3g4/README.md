# Phase 3G.4 — Turnkey payments

## Existing architecture
- Connect creates US Express accounts with card payments and transfers requested. Existing Standard and custom associations are retained without account-type migration. Account Links use the configured HTTPS site origin and authenticated return and refresh routes.
- The payment account table stores tenant associations and capability snapshots. The signed Stripe webhook already handles payment events and fees. Account updates now claim a retryable ledger entry and retrieve current Stripe state, avoiding reliance on event ordering.
- Subscription checkout uses a separate platform customer. Existing fee reservation and reconciliation remain unchanged. The catalog retains Starter $0 and 10 manual bookings per billing cycle, Growth $50, Scale $150 and the 3% eligible online fee capped at $99 per cycle.
- Tax synchronization remains an explicit existing settings action. No tax, charge, refund, payment authorization, booking activation or subscription is enabled by setup. Copper State Bounce's existing association and settings are not modified by migrations or background provisioning.

## Implementation
Owners and admins can open the payment setup screen from personalized setup or billing settings. Enable/continue uses an authenticated membership-checked database reservation, an immutable request payload and a Stripe idempotency key. Existing account IDs are reused. Server-side refresh, return and webhook reconciliation validate account ownership where Stripe metadata supplies it. Legacy accounts without metadata rely on the unique stored tenant association. Stripe hosts identity and banking collection. Status is derived from capabilities and requirements.

## Migration
Apply `20261220080000_phase3g_stripe_connect.sql` after the existing financial foundation and Connect migrations. It adds a pending-verification column, an RLS-protected reservation table and restricted RPCs. No account backfill or live provider operation occurs. Deploy application code only after the migration is available. Keep existing rollout gates unchanged.

## Limits and acceptance
- New account creation is limited to US businesses, matching the existing Express integration. Other countries require an owner-approved country/controller policy.
- An unresolved reservation older than 23 hours fails closed to avoid reusing an expired provider idempotency key. Support must reconcile the provider account before any retry. Explicit disconnection of a newly reserved account also requires support reconciliation before reconnecting.
- Tests use mocked Stripe responses and a single-session embedded PostgreSQL fixture. Native concurrent database execution and actual provider acceptance remain Phase 3G.7 gates. No production account, payment, payout, subscription, webhook, storage or customer data was accessed or created.
- In an authorized Stripe test environment, verify hosted onboarding and expired links, cross-device return, signed webhook retries and capability transitions, restricted accounts and Express dashboard links. Verify real authenticated owner/admin access, parallel requests and workspace isolation with native PostgreSQL. Separately verify platform billing remains independent and existing account/fee/tax settings are unchanged.
- Screenshots render the real setup panel with fixture states. They do not show live Stripe verification.
