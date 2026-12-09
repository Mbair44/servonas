# Jira #82 Phase 3B — Expo receipt reconciliation

This change adds a tenant-scoped, leased receipt processor for ticket IDs already stored in `inbound_message_push_outbox.provider_outcome.ticket_id`.

## Safety model

- Receipt polling claims only `delivered` rows with a ticket ID, using `FOR UPDATE SKIP LOCKED` and a five-minute receipt lease.
- Receipt polling never calls the send endpoint and never changes a notification back to a resendable state.
- Confirmed `DeviceNotRegistered` receipts deactivate only the matching tenant-scoped registration. Provider credential failures never deactivate registrations.
- Missing, delayed, malformed, throttled, or transport-failed receipts remain `uncertain` and are retried only within the bounded receipt-attempt window. Exhaustion records `receipt_retry_exhausted` without replaying the notification.
- Existing outbox history, including uncertain and retry-exhausted rows, is untouched.

## Migration and infrastructure gate

`20261208000300_mobile_push_receipt_reconciliation.sql` is an additive proposal and has not been applied. Production migration-ledger reconciliation is required before application. The repository contains historical/manual SQL outside the standard migration ledger, so a production operator must verify the installed foundation and idempotency functions before applying this migration.

The receipt route is intentionally not added to shared `vercel.json`: the repository is linked to multiple Vercel projects. After the intended production project is confirmed, register only `/api/cron/mobile-inbound-push-receipts` on the `servonas` production project with the existing cron authorization secret. Do not register it on preview, issue, release, or worktree projects.
