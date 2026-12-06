# P0 Bug #7 — duplicate push investigation

## Finding

The duplicate is created in backend fan-out, before native presentation. Older
app versions can leave multiple active `mobile_device_registrations` rows for
one physical installation because those rows have no `installation_id`. The
original enqueue function selected every active row, creating one outbox intent
per stale token. Expo then correctly accepted each submission, so the device
could display the same incoming SMS more than once.

Immediate `after()` dispatch and cron are a concurrency amplifier, not the
duplicate source: both call the same leased claim function, and the submission
ownership RPC permits only one caller to cross the Expo boundary. Twilio replay
is also not the source because the provider message id and outbox unique key are
replay-safe.

The native app has one `setNotificationHandler` and one foreground presentation
policy. The response listener only navigates after a user taps; it does not
present another notification.

## Evidence in this checkout

- Twilio retries are deduplicated by `process_inbound_sms` and the
  `customer_messages(provider, provider_message_id)` upsert.
- Notification intent creation is replay-safe with the unique
  `(business_id, message_id, device_registration_id)` key.
- `20261204000100_mobile_push_installation_delivery_guard.sql` excludes active
  registrations without an installation identity from both enqueue and recent
  reconciliation, while retaining the rows for audit/recovery.
- The worker records submission ownership before calling Expo. Unknown Expo
  outcomes become `uncertain`, so a timeout is not resent as a guessed retry.
- `vercel.json` schedules the worker every five minutes. That is an inherent
  latency floor for a message that arrives just after a run.
- `mobile_push.*` telemetry correlates the hashed message trace through claim,
  submission start, accepted, uncertain, and lost-ownership events without
  body, phone, Twilio SID, or customer identifiers.

## Verification and deployment

The focused tests pass 16/16, including stale-registration filtering, idempotent
intent creation, worker submission ownership, provider uncertainty handling,
the immediate/cron race, duplicate webhook delivery, lease expiry, duplicate
registrations, multiple recipients, client presentation, and the five-minute
latency guard.

This checkout contains both the prior fix and the follow-up migration, but no
production Supabase migration ledger or delivery logs were available locally;
production application of those migrations and the live registration/outbox
counts must be verified before acceptance. No deployment was performed.

The backend migration and the backend worker code require a backend deployment
and production migration. The installation-ID registration code requires a
native build or an OTA update that is compatible with the installed native
runtime; TestFlight Build 4 must be confirmed to contain it. The five-minute
latency requires a cron configuration/deployment change or a separately
authorized worker trigger; it is not fixed by an EAS update.
