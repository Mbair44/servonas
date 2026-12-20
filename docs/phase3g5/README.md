# Phase 3G.5 — Dashboard readiness and subscription management

## Scope and behavior
The dashboard uses selected setup goals and authoritative workspace configuration. Opening a settings page never completes a task. Deferred tasks are excluded from the suggestion count; owners and admins can dismiss or resume the checklist. Existing workspaces are not redirected into setup.

Starter usage reads the existing manual booking ledger and billing-cycle function. Reservations are shown separately from consumed bookings. Notices appear at 8, 9 and 10; the existing server-side allowance remains authoritative. Editing and rescheduling do not claim another booking.

Subscription checkout requires explicit owner/admin confirmation, verifies the configured monthly price and workspace billing customer, and uses a serialized reservation and provider idempotency keys. A checkout return alone grants no access. The subscription webhook reconciles provider state, and the activation function only promotes an eligible self-service Starter workspace with a matching checkout. Existing paid subscriptions use existing billing management. Stripe Connect is independent.

## Migration
Apply only after separate production authorization, following the existing migration chain through Phase 3G.4B:
- `20261220090000_phase3g_dashboard_readiness.sql`

Adds checklist dismissal, versioned payment disclosure acknowledgments, and protected subscription checkout reservations. Replaces the canonical allowance function to fail closed when a metered workspace lacks a stable cycle anchor. Adds service-only subscription activation functions. No backfill, destructive cleanup, or production execution is included.

## Configuration and policy
The existing subscription billing gate and configured Growth/Scale Stripe price IDs must be enabled and match active canonical price mappings. The subscription webhook must receive checkout, subscription and invoice events, with its signing secret configured. Existing trial terms, cancellation at period end, proration, and payment-failure grace behavior are preserved. Platform transaction fees remain separate from subscription billing. No merchant Stripe Connect account is required. Existing pricing and transaction fee collection gates remain unchanged.

Acknowledgments record the disclosed version per workspace. A material disclosure change requires updating the server acknowledgment version and corresponding UI together. No automatic payment authorization is introduced.

## Validation boundaries
Focused TypeScript tests cover thresholds, checkout reuse and ownership, subscription events and existing Connect behavior. The embedded PostgreSQL rehearsal exercises the exact migration against a reduced schema and checks permissions, cycle allowance, checkout reservations and activation. This single-session rehearsal does not establish native concurrent transaction behavior. Real authentication, native PostgreSQL concurrency and Stripe test-mode lifecycle acceptance remain Phase 3G.7 gates. Existing legacy workspaces and Copper State Bounce are not modified.

Screenshots use isolated local fixtures. They illustrate UI states, not actual provider checkout or successful live payment.
