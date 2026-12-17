# Jira 171 Phase 3C local review

## A. Executive summary

READY FOR PHASE 3C OWNER REVIEW.

Versioned booking taps resolve through current authorization, with rental details and the existing service job screen. Mobile preferences and privacy use the existing settings RPC. Owners and administrators manage manager eligibility in workspace notification settings. Production release validation remains outstanding.

## B. Repository

- Baseline `599a13d6b0d759b4cdc2c8a0f6bf76dc152e6e4a`
- Phase 3A `03c0940de4562682eab8ac37e7fca3517e22f030`
- Phase 3B checkpoint `10fc07e20013d40fb68a367d41b6c07d4bf77391`
- Phase 3C remains uncommitted.
- Branch `codex/jira171-booking-push-foundation` in `/private/tmp/servonas-jira171-foundation`.
- Fetched main advanced to `3220797e4471de81a548539c0516b5c1b79aae46`. PR 1163 changes checkout presentation, its tests and workflow, and Vercel configuration. No overlapping mobile or shared changes were found. No merge was performed. Recheck integration against current main in Phase 4.

## C. Navigation

Phase 3B sends type `booking_confirmed`, version 1, businessId and exactly one of bookingId or serviceJobId. The parser validates UUIDs and discards other fields. No customer or financial data is used for routing.

The root notification response listener and last-response recovery share a serialized handler and persistent response ID deduplication. Existing customer conversation links remain supported. Foreground notifications display without automatic navigation. A signed-out tap saves the destination in secure storage. Login restores it after account binding and fresh workspace and booking authorization. Expired sessions return to login. A different bound account, removed membership, missing booking or canceled booking clears the destination. Network failures offer retry.

The existing workspace preference is updated only after authorization, and tenant queries are cleared on a switch. Rentals open `/rental-notice/[businessId]/[bookingId]`. Service jobs open the existing `/jobs/[businessId]/[jobId]` screen. The resolver checks the booking through the authenticated API before either destination opens.

## D. Screens and settings

The read-only rental screen shows reference, status, customer, schedule, items or packages, delivery and pickup information, and the authoritative total when permitted. Mixed carts use their existing snapshot presentation. Seasonal and manual bookings use the same canonical records.

The workspace selector links to Booking notification settings. New Bookings and Detailed or Private previews read and save existing preferences. Changes display only after the server confirms them. Device registration uses the existing Expo registration API. Owners and administrators configure managers under workspace Settings → Notification preferences → Manager booking alerts.

Loading, unavailable, retry, back and device registration messages are implemented using existing mobile UI components and safe-area containers. No simulator or physical-device screenshots were captured. Small-screen layout and visual acceptance remain unverified.

## E. Authorization

The API verifies the bearer token and workspace, then checks current database role and manager eligibility through the Phase 3B authorization functions. Queries constrain booking and job records to the authorized tenant. Restricted roles receive no total; the booking query selects the total only for a financially authorized role. The rental response is explicitly projected and excludes snapshot prices. Service navigation returns only the job identifier and uses existing job authorization and assigned collection permissions.

Personal settings accept only the two personal fields and always send a null manager override. The web action checks tenant owner or administrator status, excludes platform-only access, and invokes the authenticated RPC, which independently checks actor and target. The SQL regression includes an administrator in a workspace with null owner_user_id and verifies both reads and writes. The mobile API input and RPC argument construction are tested locally. Full authenticated HTTP and web interface integration remain for Phase 4.

## F. Mobile release requirements

The production profile uses the production channel and environment with fingerprint runtime policy. No native dependency, app configuration, channel or binary was changed.

The cached EAS CLI's local fingerprint implementation was run with managed workflow and platform options against an archived checkpoint and this candidate, offline. Both produced iOS `4554768ed8197fe4ca26bbd52975a321e85a274d` and Android `36985600fe4e1b5b117533e2c14a9bf73975faf3`. These values use the local dependency installation and offline environment. They establish local source parity with the checkpoint. The production build ID, installed runtime and production EAS environment were not queried, so the repository release script's full compatibility check remains outstanding.

A backend deployment and compatible OTA are expected if the installed runtime matches. No specific native build requirement was found. If the authorized comparison fails, identify the differing native inputs and obtain owner approval before a build.

Older clients' existing handler ignores booking payloads without a conversation key. They can display the alert without opening the booking. A published OTA may remain unapplied until a later launch. Before activation, establish a supported-client capability gate or a verified minimum adopted version and a safe fallback for older clients.

Android source review covers permission, existing default channel preservation, Expo token registration, response handling, authentication and workspace restoration. An absent default channel is created before requesting permission. Token changes fetch an Expo token before registration. Android native build and physical acceptance remain unverified for Jira 123. iOS device acceptance remains outstanding separately.

## G. Validation

Commands used Node 24.22.3 with locally available dependencies. The installed dependency tree was reused from the existing workspace, with temporary links in this worktree. The original workspace lockfile differs, although the mobile package versions used match this candidate's mobile lock entries. Frozen installation remains a CI gate.

- `./node_modules/.bin/tsc --noEmit --incremental false --pretty false` passed.
- `./node_modules/.bin/tsc -p apps/mobile/tsconfig.json --noEmit --pretty false` passed.
- `node --import tsx --test tests/jira171MobileNavigation.test.ts tests/jira171BookingConfirmation.test.ts tests/jira171BookingPush.test.ts tests/mobileApiAuth.test.ts tests/mobileNavigation.test.ts tests/mobileJobNotes.test.ts tests/mobileJobStatusWorkflow.test.ts tests/mobileNotificationPreferences.test.ts tests/mobilePushWorker.test.ts tests/mobilePushReceipts.test.ts tests/mobilePushRegression.test.ts tests/mobilePushDuplicatePrevention.test.ts tests/mobileInboundPushOutbox.test.ts` passed 66, failed 0, skipped 0.
- `node scripts/test-jira171-pglite.mjs` passed the embedded behavioral, authorization and sequential claim assertions, including 48 dispatch assertions. This does not establish real concurrent transactions.
- `git diff --check` passed.
- Offline fingerprint calculation used the cached EAS CLI `build/fingerprint/cli.js` createFingerprintAsync with managed workflow, debug and each platform. Both checkpoint and candidate matched.

No candidate-specific test failures remain. Initial TypeScript errors from a dynamic query type and stale local dependency links were corrected. No real push requests were made. Native PostgreSQL startup, full migration chain, remote CI, full checkout baseline suite, native builds, simulator and physical device tests were not run. Prior unrelated checkout baseline failures remain outside this scope.

## H. Booking coverage

- Public rental and service checkout retain the Phase 3A confirmation paths, with immediate dispatch scheduling and cron recovery. End-to-end verification remains open.
- Assisted confirmed bookings retain their existing event path.
- Estimate conversion creates a pending manual job through the registered-origin RPC. A later supported confirmation can generate the event. Conversion alone is not confirmation.
- `lib/missedCallRecovery.ts` creates a pending job and sends a booked reply after a customer confirms a time. It does not register a confirmed event. Staff confirmation and origin/lifecycle semantics require Phase 4 review.
- `lib/assistant/tools.ts` creates a scheduled job and describes it as scheduled. It does not create a confirmed event. Review whether the explicit customer confirmation and lifecycle should be reconciled before adding coverage.
- Public estimate acceptance updates the estimate and does not create a confirmed job. Public setup service belongs to rental checkout. No independent public service booking endpoint was identified in the Phase 3B review. Independent quote conversions and other legacy paths require the Phase 4 source inventory and end-to-end matrix. No pending or scheduled job is promoted to confirmed here.

## I. Combined Phase 4 validation

Use `.github/workflows/jira171-phase3b-validation.yml`, a manual workflow preserved and extended with mobile typechecking and the Phase 3C tests. Do not dispatch until authorized.

1. Install from the frozen lockfile. Run root and mobile TypeScript and the targeted tests.
2. Run `scripts/test-jira171-pglite.mjs`, then `scripts/test-jira171-postgres.sh` with PostgreSQL 16. Validate unique confirmation under concurrent transactions, disjoint worker claims, tenant isolation, permission revocation, stale receipts and registration changes. The fixture and assertions are in `scripts/jira171_fixture.sql`, `scripts/jira171_behavioral.sql`, `scripts/jira171_dispatch_fixture.sql`, `scripts/jira171_dispatch_behavioral.sql`, `scripts/jira171_authorization_regression.sql`, and `scripts/jira171_dispatch_concurrency_{setup,assert}.sql`.
3. Run `scripts/test-jira171-full-chain.sh` in disposable CI with Docker and Supabase CLI. Rehearse all migrations and `scripts/jira171_full_chain_assert.sql` without production credentials.
4. Exercise public paid and invoice-later checkout, rental packages and mixed carts, assisted bookings, estimate conversion followed by confirmation, and pending or scheduled exclusions. Test duplicate confirmation, manual creator exclusion, eligible roles and opt-outs. Classify missed-call and assistant paths with the owner.
5. Mock Expo submission and receipts. Verify immediate dispatch and cron recovery share claims, ticket persistence, revocation before retry, registration version protection and historical suppression. Test existing messaging independently.
6. Verify HTTP authorization and financial field absence for owner, admin, enabled manager, staff and cross-tenant requests. Exercise null-owner manager configuration through web and API, including failed saves and self-escalation.
7. Check iOS and Android foreground, background and cold start, login and expiry, workspace switches, duplicate taps, unavailable bookings, settings persistence and existing job and message workflows. Compare the candidate with the installed production iOS runtime using the documented release script in dry-run mode after authorization. Obtain separate Android physical acceptance.

## J. Coordinated release

1. Obtain release approval and validate the full migration chain. Apply approved database migrations with delivery disabled.
2. Deploy the backend, keeping the booking control disabled.
3. Verify the installed runtime against the production environment. Publish a compatible OTA only with authorization if required.
4. Verify navigation, settings, legacy client behavior and adoption. Establish a capability gate or approved minimum supported client strategy before enabling delivery.
5. Obtain explicit activation authorization for all eligible tenants. Set the activation watermark through the approved procedure, with no historical replay.
6. Run approved production acceptance for customer and manual bookings, financial restrictions, deduplication, receipts and existing messaging.
7. For emergency disablement, use the approved control procedure to disable booking delivery, retain receipt reconciliation and investigate outstanding deliveries. Do not promise removal of alerts already delivered.

Owner decisions remain for activation, any necessary native build, older-client rollout strategy and unresolved appointment lifecycle policy. No decision is needed to review this local candidate.

## K. Disposition

READY FOR PHASE 3C OWNER REVIEW.

Production delivery remains disabled by the existing migration default. No production system, unrelated worktree, remote build, push, deployment, production SQL, real notification or OTA was modified or initiated.

## Changed files

- `.github/workflows/jira171-phase3b-validation.yml`
- `app/app/[businessSlug]/settings/notifications/page.tsx`
- `apps/mobile/app/_layout.tsx`
- `apps/mobile/app/index.tsx`
- `apps/mobile/lib/api.ts`
- `apps/mobile/lib/deviceNotifications.ts`
- `lib/mobileApi.ts`
- `packages/shared/src/index.ts`
- `scripts/jira171_authorization_regression.sql`
- `app/api/v1/mobile/businesses/[businessId]/booking-notification-settings/route.ts`
- `app/api/v1/mobile/businesses/[businessId]/booking-notifications/[kind]/[id]/route.ts`
- `app/app/[businessSlug]/settings/notifications/BookingManagerSettings.tsx`
- `app/app/[businessSlug]/settings/notifications/bookingManagerActions.ts`
- `apps/mobile/app/booking-notification.tsx`
- `apps/mobile/app/booking-settings/[businessId].tsx`
- `apps/mobile/app/rental-notice/[businessId]/[bookingId].tsx`
- `apps/mobile/lib/bookingNotification.ts`
- `docs/jira171-phase3c.md`
- `lib/bookingPush/mobileAccess.ts`
- `lib/bookingPush/mobileRentalDetail.ts`
- `lib/bookingPush/mobileSettings.ts`
- `packages/shared/src/bookingNotification.ts`
- `tests/jira171MobileNavigation.test.ts`
