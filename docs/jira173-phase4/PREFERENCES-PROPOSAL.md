# Dashboard preferences and data proposal

## Current implementation

The mobile app saves a versioned widget order and visibility in SecureStore using the authenticated user ID and workspace ID. A draft is saved only on confirmation. Cancel leaves storage unchanged. On load and render, current capabilities and role remove ineligible widgets. Local storage does not sync between devices. No preference table exists in the current mobile preference store.

The owner-home endpoint provides operational counts for at most 100 jobs and a technician status count. Its financial field currently returns null. The financial widget displays availability only until an authorized projection exists. The booking list and schedule filters are read-only API additions. The operation label endpoint checks both job assignment and active operation assignment.

## Proposed schema for approval

The following SQL is a proposal only. It has not been applied or placed in the migration directory.

```sql
create table public.mobile_dashboard_preferences (
  user_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  schema_version integer not null default 1 check (schema_version = 1),
  layout jsonb not null check (jsonb_typeof(layout) = 'array' and jsonb_array_length(layout) <= 5),
  updated_at timestamptz not null default now(),
  primary key (user_id, business_id)
);
alter table public.mobile_dashboard_preferences enable row level security;
revoke all on public.mobile_dashboard_preferences from public, anon, authenticated;
grant select, insert, update, delete on public.mobile_dashboard_preferences to authenticated;
create policy dashboard_preferences_read on public.mobile_dashboard_preferences
  for select to authenticated using (
    user_id = (select auth.uid()) and public.has_business_role(business_id, array['owner','admin','manager'])
  );
create policy dashboard_preferences_insert on public.mobile_dashboard_preferences
  for insert to authenticated with check (
    user_id = (select auth.uid()) and public.has_business_role(business_id, array['owner','admin','manager'])
  );
create policy dashboard_preferences_update on public.mobile_dashboard_preferences
  for update to authenticated using (
    user_id = (select auth.uid()) and public.has_business_role(business_id, array['owner','admin','manager'])
  ) with check (
    user_id = (select auth.uid()) and public.has_business_role(business_id, array['owner','admin','manager'])
  );
create policy dashboard_preferences_delete on public.mobile_dashboard_preferences
  for delete to authenticated using (
    user_id = (select auth.uid()) and public.has_business_role(business_id, array['owner','admin','manager'])
  );
```

## Proposed implementation

1. Review the schema and existing membership helper against the target database. Add a generated migration only after approval. Test RLS with separate users, businesses, revoked membership, and anonymous sessions in a disposable database.
2. Add authenticated GET and PUT mobile endpoints. Derive the user from the verified session. Recheck office membership for the requested business. Validate unique widget IDs, booleans, size and version on the server. Filter against current capabilities. Keep financial data out of the layout.
3. Add database validation of the JSON entries if direct authenticated table writes remain enabled. Prefer an authenticated server endpoint with direct client writes revoked if that validation cannot be enforced in SQL. Use an update version or ETag for concurrent edits.
4. Migrate an existing local layout on first authenticated read when the server has no record. Handle offline edits explicitly and surface conflicts. Never use a stored widget as an authorization grant.
5. Add integration tests for cross-device reads, concurrent edits, revoked access and account switching.

## Other data follow-up

The financial projection needs a separately reviewed owner/admin-only read model using the authoritative payment and invoice definitions, currency, and business-local date bounds. Do not derive balances from booking prices. Workforce currently shows the existing technician working count. Broader employee and timekeeping summaries require their own permission-reviewed projection. Complete operational totals require pagination or server aggregation beyond the existing 100-job cap. The new rental booking list is capped at 100 and links to an existing job only when one exists.
