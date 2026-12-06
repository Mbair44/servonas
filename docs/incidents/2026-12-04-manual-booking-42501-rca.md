# Servonas — P0 Manual Booking `42501` Incident RCA

Incident date: 2026-12-04 (America/Phoenix)  
Affected tenant: Copper State Bounce (`cb25acc0-3623-4c06-9041-89a88f4ad6ed`)  
Status: Mitigated; RCA complete; monitoring and process follow-up remain

## Executive summary

Bug #39 changed setup-pricing persistence from a direct table upsert to the
`save_rental_setup_service_settings` RPC in commit `b54c8206`. The production
RPC was `SECURITY INVOKER` and contained an explicit owner/admin authorization
check. Production was running that function definition. When the authenticated
caller did not satisfy that function check—most importantly, the platform-admin
authorization path—the RPC raised PostgreSQL error `42501` before the setup
settings write.

The live table had RLS enabled and the `authenticated` role had table write
grants, so the confirmed failure mechanism was the RPC's explicit tenant
authorization rejection, not a missing table grant or an RLS policy denial.

The emergency database hotfix `20261204000700_harden_rental_setup_pricing_save.sql`
was applied directly to production without a bulk migration push or migration
ledger repair. It changed the RPC to `SECURITY DEFINER` with
`search_path = public, pg_catalog`, retained explicit tenant authorization,
added the platform-admin authorization path, and restricted function execution
to `authenticated`. Transactional production checks confirmed authorized writes
and unauthorized rejection; both test writes were rolled back.

The customer subsequently completed a real booking. Production evidence shows
4 White Folding Chairs and 2 tables, two inventory reservations, a $30.00 total,
a $15.00 deposit, and a single successful live payment. No setup charge was
present or omitted in that booking because setup was not selected/configured.

## Incident timeline

- 2026-12-04 19:42 MST — commit `5daf667c` changed setup pricing persistence to
  preserve product overrides across filtered products.
- 2026-12-04 19:47 MST — commit `b54c8206` introduced the atomic setup pricing
  RPC and changed the application path from direct upsert to RPC.
- 2026-12-04 — production deployment `728164131d7acb1f72f53fc74472cd92499c1cda`
  reached production with the Bug #39 application path.
- 2026-12-04 — manual booking attempt failed with `Setup service save failed`
  and SQLSTATE `42501`.
- 2026-12-04 — live schema inspection found the old invoker RPC and old setup
  policies; the later local authorization fix was not reflected in production.
- 2026-12-04 — `20261204000700_harden_rental_setup_pricing_save.sql` was applied
  directly through the linked production SQL endpoint. No migration push or
  migration-ledger repair was performed.
- 2026-12-04 — transactional owner and unauthorized-call verification passed.
- 2026-12-05 — UI follow-up fixes were deployed for actionable validation errors
  and manual quantity handling.
- 2026-12-05 04:18:55 UTC — the successful customer booking was created.
- 2026-12-05 04:29:19 UTC — the $15.00 payment completed and the booking became
  confirmed.

## Confirmed technical root cause

The exact failing operation was the application call to:

```text
public.save_rental_setup_service_settings(
  uuid, boolean, text, text, bigint, jsonb, uuid[], jsonb
)
```

The production definition before the hotfix was:

- `SECURITY INVOKER`
- owner `postgres`
- `search_path = public`
- executable by `anon`, `authenticated`, and `service_role`
- explicit check: `has_business_role(p_business_id, ARRAY['owner','admin'])`
- explicit failure: `raise exception 'permission denied' using errcode = '42501'`

The production table state was:

- `relrowsecurity = true`
- `relforcerowsecurity = false`
- owner `postgres`
- `authenticated` had table grants
- RLS policies allowed member reads and owner/admin writes

Therefore:

- Missing table permissions were not the confirmed cause.
- RLS remained enabled and was not disabled to resolve the incident.
- The observed error was emitted by the RPC's explicit authorization branch.
- The production function did not recognize the platform-admin authorization
  path used by the application after the related authorization-context work.

The production logs retained no searchable `42501` rows in the queried window,
so the exact caller JWT identity for the original failed request cannot be
reconstructed from Supabase Postgres logs. The database definition and error
code establish the failing operation and failure mechanism; the exact caller
identity remains unavailable evidence.

## Why setup service save affected manual booking

The booking-management page exposed setup-pricing persistence in the same
booking settings workflow. The application invoked the setup RPC before the
manual-booking workflow could proceed through its configured pricing path. A
failure in that save returned an error state and prevented completion of the
manual workflow.

This coupling was broader than necessary. A booking with no setup service
selection should not require a setup-settings mutation. The incident therefore
exposed a workflow dependency/design weakness in addition to the authorization
regression.

## Production impact

Confirmed:

- One tenant reported the incident: Copper State Bounce.
- The affected tenant had an owner, an admin, and a staff member in
  `business_members`.
- No booking, reservation, payment, invoice, or customer record was created in
  the first 24-hour failed-attempt check before mitigation.
- Supabase Postgres error-log search returned no retained `42501` records for the
  queried 24-hour period.
- The later successful booking created exactly one confirmed booking, two booking
  items, and two reservations.

Not determinable from available telemetry:

- Exact duration in which every tenant was affected.
- Total number of failed attempts across all tenants.
- Whether any other tenant used the affected platform-admin path.
- Whether public website checkout or mobile booking encountered the same RPC
  failure. Those workflows read setup configuration and do not use this setup
  settings-save RPC, but a complete historical request-log export was not
  available.
- Whether any attempted payment authorization occurred before each failed
  attempt. The affected tenant showed no partial payment or invoice records in
  the initial failed-attempt window.

No evidence was found of an omitted setup charge or incorrect charge in the
successful booking. Its persisted snapshot contained no selected setup service,
subtotal $30.00, tax $0.00, delivery $0.00, total $30.00, and deposit $15.00.

## Resolution verification

The live post-hotfix function is:

- `SECURITY DEFINER`
- owner `postgres`
- `search_path = public, pg_catalog`
- explicit `auth.uid()` requirement
- owner/admin tenant authorization or verified platform-admin authorization
- function execution granted to `authenticated`
- RLS still enabled on `rental_setup_service_settings`

Transactional production verification passed:

1. An affected-tenant owner invocation returned the expected business row.
2. The owner invocation was rolled back.
3. An unauthenticated/unknown user invocation was rejected with insufficient
   privilege.
4. The unauthorized invocation was rolled back.

The hotfix is committed as `ac4cecda` on branch
`codex/p0-manual-booking-hotfix`. The later application-only follow-up commits
were `fc6fe491`, `cbeb3a58`, `7efb20f4`, and `70f83df6`; production deployments
completed successfully for those UI/manual-booking fixes.

Production and source-control migration history are intentionally not claimed
to be synchronized. The hotfix was applied directly and its version is not
assumed to appear in the remote migration ledger.

## Successful booking evidence

Read-only production inspection found booking
`e0e2d797-5806-4760-b573-b4bb9311ab36`:

- status: `confirmed`
- conversion method: `online` with staff-assisted pricing snapshot
- items: 4 × White Folding Chair and 2 × 6 FT Plaste Rectangular Table
- reservations: 4 chairs and 2 tables
- subtotal and total: $30.00
- tax: $0.00
- delivery: $0.00
- deposit and amount paid: $15.00
- balance due: $15.00
- one live Stripe payment intent and checkout session
- no duplicate booking, invoice, or payment record observed

No production data was modified during this RCA, and no notification or payment
was triggered by the inspection queries.

## Why testing missed the issue

The original repository role-aware script granted `authenticated` table
`SELECT, INSERT, UPDATE` privileges and tested a synthetic local PostgreSQL
environment. That fixture was sufficient to validate the invoker function under
the modeled owner/admin JWT, but it did not reproduce the production caller
authorization context that rejected the request. It also did not exercise the
deployed application end-to-end through the actual production authorization
path.

The later regression test was strengthened to remove caller table write grants;
it now validates the definer function, tenant authorization, cross-tenant
rejection, anonymous rejection, platform-admin handling, and concurrent saves.

Additional process failures:

- The database migration ledger was not a reliable deployment certificate.
- The production schema/RPC definition was not verified after the Bug #39
  release.
- Manual booking was not required to pass as an end-to-end release gate.
- The dirty worktree contained unrelated changes, increasing deployment risk and
  making clean-baseline verification harder.
- Application and database changes were treated as part of a fast-moving feature
  stream rather than a separately certified P0 release unit.

## Corrective and preventive actions

### P0

- Keep the role-aware PostgreSQL regression test mandatory for setup pricing
  changes.
- Add an end-to-end manual booking smoke test covering no setup, setup, multiple
  quantities, owner, employee rejection, and platform-admin authorization.
- Verify the live RPC definition, owner, security mode, search path, grants, and
  RLS policy after every production database change.
- Alert on `Setup service save failed`, SQLSTATE `42501`, and failed assisted
  booking RPC calls with business ID and operation name, excluding customer PII.

### P1

- Separate setup-settings administration from booking creation so a booking that
  does not use setup services cannot fail on a setup-settings save.
- Add public and mobile booking smoke tests to the same release checklist.
- Add a production-like staging fixture with owner, admin, staff, platform-admin,
  and cross-tenant users.
- Require a clean isolated worktree and explicit changed-file manifest for P0
  deployments.
- Add rollback/forward-recovery rehearsal for database-only hotfixes.

### P2

- Add structured booking failure events with operation, SQLSTATE, tenant ID,
  authorization source, and request correlation ID.
- Add a dashboard for failed manual bookings, failed setup saves, reservations,
  payments, and rollback outcomes.
- Add automated checks for duplicate migration versions and missing/empty remote
  migration metadata.

### P3

- Improve operator-facing validation copy for all manual booking fields and
  quantity constraints.
- Document the difference between public `allow_quantity` behavior and staff
  manual-booking quantity authority.

## Separate migration-history remediation plan

The Supabase CLI showed an empty Remote column and duplicate local migration
versions. This is a separate deployment-governance problem, not evidence that a
specific SQL migration was absent from the live database. The live function
inspection proved the production schema state directly.

Plan, requiring a separate approval:

1. Export and snapshot the production schema and relevant Supabase metadata.
2. Inventory duplicate local versions and classify each as identical, divergent,
   already reflected in production, or obsolete.
3. Compare live object definitions against local migrations using read-only
   schema inspection.
4. Determine why the CLI remote ledger is unavailable or empty and whether the
   project uses a different migration-history schema or deployment mechanism.
5. Produce a reconciliation mapping without replaying SQL.
6. Design any ledger repair as a separately reviewed, reversible operation.
7. Do not run `supabase db push`, replay historical migrations, or repair the
   ledger as part of this incident response.

## Closure recommendation

The customer-facing blocker is mitigated and the successful booking proves the
manual workflow can persist quantities, reservations, financial snapshots, and
payment state correctly after the hotfix. Close the operational incident as
mitigated, but keep the follow-up work open until production-wide request
telemetry, end-to-end role coverage, and migration-history reconciliation are
completed.
