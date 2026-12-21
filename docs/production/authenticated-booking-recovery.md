# Authenticated booking communication recovery

The workspace endpoint is
`/api/workspace/{businessSlug}/bookings/{bookingId}/communication-recovery`.

GET returns a private, non-cached preview. A signed-in workspace owner,
admin or manager can access it. Platform-wide access alone does not qualify.
The preview contains communication decisions without contact details.

POST requires the same authenticated workspace access, a matching Origin
header, JSON, and explicit confirmation of the booking ID. Select only the
channels shown as eligible in the latest preview.

```json
{
  "action": "send",
  "confirmBookingId": "<booking UUID>",
  "kinds": ["customer_email", "business_email", "receipt", "sms"]
}
```

The server reloads booking and job ownership, event history, and current SMS
consent before dispatch. Any existing event requires review, including failed
and queued events. A changed selection is rejected before dispatch. Existing
communication claims and the receipt unique index protect concurrent sends.
The response reports service outcomes. Check provider and event status for
delivery confirmation, especially after an interrupted request.

Sending is disabled unless `BOOKING_COMMUNICATION_RECOVERY_ENABLED=true`.
Enable it only after the reviewed PR has been merged, production readiness has
been verified, and the receipt deduplication index is unique, valid and ready.
Verify live email and tenant SMS configuration before enabling. The endpoint
never initializes payment or booking workflows.

For Copper State Bounce, confirm the tenant and booking corresponding to
job 158 and booking 188 using GET. Obtain approval for the eligible channels
before POST. No production actions are part of this implementation.
