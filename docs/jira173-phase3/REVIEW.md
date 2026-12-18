# Jira #173 Phase 3 — Owner review

## Baseline and candidate

The verified origin/main baseline is `35f8c18f2663d94f158b5b60d76939db1887521a`. The isolated branch is `codex/jira173-phase3-foundations`. The candidate is the commit containing this report. The delivery copy records its SHA separately.

The Phase 2 baseline was `aa900d5a1358b86d8080f08a5377670913d8d03d`. The intervening merge changed marketing homepage files and associated tests. The mobile sources had no intervening changes. Open PRs #1177 and #1084 were inspected for mobile overlap. No overlap was identified.

## Implementation

Shared palettes, typography, spacing, radius, elevation and touch target tokens live in `apps/mobile/lib/theme.ts`. The theme provider resolves System, Light or Dark, observes system changes and persists the selection in SecureStore. Writes are serialized. The app root owns the provider and its existing single status bar. The status bar follows the resolved appearance. No separate #80 implementation was introduced.

Existing screens and shared components now resolve their styles against the same palette. New reusable controls cover buttons, cards, rows, fields, status indicators, section headings, sheets and confirmation dialogs. Existing screen, header, loading, empty and error components remain in use. Native text scaling remains enabled.

The tab shell uses server-authorized workspaces and experiences. Office tabs are Home, Bookings, Messages, Team and More. Bookings and Team are unavailable until their authorized APIs exist. Field tabs are My Day, Jobs, Messages, Timecards and More. Jobs reuses the existing technician route with a view parameter. More opens the existing workspace and account screen. Office staff without an authorized experience receive no office tabs. The server remains authoritative for all data and mutations.

Workspace changes evict tenant queries, clear relevant booking drafts and reconcile stored experience choices. Tenant query keys include the user and workspace. Account changes clear the query client. Notification destinations are checked against fresh membership data. Booking and customer-message targets survive local session expiry and remain bound to the original account when known. Revoked access is rejected. Existing notification dispatch, financial, inventory, booking, tax, payment and timekeeping logic is unchanged.

## Validation

- Mobile TypeScript passed using the installed TypeScript compiler.
- 45 focused tests passed across foundations, navigation, booking links, keyboard behavior, mobile authentication, notification preferences, conversation access and financial authorization.
- Focused ESLint completed with zero errors and 15 warnings. Existing warnings remain in legacy screens, primarily hook dependencies and accessibility checks.
- Tests cover appearance persistence and system resolution, role mapping, rejection of unauthorized destinations, tenant cache eviction, account separation and notification contracts. Existing regression tests cover financial permission boundaries.
- Local Chrome rendered the browser adapter for the actual shared components. The before image loads the baseline shared UI. The after images use the candidate components. These are browser previews with synthetic data, and do not establish native layout acceptance.
- Simulator validation was unavailable because the host lacks the Xcode simulator utility. Physical device acceptance was not performed.

## Screenshots

- [Before, light](screenshots/before-light-390.png)
- [After, light](screenshots/after-light-390.png)
- [After, dark](screenshots/after-dark-390.png)
- [After, small screen and enlarged text](screenshots/after-dark-320-large.png)

The browser adapter approximates native styles and font scaling. Verify real Dynamic Type, safe areas, keyboard behavior and native modal presentation on devices.

## Runtime compatibility

EAS production iOS store build `d4234013-7c41-4015-82af-d82350c2ddf3`, version 0.1.0 build 11, has fingerprint `4554768ed8197fe4ca26bbd52975a321e85a274d`. EAS records a successful submission of that build. The active production iOS update reports the same runtime and fingerprint. The locally generated production-profile candidate fingerprint matches exactly. This supports OTA compatibility with that submitted build. App Store availability and installation on individual devices were not independently verified.

The Android candidate fingerprint is `36985600fe4e1b5b117533e2c14a9bf73975faf3`. EAS returned no finished production Android build. Android compatibility is unverified pending a comparable distributed build. No build or update was initiated.

## Deferred work

Full dashboards, widget ordering and persistence, booking search and calendar, workforce directory, and individual screen redesigns remain deferred. Tickets #80, #92 and #93 retain separate ownership. Jira #3 remains excluded.

Recommended Phase 4 is the authorized owner dashboard and technician My Day presentation, with separate contracts for any new list or widget persistence APIs. Retain existing permission boundaries and validate navigation on devices.

## Recommendation

GO for owner review of the local candidate. NO-GO for publication until Matthew approves and native acceptance is completed. Android release compatibility remains unverified.

## Changed files

- `apps/mobile/app/(office)/bookings/[businessId]/new.tsx`
- `apps/mobile/app/(office)/messages/[businessId].tsx`
- `apps/mobile/app/(office)/office/[businessId].tsx`
- `apps/mobile/app/(protected)/jobs/[businessId]/[jobId].tsx`
- `apps/mobile/app/(technician)/technician/[businessId].tsx`
- `apps/mobile/app/(technician)/timecards/[businessId].tsx`
- `apps/mobile/app/_layout.tsx`
- `apps/mobile/app/booking-notification.tsx`
- `apps/mobile/app/booking-settings/[businessId].tsx`
- `apps/mobile/app/index.tsx`
- `apps/mobile/app/message-notification.tsx`
- `apps/mobile/app/rental-notice/[businessId]/[bookingId].tsx`
- `apps/mobile/components/booking-details.tsx`
- `apps/mobile/components/foundation-ui.tsx`
- `apps/mobile/components/mobile-navigation.tsx`
- `apps/mobile/components/mobile-tab-bar.tsx`
- `apps/mobile/components/mobile-ui.tsx`
- `apps/mobile/components/rental-manifest.tsx`
- `apps/mobile/components/theme-provider.tsx`
- `apps/mobile/lib/appearanceStore.ts`
- `apps/mobile/lib/destinations.ts`
- `apps/mobile/lib/messageNotification.ts`
- `apps/mobile/lib/messageTarget.ts`
- `apps/mobile/lib/theme.ts`
- `docs/jira173-phase3/REVIEW.md`
- `docs/jira173-phase3/native-preview.tsx`
- `docs/jira173-phase3/preview.tsx`
- `docs/jira173-phase3/render.mjs`
- `docs/jira173-phase3/screenshots/after-dark-320-large.png`
- `docs/jira173-phase3/screenshots/after-dark-390.png`
- `docs/jira173-phase3/screenshots/after-light-390.png`
- `docs/jira173-phase3/screenshots/before-light-390.png`
- `docs/jira173-phase3/secure-preview.ts`
- `tests/mobileFoundations.test.ts`
