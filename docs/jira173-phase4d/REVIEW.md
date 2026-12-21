> Historical review. The current financial migration preserves existing reporting functions, grants and policies. See [release guidance](../jira173-phase4d/release/RELEASE.md) for the current contract.

# Jira #173 Phase 4D — local release review

## Baseline and scope

Fetched origin/main at 820488c5ac471f840f862cc26d1196ec22a081a4.
It matches the Phase 4C baseline. The isolated clone retains
e2159dca28052efb40982b4d0c95141ac57dce79 and all intervening production
changes. The final candidate SHA is reported with the completion handoff.
No push, PR, merge, production SQL, deployment, native build or OTA occurred.
The Phase 4D branch is disabled in the root vercel.json. No linked project
settings were changed. No remote deployment was initiated.

## Changes

Financial values use larger, bold, right-aligned text with accessibility labels.
Booking statuses use readable labels. The unavailable upcoming-value row is
hidden. Clock actions have 48-point minimum targets and can wrap. The migration
now includes ready invoices in outstanding balances and preserves the existing
sales item drilldown payload and security-definer behavior with a restricted
authorization guard. Preference ownership and transaction boundaries are
explicit. See CHANGED-FILES.txt for the complete diff against main.

## Migration and security

The two exact release files are
`supabase/migrations/20261220190000_jira173_dashboard_preferences.sql` and
`supabase/migrations/20261220234024_jira173_financial_dashboard.sql`.
The second depends on the first only for release ordering, and both depend on
existing workspace and reporting functions. New privileged functions use
postgres ownership and a fixed search path. Preference writes require the
current role and expected revision. Direct table access is revoked. Financial
RPCs and attribution policies require current owner/admin access. Existing
server service-role reporting remains supported. No messaging permission was
changed. Earlier direct platform-admin calls require review because the new
guard allows tenant owners/admins or the server service role.

Disposable native PostgreSQL 16 ran the exact migrations on a fixture schema.
Tests passed for anonymous, cross-user, cross-tenant, manager, staff, inactive,
deleted, banned and revoked identities, direct writes, invalid layouts, stale
revisions, and concurrent first inserts and updates. Both races produced one
success and one conflict. Tests also verified function ownership, effective
grants, RLS, and preserved legacy item drilldown. The emergency financial
rollback was exercised on the disposable database. This was a fixture schema
based on versioned definitions, not a production schema clone. Live schema,
grant drift and query plans require preflight verification.

## Financial reconciliation

Compared the integrated function definitions to the latest versioned reporting
SQL. Receipt treatment remains net of recorded refunds on the original receipt
date. Partial payments and invoice balances are reconciled without counting the
same booking twice. Ready invoices remain receivable. Canceled jobs are
excluded from outstanding balances. Accepted smart amendments count once;
ambiguous amendments or canceled-job attribution make booked totals unavailable.
Business-local midnight and non-USD evidence were tested. Upcoming value is
unavailable and hidden. The separate proposal remains outside the release.

A 125-job PostgreSQL fixture and API mock verified uncapped count predicates.
The displayed job list remains capped for navigation. Actual production
financial totals were not queried.

## Authorization and tests

API tests deny manager/staff and cross-tenant requests before the financial RPC.
Database tests independently deny unauthorized direct calls. Client tests
exercise scoped cache visibility, permission changes and revalidation. Financial
responses are private and no-store. A visible screen can take up to the
30-second refresh interval to detect revocation. Preferences never contain
financial values.

The complete selected regression set ran 188 tests, 183 passed, five failed,
zero skipped. The exact main SHA reproduced all five failures in the same
13-test subset, with eight passing. Two tests expect the obsolete
`create_assisted_unpaid_booking_v1` marker. The job detail test expects the old
`allowedActions` expression. The rental setup test expects an older
authorization call and a business_id filter on booking_items. The service job
test expects a `23505` source marker. These pre-existing source assertions need
separate review. No assertions were weakened. Mobile and repository TypeScript
and focused ESLint passed. ESLint emitted its legacy-config deprecation warning.

## Visuals and runtime

The review board and screenshots are local Chrome browser previews of the
shared components with synthetic data. They are not native or physical-device
acceptance. The local iOS fingerprint is
4554768ed8197fe4ca26bbd52975a321e85a274d, matching the previously verified
production build 11 fingerprint. No native dependency was added. The local
fingerprint used the installed dependency tree and local environment.
Reconfirm with the production EAS environment before publication. Android is
unverified.

## Release decision

GO for owner review. NO-GO for production until live read-only schema and
permission preflight, production reconciliation, review of legacy reporting
access changes, and device acceptance are scheduled and approved. Track the
five baseline failures and technician messaging finding independently.
Release order, preflight, postflight, rollback and the device checklist are in
release/RELEASE.md. No Phase 5 work was started.
