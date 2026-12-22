# Phase E.2 billing email acceptance

## Result

**NO-GO for production.** Real Resend acceptance and inbox delivery are blocked. The isolated environment has no Resend API key, sender, test mode, test recipient or notification cutoff configured. No external email was sent and no production configuration was changed.

The application candidate remains `add7720ada9975877208df5ef5ef49f9a209957b` in [draft PR #1223](https://github.com/Mbair44/servonas/pull/1223). The Phase E.1 application and financial evidence remains in [the E.1 report](p0-phase-e1-acceptance.md).

## Evidence

- The billing sender is `lib/pricing/billingNotifications.ts`. Test mode redirects every recipient to `SERVONAS_BILLING_NOTIFICATION_TEST_RECIPIENT`. The outbox has a unique event key and uses a leased claim and a stable Resend idempotency key.
- A local signed replay of each of the two already-applied sandbox checkout events returned HTTP 200 with `duplicate=true` twice. Neither workspace gained an outbox notice. The original E.1 checkouts applied automatically before these deliberate duplicate tests.
- A capture-only transport exercised all 12 notification kinds. A thrown error, HTTP 503 and HTTP 429 produced three failures; retry reused the same keys and an immediate repeat sent nothing. This is simulated transport evidence, not Resend delivery.
- Serial PGlite tests used the exact extracted migration functions with a minimal schema. Repeated trial transitions and reminder scans produced one notice per logical event. After cancellation, one obsolete trial reminder was still claimable. This is not a native PostgreSQL concurrency test.
- An injected outbox insert failure rolled back the subscription update in the serial test. Because the reconciliation RPC updates entitlement and subscription in one transaction, an outbox failure can also prevent entitlement activation. The trigger runs even when email delivery is disabled.
- The sender treats HTTP success as sent and does not retain the Resend message ID or delivery events. No billing-specific Resend event receiver was found. API acceptance, mail-server delivery and inbox receipt require separate evidence.
- Focused subscription, fee and booking-notification regressions passed, along with web and mobile TypeScript. Booking communication code and Copper State Bounce configuration were unchanged.

## Owner setup for real delivery

1. In Resend, inspect the existing verified transactional domain and confirm its authorization for the intended sender. If none is eligible, obtain approval for a separate test domain and its verification records. Do not alter Copper State Bounce's sender or DNS. See [verified domains](https://resend.com/docs/dashboard/domains/introduction).
2. Create a dedicated sending-access key restricted to that domain. Store it securely in the isolated local environment as `RESEND_API_KEY`. Set `EMAIL_FROM` to the approved verified sender and `SERVONAS_BILLING_NOTIFICATION_TEST_RECIPIENT` to an inbox Matthew controls and authorizes. Never paste keys into chat or commit environment files. See [API key permissions](https://resend.com/docs/dashboard/api-keys/permissions).
3. Use only the disposable Supabase database and pinned Stripe sandbox. Set `SERVONAS_BILLING_NOTIFICATION_MODE=test`, a fresh UTC `SERVONAS_BILLING_NOTIFICATIONS_SINCE`, and then `SERVONAS_BILLING_NOTIFICATIONS_ENABLED=true` in the isolated process. Verify the target database, recipient and queue before invoking only the billing worker. Do not enable the production cron or other notification senders.
4. After the blockers below are corrected, enqueue synthetic lifecycle events and record the provider message IDs from the isolated response. Check Resend's `email.sent`, `email.delivered`, bounce and failure events and have the inbox owner confirm receipt. Delivery to a mail server does not prove inbox placement. Use [Resend event types](https://resend.com/docs/webhooks/event-types) and [test addresses](https://resend.com/docs/knowledge-base/what-email-addresses-to-use-for-testing) for simulated failures only.
5. Verify retries, duplicate signed Stripe events, obsolete reminder cancellation and no booking-email changes. Disable the isolated worker afterward. Do not change live email or Stripe settings.

## Required corrections before release

1. Suppress obsolete trial, grace and complimentary reminders at claim or dispatch time using the current authoritative state. The current claim function selects pending rows without checking whether the reminder still applies.
2. Prevent notification enqueue failures from aborting entitlement reconciliation, with a durable recovery/alerting path for missed notices. Preserve transactional billing integrity and test failure injection against the full native schema.
3. Retain provider message IDs and verified delivery outcomes if delivery status is required in the product. Define retry and reconciliation behavior for ambiguous provider responses and expired idempotency windows.
4. Review the shared `RESEND_API_KEY` and `EMAIL_FROM` variables before any live change. They are also used by existing booking communications. If billing requires different credentials or sender, introduce separately scoped billing configuration in a reviewed candidate.

These corrections change the validated application or migration behavior. Preserve the current candidate and obtain approval for a separate correction and targeted validation.
