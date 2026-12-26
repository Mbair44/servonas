# Android booking push presentation

## Scope

Booking confirmations use the versioned Android channel `servonas-bookings-v1`. The foreground handler requests sound for those notifications and preserves banner and list presentation. Payment notifications retain ordinary handling. iOS foreground behavior is unchanged. The app carries forward a muted or silent legacy default channel when creating the booking channel and leaves existing booking channel settings intact. Android settings and Do Not Disturb remain authoritative.

The booking sender selects the same channel from the notification data. No additional local notification is created. Technician assignment pushes remain a separate feature ticket.

## Acceptance and investigation

The owner confirmed the instrumented foreground banner and audible sound. Expo returned an OK receipt. A previous foreground notification was classified SILENT despite a HIGH channel, nonzero volume and Do Not Disturb off. That failure did not reproduce during the instrumented test. The handler resolved sound, banner and list to true, native completion took approximately 6 ms, and Android started the sound player. The exact cause of the earlier silent delivery remains unknown.

The final non-instrumented release APK was built locally on the integrated PR #1227 configuration and installed on emulator-5554. One synthetic booking push was sent directly to the verified emulator token through an isolated harness. Expo returned an OK receipt. Android recorded the booking channel, HIGH importance, default notification sound, no interception and an interruptive notification. The ringtone player started and completed. The owner confirmed the foreground banner and sound on the final APK. Foreground presentation: PASS.

## Compatibility with PR #1227

The presentation changes apply cleanly to PR #1227. That PR supplies the Android Firebase app configuration and native build configuration. The presentation PR leaves its app configuration and iOS settings untouched. The integrated local release build succeeded with this PR applied to #1227. The local test build used an isolated loopback backend configuration.

## Separate release gates

The local database guard tests reject unauthorized tenant membership and restrict RPC privileges. The account-switching regression reproduces rejection of a previously deactivated token owned by another account. Live tenant registration and account-switch isolation remain unverified and are release gates.

Remediation should use a server-verifiable installation credential and atomic ownership transfer, with device-specific revocation on sign-out. Preserve audit history and prevent token-only claims. Test two isolated accounts and tenants, failed revocation, rotation, concurrent registration, stale notification taps and an independent second device before release. Verify the deployed migration state separately through an authorized environment.

No production data or configuration was changed during these checks.

## Automated checks

The focused push suite passed 50 tests with one skipped. Root, mobile and shared TypeScript checks passed. The broader Jira 171 run had five failures and one skip. The clean-main comparison had six failures and one skip, including the five failures seen here. These existing integration fixture failures remain open. Local PostgreSQL guard and RPC privilege tests passed.
