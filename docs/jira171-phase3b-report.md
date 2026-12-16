# Jira 171 Phase 3B review

## A. Executive summary

Local implementation is complete for the supported confirmation paths described below. Booking delivery remains disabled. Recipient authorization, preferences, privacy, durable installation delivery and receipt recovery are implemented. Native concurrency, full-chain migration and full application integration validation remain release blockers.

## B. Repository

- Baseline `599a13d6b0d759b4cdc2c8a0f6bf76dc152e6e4a`
- Phase 3A checkpoint `03c0940de4562682eab8ac37e7fca3517e22f030`
- Branch `codex/jira171-booking-push-foundation`
- Worktree `/private/tmp/servonas-jira171-foundation`
- Phase 3B is uncommitted. The fetched main matched the baseline. No merge or conflict resolution was needed.
- Changed files are listed below.

## C. Recipient matrix

| Case | Expected | Validation |
| --- | --- | --- |
| Owner with or without employee | Enabled, financial | Embedded SQL |
| Tenant administrator | Enabled, financial | Embedded SQL |
| Manager by default | Excluded | Embedded SQL |
| Explicitly enabled manager | Eligible, no financial access | Embedded SQL |
| Technician, office staff, platform-only user | Excluded | Embedded SQL |
| Removed, pending, inactive or banned user | Excluded | Membership absence, inactive employee and banned account checks in embedded SQL |
| Manual creator | Excluded | Embedded SQL |
| Other eligible recipient of manual booking | Included | Embedded SQL |
| Explicit opt-out | Excluded | Embedded SQL |
| Separate workspace preferences | Independent | Embedded SQL |
| Privacy mode | Generic body | SQL and formatter tests |
| Assigned collection permission | Does not grant financial access | Tenant-role policy and restricted formatter tests |
| Financial authority revoked | No financial access on next policy check | Embedded SQL |

The membership table represents accepted access through row presence. Pending invitations do not create membership rows. The database checks account bans and deletion, and excludes inactive employee records. Full authentication integration remains unverified.

## D. Examples

See the fictional examples and navigation contract in the Phase 3B implementation notes. The restricted formatter omits the total entirely. Privacy mode also omits customer and item details.

## E. Delivery

The confirmation event is the source identity. The database uniquely identifies a delivery by event and installation. The current registration and its update timestamp are checked before submission. The latest active registration for an installation in a workspace wins. Claims and submission tokens protect workers. Expired pre-submission leases are recoverable. Ambiguous submissions are quarantined to reduce duplicate risk. Rate limits have bounded retries. Existing cron recovery runs after messaging, with bounded booking batches. Receipt processing may continue during emergency disablement.

## F. Expo remediation

The shared adapter accepts both single and array ticket shapes and requires a ticket ID for acceptance. Incoming-message completion stores `ticket_id` and `device_registration_updated_at` in the existing provider outcome. The existing receipt claim already selects delivered rows with a ticket ID. Its completion RPC guards invalid-device deactivation with the captured timestamp. DeviceNotRegistered remains an invalid-device result. InvalidCredentials does not deactivate a token. Mocked adapter and worker tests passed. Production impact was not measured.

## G. Migration

The new forward migration follows the unchanged Phase 3A migration. It adds workspace settings, delivery records, unique and tenant foreign keys, RLS, restricted worker functions, authenticated settings functions and an activation-boundary trigger. Employee New Bookings preferences remain authoritative. The fallback value applies only without an employee record. The migration also wraps assisted creation atomically to cover zero-total confirmations. No historical migration was edited.

## H. Validation

- Node 24 targeted push tests: 28 passed, 0 failed, 0 skipped.
- TypeScript `tsc --noEmit --incremental false`: passed.
- Embedded PostgreSQL: Phase 3A 21 assertions, Phase 3B 48 assertions, plus sequential claim/recovery checks passed.
- Selected booking, payment, tax and mixed-checkout suite: 72 passed, 21 failed, 2 skipped. The checkpoint produced the same 21 failures by test name. No candidate-specific failures remained in this selection.
- Native PostgreSQL harness failed at initdb with shmget “No space left on device”. Read-only IPC inspection was restricted. Docker access was denied. No unrelated processes, databases or containers were removed.
- Native concurrent sessions, the full Supabase migration chain and full application confirmation integration were not executed. The manually triggered CI workflow and disposable harnesses are prepared. Native concurrency is not established by the embedded sequential check.

## I. Confirmation coverage

- Customer rental and mixed checkout use the registered confirmation foundation.
- Public setup service is part of rental checkout. No independent public service booking creation endpoint was identified in the inspected routes. Public estimate acceptance updates the estimate and does not create a confirmed job.
- The supported estimate-to-job conversion creates a pending manual job. New conversions now record the actor through the shared job creation RPC. Subsequent confirmation records the event. Existing jobs are not backfilled.
- Assisted web and mobile rental creation now capture the origin in the creation transaction. This also covers the web zero-total path, which can confirm during creation. Paid confirmations use the existing confirmation workflow.
- Office and mobile service-job creation and status changes use the shared workflow. Other direct job inserts such as missed-call recovery and assistant appointments have separate pending or scheduled states. Universal coverage is not established.

## J. Phase 3C

Use the versioned booking payload to restore authentication, select the authorized workspace and open the appropriate rental or service details. Deduplicate foreground, background and cold-start handling. Show an unavailable state when authorization has changed. Reuse New Bookings settings and add authorized privacy and manager controls. Validate Android channels, tap handling and EAS fingerprint runtime compatibility. The current mobile handler ignores unknown booking navigation data. No Phase 3C changes or releases were made.

## K. Disposition

**BLOCKED — TECHNICAL REMEDIATION REQUIRED.** Native PostgreSQL concurrency, full migration-chain and end-to-end confirmation validation remain outstanding. Production delivery remains disabled. No push, PR, deployment, production SQL, real notification, OTA or native build was performed.

## Changed files

Paths below are relative to the worktree.
- `app/api/checkout/route.ts`
- `app/api/cron/mobile-inbound-push/route.ts`
- `app/api/stripe/webhook/route.ts`
- `app/api/v1/mobile/businesses/[businessId]/bookings/rental/route.ts`
- `app/app/[businessSlug]/assisted-booking/actions.ts`
- `app/app/[businessSlug]/estimates/actions.ts`
- `lib/jobs/changeJobStatus.ts`
- `lib/jobs/createServiceJob.ts`
- `lib/mixedCheckoutFinalization.ts`
- `lib/mobilePush/dispatcher.ts`
- `lib/mobilePush/expoPush.ts`
- `scripts/test-jira171-pglite.mjs`
- `scripts/test-jira171-postgres.sh`
- `tests/assistedRentalBookingAction.test.ts`
- `tests/bookingTaxCheckout.test.ts`
- `tests/jira171BookingConfirmation.test.ts`
- `tests/mobilePushWorker.test.ts`
- `.github/workflows/jira171-phase3b-validation.yml`
- `docs/jira171-phase3b-report.md`
- `docs/jira171-phase3b.md`
- `lib/bookingPush/format.ts`
- `lib/bookingPush/schedule.ts`
- `lib/bookingPush/worker.ts`
- `scripts/jira171_dispatch_behavioral.sql`
- `scripts/jira171_dispatch_concurrency_assert.sql`
- `scripts/jira171_dispatch_concurrency_setup.sql`
- `scripts/jira171_dispatch_fixture.sql`
- `scripts/jira171_full_chain_assert.sql`
- `scripts/test-jira171-full-chain.sh`
- `supabase/migrations/20261217000200_jira171_booking_dispatch.sql`
- `tests/jira171BookingPush.test.ts`
