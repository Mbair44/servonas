# Jira 173 Phase 6D.2 — owner review

## Scope and dependencies

The candidate is based on main at `ed0d47def56d3b95b7add1decd07c72aafc37f0d`. The approved Phase 6D.1 patch was applied to a clean checkout. The existing mobile redesign remains in place. Phase 6C remains deferred.

Android push, SMS invitation links and other mobile enhancements are deferred. Android notification registration, prompts, foreground display and notification-driven navigation are disabled for this release. iOS notification behavior is unchanged. Android notification permission is excluded from the merged manifest. No push account-handoff migration is included.

The backend requires migration `20261222133752_mobile_punch_location.sql` and the matching web/API code. It adds a location-aware canonical punch RPC, retains the existing clock RPC signatures, and enforces membership and the existing location policy. No new payroll formula or rounding rule is introduced. Review the deployed migration ledger and grants in staging before requesting a production rollout. The API and migration must be available before the new app is used. The old app cannot clock in or out when the business requires GPS and it cannot supply a location.

Location is requested on demand for required punches only. The client sends a current foreground fix with accuracy and timestamp. The database validates freshness and coordinates, stores the fix on the punch event, serializes writes and reuses request IDs for retries. No background location permission or continuous tracking is added. The owner timecards view displays recorded locations and workforce status subject to existing permissions.

## Local verification

- Mobile and web TypeScript checks passed.
- 71 targeted tests passed covering authentication, workspace projection, technician navigation, timekeeping, timecards, invitations, messaging access and calculations.
- The disposable PostgreSQL fixture passed location validation, retry, duplicate-shift, duration and cross-tenant checks. No production SQL was executed.
- The previous Phase 6D.1 emulator acceptance used an isolated fixture. Production invitation delivery, device installation and push delivery still require owner-approved verification.

## Native runtime

The app uses Expo fingerprint runtime policy. Local platform-specific SHA-1 fingerprints from `expo/fingerprint` with the committed configuration and no local Firebase file were

| Platform | Local fingerprint |
| --- | --- |
| Android | `4734f7c893b0043c634ae815ad705a656af34217` |
| iOS | `db36da81e4c3536205c85448207e72720f8e8176` |

With the existing local Android Firebase file supplied for comparison, Android was `7be95ef0df4b9f47382b39a2370570c8e15d69c7` and iOS was unchanged. The Firebase project and production environment have not been independently verified. Recompute the fingerprints with the actual EAS production file and environment before signing and compare the resolved runtime with the resulting build metadata. These hashes are local measurements and do not establish the runtime of an existing installed binary.

Both platforms add the native `expo-location` module and permission configuration. Android needs a new signed binary. iOS needs a new TestFlight binary for this native GPS integration. An existing binary without the module cannot gain it through an OTA update. No iOS build or OTA is authorized here.

## Production onboarding audit and owner steps

1. In the production web workspace open Workforce → Employees. Choose Add employee, enter the employee's name and exact email, and select the Technician workforce role. Under Advanced details set Employee type to Technician if needed.
2. Select Invite this employee to the workspace, request technician capability, and leave Workspace role at Staff. Save only after invitation approval. For an existing employee, use Invite employee with the matching email and technician capability selected.
3. Confirm delivery or use the pending invitation's secure link through an approved private channel. The server creates an invitation and uses the configured `NEXT_PUBLIC_SITE_URL` for the invite callback and acceptance link. Production defaults to `https://servonas.com`; verify the deployed setting is HTTPS and the Supabase Auth redirect allowlist and email template support the callback.
4. The employee opens the invitation, establishes credentials or signs in with the invited email, and accepts. The acceptance RPC links the employee, creates the Staff membership and technician profile when requested. Verify the profile is active and assignable, and assign the employee's jobs.
5. The employee signs into Android with those credentials. The app selects the technician experience when eligible and launches My Day. Verify assigned jobs and timekeeping. Staff must not receive financial or employee-management access. Verify messaging restrictions with the actual employee account and approved test data.

The code path was reviewed locally. Production email delivery, deployed Auth settings, the employee's account, live permissions and actual device sign-in remain unverified. No invitation was sent.

## Android release checklist

1. In Play Console confirm the developer account and app registration for `com.servonas.mobile`. If absent, create the app and complete required account/app setup. Check existing package ownership and version codes first.
2. Confirm Play App Signing and the upload key. Use the authorized existing EAS Android credentials or provision them securely after approval. Keep private keys out of the repository. Register the Play signing certificate with providers that require it.
3. Firebase and FCM credentials are not required for this release because Android push is disabled. Keep notification features disabled in the Android artifact.
4. Verify production EAS variables `EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` point to the intended production services. Confirm channel `production`, environment `production`, current Play target API requirements and a fresh version code. The `play-internal` profile produces a store-distribution AAB. No build has been started.
5. In Play Console complete required app content, privacy policy, data safety, content rating and permission declarations as applicable. Disclose foreground precise location used for time punches, retention and access, and notification use. Review all SDK data collection. The app blocks background location and location foreground services.
6. After separate release approval, build the signed AAB, then open Test and release → Testing → Internal testing, create a release, upload the AAB, review and roll out to internal testing. Add the employee's Google account under Testers, save the list and copy the opt-in link. The employee opts in with that account and installs from the Play link. Availability may take time.
7. If Play setup is delayed, after approval use the `apk-internal` EAS profile for a signed APK with the same production environment and channel. Distribute through an access-controlled, expiring link to the named employee. Verify the artifact checksum and signing certificate over a separate trusted channel. Android may require permission to install from the chosen source. A Play-installed copy may use a different signing key, so an APK may not update it in place. Verify data implications before any uninstall. Revoke the link afterward.

## Physical Android acceptance

- Install from the approved source, sign in as the employee and verify the correct workspace and automatic My Day launch.
- Check assigned jobs and denied access to financial, other-employee and unauthorized messaging data.
- With approved isolated test data where available, deny location once and confirm the retry/settings guidance. Grant while-in-use precise location and clock in at the actual location.
- Restart the app and verify the active shift persists. Clock out, verify the refreshed status and timecard duration, daily and weekly totals. Check retries do not duplicate shifts.
- Have the owner verify the timecard and recorded GPS in the authorized web view. Confirm push permission, registration and delivery of an authorized test notification.
- If isolated production-equivalent testing is unavailable, do not create artificial production payroll records. Obtain owner approval for a genuine work punch and reconcile it with the employee.

## Decision

Ready for owner code review. Employee rollout remains NO-GO until the owner approves merge and release, verifies production migration and environment configuration, completes signing and Play enrollment, and passes physical acceptance. No deployment, signed build, upload, invitation or Jira closure was performed.

References

- [Expo file environment variables](https://docs.expo.dev/eas/environment-variables/faq/)
- [Expo FCM v1 credentials](https://docs.expo.dev/push-notifications/fcm-credentials/)
- [Google Play internal testing](https://support.google.com/googleplay/android-developer/answer/9845334)
- [Google Play app signing](https://support.google.com/googleplay/android-developer/answer/9842756)
- [Google Play target API policy](https://support.google.com/googleplay/android-developer/answer/11926878)
- [Vercel Git deployment configuration](https://vercel.com/docs/project-configuration/git-configuration)
