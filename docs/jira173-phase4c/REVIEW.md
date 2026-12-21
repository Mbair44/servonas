> Historical review. The current financial migration preserves existing reporting functions, grants and policies. See [release guidance](../jira173-phase4d/release/RELEASE.md) for the current contract.

# Jira 173 Phase 4C — local review

## Baseline and scope

Latest fetched main is `820488c5ac471f840f862cc26d1196ec22a081a4` (PR 1204). The approved Phase 4B candidate `fc454e3a7237155958de2ce631786be51b79e4ce` was merged into an isolated local clone. The intervening change to rental payment request handling and its test remains intact. No push, deployment, native build or OTA was performed.

## Financial endpoint

`GET /api/v1/mobile/businesses/:businessId/dashboard-financials` returns the mobile envelope containing `schemaVersion: 1`, `available`, `timezone`, `asOfDate`, `currency`, `collectedTodayCents`, `collectedMonthCents`, `outstandingCents`, `bookedMonthCents`, `confirmedMonthCount` and `upcoming30DayCents`. Monetary values and counts can be null. Financial access is independent of layout preferences. The API checks current workspace membership and the database checks it again. Financial responses are private and non-cacheable. The app scopes queries by user, business and role, hides values during revalidation or errors, and rechecks on foreground and every 30 seconds while visible. Revocation detection on an already open screen is bounded by that polling interval.

## Sources and reconciliation

The existing `sales_performance_summary` supplies net collected receipts and reconciled outstanding balances. Refunds follow the existing reporting treatment and are attributed to the original receipt date. Invoice balances replace booking balances when an invoice exists. `sales_performance_booked_attribution` supplies new booking and accepted smart-upsell attribution for the business-local month. Confirmed count means currently confirmed, paid or completed bookings created this month. Booked value includes accepted attributed amendments and is distinct from collected cash.

The legacy attribution report can omit ambiguous amendments and can include canceled-job smart upsells. The wrapper returns unavailable booked value and count when detected evidence makes the report incomplete. Currency is supported for the existing USD booking contract. Non-USD payment or invoice evidence makes the financial projection unavailable. No authoritative calculation or payment workflow was changed.

Upcoming value remains unavailable in the live contract. The separately reviewable [SQL proposal](proposals/upcoming_booking_value.sql) estimates current confirmed/paid rental booking totals over 30 business-local calendar days including today, excluding canceled jobs. It is not installed by the migration. Its definition, rental-only scope, and treatment of bookings without scheduled dates require approval. The disposable test covers accepted amendments, canceled jobs, no invoice duplication and access denial.

## Proposed migrations

- [Preference migration](../../supabase/migrations/20261220190000_jira173_dashboard_preferences.sql) adds table-level layout validation, explicit ownership, restricted grants and versioned responses. PUT requires schemaVersion 1, and the atomic revision checks remain unchanged.
- [Financial migration](../../supabase/migrations/20261220234024_jira173_financial_dashboard.sql) wraps existing reporting functions, restricts their authenticated access to current owner/admin membership, tightens attribution RLS, and preserves service-role access for the existing server-side platform-admin workflow. Review the broader direct-report permission change before release.

## Validation

Native PostgreSQL 16 used a disposable socket-only cluster with a temporary file-backed IPC interlock adapter for macOS. The actual migrations and reporting SQL ran against fixture tables. Tests covered owner/admin, anonymous, manager/staff, cross-tenant, revoked/inactive membership, direct grants/RLS, invalid layouts, concurrent inserts and updates, refunds, partial payments, invoice reconciliation, accepted and ambiguous amendments, duplicates, canceled jobs, timezone midnight, unavailable currency and the separate proposal. Production database behavior and query plans remain unverified.

Mobile and repository TypeScript and focused ESLint passed. The mobile suite ran 186 tests with 181 passing, five failing and zero skipped. A subsequent targeted run passed all 13 dashboard tests. Both previously skipped tests passed with Node module mocks and the disposable PostgreSQL integration enabled. The five failures also reproduced on unchanged main. They assert an obsolete rental booking RPC name (two tests), an old job action array, a nonexistent business_id on booking_items, and an obsolete 23505 source marker in shared job creation. These require separate test maintenance or workflow investigation.

## Visual evidence

The [screenshots](screenshots/) are browser previews of the shared components using synthetic data. They do not represent native simulator or physical-device validation. The iOS fingerprint matches build 11 at `4554768ed8197fe4ca26bbd52975a321e85a274d`. Android remains unverified.

## Recommendation

GO for owner review. NO-GO for production publication until the migrations and direct-report permission changes are approved, real-schema reconciliation and device acceptance are completed, and the five baseline failures are tracked. The optional upcoming projection requires separate approval.
