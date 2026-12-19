# P0 configurable job workflow

## Owner review

The Operations setting defaults to off for every tenant, including tenants without a settings row. Owners and admins can enable it and select roles. Office roles take precedence for users who also have a technician profile; the Technician selection applies to eligible staff technicians. Selecting Staff also applies to those staff members.

The server resolves the current membership and setting on each request. The mobile release containing the updated controls is required once; subsequent setting changes require no mobile rebuild.

## Screenshots

These are local browser captures of the actual web components with fixture data. The narrow view is responsive web, not an iOS or Android simulator capture.

- [Operations settings](01-settings.png)
- [Equipment confirmation](02-equipment-confirmation.png)
- [Narrow web confirmation](03-responsive-web-confirmation.png)

## Production investigation: job #140

Read-only inspection on December 19 found the job dispatched with one active assignment and no arrival, start or completion timestamp. Its confirmed booking had scheduled delivery and pickup, two inventory reservation lines and no return confirmation. The deployed rental readiness function returned false. A PostgreSQL log at 22:21:44 UTC reported the rental operations and pickup checklist rejection; the job update was at 22:21:43 UTC. The log did not include a job ID, so the correlation is based on timing and the matching guard.

No production job, booking, setting, payment or inventory record was modified.

## Migration and release

Apply `20261219223745_configurable_job_workflow.sql` before deploying the matching server. It adds the tenant settings table, RLS policies and role resolver, updates the existing status and rental RPCs, and adds database guards for progression, custody and pool service logs. It does not backfill or change historical jobs.

The migration depends on the PR #1177 custody and billing safeguards and the existing rental operation functions. Production inspection confirmed the relevant tables and functions exist, but the production migration ledger uses different version names for deployed changes. Reconcile the ledger and deployed definitions with the PR #1177 release sequence before applying anything. Do not rerun historical migrations solely because their repository versions are absent from the ledger.

Deploy the server and compatible mobile clients after migration. Verify the setting with an owner and an assigned technician in a disposable workspace. No production migration or deployment was performed.

## Validation

- Web and mobile TypeScript checks: passed.
- Targeted policy, assistant completion, mobile status and rental completion tests: 13 passed.
- Additional assistant and billing checks: 69 passed, 1 failed. The failure expects an old public booking button string in `PartyRentalBookingClient.tsx`; that file and the test are unchanged from main.
- `node scripts/test-configurable-job-workflow.mjs`: passed in disposable PostgreSQL WASM. Covers default admin and technician completion, enforced RPC and direct update rejection, rental operation rejection, settings authorization, tenant isolation, missing/damaged return resolution and absence of skipped timestamps.
- The native PostgreSQL runner is also provided as `bash scripts/test-configurable-job-workflow.sh`. It could not start on this host because PostgreSQL shared memory allocation failed, including outside the sandbox. The WASM run does not validate native concurrency.
- Physical iOS and Android device acceptance remains pending.
