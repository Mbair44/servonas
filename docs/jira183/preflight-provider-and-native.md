# Controlled provider and native acceptance

No real push or SMS has been sent during preflight. Matthew must separately approve the exact device, phone, sender, test window and number of messages before any submission. Do not put tokens, phone numbers, credentials or secure links in Git or test logs.

## Provider rehearsal

1. Use an isolated disposable Supabase database containing only synthetic records. Verify the Stripe launcher against the approved test account ending k1V4SN using the read-only verification in [the sandbox runbook](stripe-sandbox-runbook.md). Keep production credentials and connections absent.
2. For push, register the approved physical device to a synthetic owner or administrator in that database. Verify current workspace membership, device ownership and privacy preference. For SMS, provision the approved test phone as the synthetic customer and record explicit marketing consent evidence. Check opt-out and tenant Twilio sender configuration. Real Twilio test credentials do not deliver messages.
3. Keep both delivery gates inactive during preparation. Run `bash scripts/test-jira183-notifications-postgres.sh` for stubbed provider, role, consent, replay and concurrent claim checks. Verify missing consent and opt-out result in zero Twilio submissions. Do not enable delivery in a shared database.
4. After separate approval only, isolate a single eligible synthetic incident and device/phone. Provision scoped provider credentials through the approved secret mechanism. The delivery worker requires the database activation timestamp and `JIRA183_FAILURE_DELIVERY_MODE=live`. SMS also requires `SMS_DELIVERY_MODE=live` and an approved HTTPS site origin for its secure link. Do not create a public tunnel or use a production origin without approval. Confirm the approved environment has no other pending deliveries.
5. Process the synthetic failure once, record provider acceptance and device/handset receipt separately, then replay the same signed event and run the worker concurrently. Verify one submission per eligible channel, no sensitive decline details in SMS, and no duplicate messages. Repeat with missing consent and opt-out and confirm no SMS provider call. Do not resend uncertain outcomes.
6. Disable delivery gates, revoke test device registration as appropriate, and dispose of the local database. Record only redacted evidence. Expo acceptance is not proof of device delivery.

## Native owner checklist

1. Record platform, installed build version, runtime version, update channel and candidate SHA. Confirm the installed client actually contains the candidate JavaScript. The existing store build cannot be assumed to include the new notification type or screens.
2. Prefer an existing compatible development client with Metro and an isolated local API. A physical iOS or Android device needs a reachable approved API and the correct Expo project. The app uses fingerprint runtime versions. A mismatched native runtime needs a separately approved build. Do not trigger EAS or OTA automatically.
3. Sign in as synthetic owner and admin. Open Financial Dashboard → Payment failures. Compare balance, booking, reason and timestamp with web. Confirm uncertain collections are listed separately.
4. Open the booking and verify the completed job stays completed. Verify Paid on job and booking after an authorized synthetic Stripe test payment, zero balance, no active warning and preserved history.
5. With separately approved push delivery, test foreground, background and cold start on each platform. Verify correct workspace and booking, privacy mode and no second notification on replay.
6. Switch workspace, revoke administrator access, and sign in as manager and technician. Verify financial details and deep links are denied, stale screens clear on background and access is rechecked on return. Record observed results without tokens.
7. Coordinate dashboard placement and screen ownership with #173 and financial authorization with #127. Device acceptance and real provider receipt remain open until observed.
