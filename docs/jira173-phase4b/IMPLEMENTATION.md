# Phase 4B local review

## Persistence

The exact proposed SQL is [the migration](../../supabase/migrations/20261220190000_jira173_dashboard_preferences.sql). It has only been applied to a disposable local PostgreSQL cluster.

The primary key is the authenticated user and business. The table has RLS enabled and no client grants or policies. Two security-definer RPCs derive identity from `auth.uid()` and reuse the existing `booking_notification_workspace_role` authorization helper. That helper checks the business, account status, membership and inactive employee records. Only owners, admins and managers can access preferences. Managers receive four widgets without financial access. The registry and complete layout are validated inside the write RPC. Client writes cannot choose an identity, revision or timestamp.

The GET mobile API calls `get_mobile_dashboard_preferences(p_business_id uuid)`. PUT accepts `{layout, expectedRevision}` and calls `save_mobile_dashboard_preferences(p_business_id uuid, p_layout jsonb, p_expected_revision bigint)`. Both return `{status, layout, revision, updatedAt}` inside the mobile response envelope. A missing row has a null revision. A null expected revision creates the first row only. An update requires the current revision. A competing write returns `conflict` and the current effective layout and revision.

The mobile cache is scoped to user and business in SecureStore. A legacy local layout imports only when the cloud has no row. Save persists a pending local draft before sending. Offline drafts retry on foreground and every 30 seconds while active. Conflicts require an explicit choice between the cloud version and the local version. Choosing local performs another revision-checked write. Cancel leaves the saved layout unchanged. Permission changes filter the effective registry and close the editor. Sign-out clears indexed caches and known legacy workspace keys, and invalidates outstanding cache writers.

## Release and rollback

Review the migration and authorization behavior before approving any deployment. Apply the migration through the normal reviewed release process, then release the API, then the compatible mobile update. Older clients can continue using local preferences. To roll back the client or API, restore the prior versions and retain the table and revisions for a subsequent recovery. If access must be disabled immediately, revoke RPC execution in a separately approved migration. A destructive down migration would drop user preferences and requires an export and explicit approval.

## Data and scope

No financial aggregation or calculation changes are included. The existing owner-home endpoint returns financial data as unavailable. The proposed Phase 4C read-only projection remains deferred. Existing owner/admin boundaries continue to apply.

The job context endpoint returns equipment summaries only for active operation assignments on the authenticated technician's assigned job. Directions opens a map with the assigned job address. View Job retains the existing guarded job route. Clock operations retain the existing idempotent endpoints.

## Testing

The SQL fixture reproduces the relevant auth, business, membership and employee schema and uses the existing workspace-role helper from the repository. Run the fixture and migration only in a fresh disposable database. The concurrency test requires an explicit local Unix socket and database named `jira173_test*`. The native PostgreSQL 16 test cluster used a temporary file-backed adapter for the macOS System V IPC interlock because the host rejected System V shared-memory creation. PostgreSQL performed the actual SQL, locking and concurrent transactions.

Screenshots in [the review directory](../jira173-phase4/screenshots/) are browser renders of the shared components using synthetic fixtures. They have not been checked in a native simulator or on a physical device. See [the visual review](../jira173-phase4/REVIEW.md).

The separate [messaging security proposal](SECURITY-TICKET-PROPOSAL.md) records the outstanding Jira board duplicate check.

## Validation results

- Mobile and repository TypeScript passed. Focused ESLint passed with no code warnings.
- The mobile regression run reported 168 passing, 5 failing and 2 skipped. All five failures reproduced on the fetched main baseline. They concern the mobile booking route, versioned quote validation, dual-role job detail, rental setup authorization and shared job creation persistence. These remain separately tracked.
- Eight new synchronization tests passed, including offline saves, conflict retries, permission changes, sign-out races and local storage failure.
- The native PostgreSQL 16 fixture passed 26 authorization and validation assertions. Two independent-session races each produced one successful write and one conflict.
- The locally generated iOS production fingerprint was `4554768ed8197fe4ca26bbd52975a321e85a274d`, matching the supplied build 11 fingerprint. The migration and API require a coordinated server release before the new mobile client can sync.
- No native simulator or physical-device acceptance was performed. Android compatibility remains unverified.
