# Controlled device and SMS preparation

No provider submissions are authorized or were made. Use the approved Stripe test account ending `k1V4SN` and a dedicated isolated synthetic tenant.

## Details needed from Matthew

* Installed Servonas iOS version, build number, update channel and update ID if shown. Confirm whether the phone has a compatible development client or a store/TestFlight build.
* The synthetic test user to sign in as and confirmation that the personal iPhone will register its Expo installation in that isolated workspace. Do not paste an Expo token into chat.
* The exact personal test number, provisioned through the approved secure local mechanism. Confirm the last four digits only in the review record. Record explicit marketing consent and verify no opt-out. Do not include the full number in Git.
* Separate explicit authorization for one push and one SMS, the approved test sender and time window, and a reachable HTTPS test link origin. If no approved origin or sender exists, leave delivery disabled.

## Native build decision

The candidate's locally generated iOS fingerprint is
`4554768ed8197fe4ca26bbd52975a321e85a274d`. It matches the previously
recorded #173 Build 11 runtime. This is a local fingerprint comparison.
The installed phone's build and current JavaScript update have not been
verified. #183 changes are JavaScript and shared contracts. A compatible
development client can load the candidate from Metro against an isolated
API. An installed store/TestFlight binary needs compatible candidate JS,
which would require a separately approved update or build. No OTA was sent.

Coordinate #173 screen/navigation and #127 financial authorization before
selecting a combined candidate. Recompute the fingerprint for that exact
candidate and environment. A changed native fingerprint requires a new
binary. A matching fingerprint alone does not establish API compatibility.
No EAS build or Vercel preview is needed for this investigation.

## Controlled test after separate authorization

1. Isolate the test database, API and synthetic workspace. Confirm only the approved device and phone are eligible. Register the device under the current authorized owner/admin and verify role and privacy settings.
2. Verify the scoped Twilio sender and explicit marketing consent. Use an approved HTTPS test origin for the recovery link. Keep the delivery gates disabled until the approved window.
3. Enable delivery only in the isolated environment. Create one synthetic definitive failure through the approved Stripe test account. Verify one Expo submission and one Twilio submission. Record provider acceptance and actual device/handset receipt separately.
4. Replay the same signed event and run concurrent workers. Verify no second submission. Run a separate missing-consent/opt-out fixture with a stubbed provider and verify zero Twilio calls. Never retry an uncertain submission automatically.
5. Test foreground, background and cold-start navigation to the correct booking. Verify tenant switching and revoked-role denial. Disable delivery, remove synthetic registrations and discard the test database after recording redacted results.

## Installed iPhone diagnostics supplied by Matthew

App version 0.1.0, native build unknown, production channel, OTA bundle
`01a29f3f-938e-7e8d-ba27-f0ec28a184bb`. The installed runtime
`4554768ed8197fe4ca26bbd52975a321e85a274d` exactly matches a freshly
generated local iOS fingerprint for candidate `a8aa4a15`. The local
command used the installed fingerprint CLI with dotenv disabled.

This supports native runtime compatibility for this candidate. The installed
OTA's JavaScript and API origin have not been verified against #183. The
production-channel app must not be used to register a synthetic device or
exercise financial APIs against production. No OTA, build or delivery was
initiated. A compatible development client can use Metro and an isolated API.
If the installed app only supports its production-channel bundle, native
candidate acceptance remains pending an approved isolated distribution path.

For controlled delivery, first verify the isolated API origin and synthetic
workspace on the device. Register only there. Obtain explicit approval for
one Expo push and one Twilio SMS, including the sender and time window.
Provision the recipient securely and record explicit marketing consent.
Check foreground, background and cold-start booking navigation, financial
role restrictions, paid-state clearance and replay suppression. Disable
delivery after the test. If isolated registration is unavailable, stop and
select an approved test distribution approach before sending.
