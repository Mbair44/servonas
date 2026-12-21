# Release sequence for separate approval

Nothing in this directory has been run against production. Confirm the final
candidate SHA and capture the current production deployment ID, EAS group and
schema snapshot before any release. Commands below are a proposed runbook.

## Preflight

Use a separately approved read-only production connection. Keep snapshots
private because schema definitions can contain sensitive implementation details.

```sh
umask 077
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f docs/jira173-phase4d/release/preflight.sql > preflight.txt
pg_dump "$DATABASE_URL" --schema-only --schema=public > public-before.sql
supabase migration list --linked
supabase db push --linked --dry-run
```

Review live function owners, effective grants, policy expressions, source
signatures and column types against the repository migrations. Confirm
`booking_notification_workspace_role` checks current membership, disabled
users and inactive employees. Confirm the two policy names exist and no extra
permissive policies expose attribution. Stop if the dry run includes any
migration other than the two below or the live definitions differ. Record the
previous Vercel production deployment ID and verify the current iOS group and
runtime in EAS. Check production query plans and sample reconciliation with
authorized finance owners using read-only access.

## Order

1. Obtain explicit approval for the SQL and the change to direct reporting
   permissions. Apply `20261220190000_jira173_dashboard_preferences.sql`
   followed by `20261220234024_jira173_financial_dashboard.sql` through the
   approved migration pipeline. The optional upcoming projection is excluded.
   After a clean dry run, the proposed CLI command is `supabase db push --linked`.
2. Run `postflight.sql` read-only. Verify owners are postgres for the new
   privileged functions, hardened search paths, no anon execution, no direct
   preference table grants, RLS enabled, and expected policy and migration rows.
   Exercise owner/admin and denied roles with approved test identities.
3. Deploy the approved API revision through the normal production pipeline.
   Existing clients keep their endpoint shapes. Owner-home counts now use exact
   counts. New dashboard endpoints are additive. Direct legacy financial
   reporting access is tightened to owner/admin, with server-side service-role
   access retained. Check any direct platform-admin integrations separately.
4. Smoke-test the existing published app, booking and completion flows, then
   validate the new endpoints and preference conflicts. Stop on errors.
5. From a clean checkout of the approved SHA, in `apps/mobile`, after confirming
   production environment and build 11 runtime, the proposed iOS-only command
   is

```sh
eas update --channel production --environment production --platform ios --message "Jira #173 Phase 4D <APPROVED_SHA>"
```

Verify the new group, iOS runtime and Git SHA in EAS. Complete physical
acceptance before declaring release complete.

## Rollback

First republish the confirmed last-known-good iOS group. The prior observed
Phase 3 group is 27aff12e-f3fd-4ec8-ad56-2ee6b794e59a. Reconfirm it in EAS
before use. This command publishes an iOS update and requires release approval.

```sh
eas update:republish --group 27aff12e-f3fd-4ec8-ad56-2ee6b794e59a --destination-channel production --platform ios --message "Rollback Jira 173 Phase 4D"
```

If the API also needs rollback, restore the recorded previous deployment from
the linked Vercel project after approval.

```sh
vercel rollback "$PREVIOUS_PRODUCTION_DEPLOYMENT_ID"
```

Prefer retaining the additive preference schema and stricter financial
permissions. The emergency SQL restores repository-baseline financial
functions and policies and therefore restores earlier manager access. Use only
with explicit security approval after reverting the OTA and API, comparing
against the live preflight snapshot and rehearsing any differences. It does not
remove preference data or rewrite migration history. Reconcile migration
history through an approved forward migration.

```sh
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f docs/jira173-phase4d/release/rollback-financial.sql
```

## Physical iPhone acceptance

- Confirm build 11, production channel, new iOS update ID and runtime.
- Verify owner/admin financial values against authorized reports, including
  partial payments and refunds. Check unavailable values and disabled defaults.
- Verify manager and technician denial, workspace and experience switches,
  permission revocation and foreground refresh.
- Test dashboard save/cancel, reorder, restore, offline draft and cross-device
  conflict resolution.
- Check light/dark, large text, VoiceOver, friendly booking statuses and
  Clock In, Clock Out, Start Break and End Break in applicable states.
- Verify assigned job visibility, directions, booking creation, payment and
  custody guards, notifications and session recovery. Use approved test
  workflows without creating unauthorized production transactions.
- Android acceptance remains separately tracked.

## Phase 4F reconciliation correction

The dashboard now follows the reporting function's booking-status eligibility.
Job deletion, job cancellation and independently canceled delivery/pickup
operations do not cancel a confirmed booking. Copper State Bounce has two
confirmed zero-value bookings with soft-deleted jobs. The existing report
counts 12 bookings; 10 was the earlier job-filtered count. The dashboard
uses 12 to match the report. Booked value remains $1,550.68 in the
December 20 read-only snapshot. Applied non-smart amendments on eligible
bookings and malformed accepted smart amounts still make attribution
unavailable. Canceled bookings with unrelated non-smart amendments do not
invalidate the dashboard. The existing report can attribute a valid applied
smart increment independently of booking status. Review this behavior with
finance if such records arise. No such records were found for this tenant
in the observed month.

The two migration filenames and execution order remain unchanged. The
financial migration is still unpublished. Use the revised exact file after
approval. Recheck live reporting and the current SHA before release.
