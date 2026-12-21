# SMS persistence and reconciliation

A Twilio SID means the provider accepted the message. A database error after acceptance must never cause another send. A reservation is created before the provider request and is unique by business, source type and source ID. A timeout or lost response leaves the reservation blocked. Signed callbacks can associate the SID with the reservation.

## Recovery

Platform administrators can inspect `GET /api/admin/twilio/reconciliation/{businessId}`. The response lists unresolved reservations. The endpoint requires platform administrator access.

After verifying the tenant and the provider message, use `POST` to the same endpoint with `{"kind":"receipt","id":"…","accountSid":"…"}`. For an unknown SID, include `messageSid` after checking Twilio. The server performs a read-only provider lookup and checks account, destination, body and direction before binding it.

These operations write internal records and require authorization before use. They never call the Twilio send endpoint. The mechanism applies to new send receipts only.

## Release

Apply the migration before releasing the application. Review configured messaging allowances for each paid subscription or entitlement and confirm the canonical Twilio callback URL. Unconfigured paid plans fail billing calculation until an allowance is configured. Pilot and legacy accounts use the existing default accounting configuration when no explicit allowance exists. Monthly billing remains a snapshot with no Stripe charge creation.

The migration is additive. Rollback the application before removing the new functions or table, and retain receipts until all accepted or uncertain messages have been reviewed. Do not replay unresolved sends.
