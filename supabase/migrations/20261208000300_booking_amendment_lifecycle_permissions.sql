-- Jira #9B Phase 2C: narrow lifecycle-event table permissions hardening.
-- This supplemental migration intentionally does not modify global defaults,
-- booking_amendments, or unrelated tables. The trusted backend retains table
-- privileges; client roles receive only SELECT, still constrained by RLS.
begin;

revoke all privileges on table public.booking_amendment_lifecycle_events
  from public, anon, authenticated;

grant select on table public.booking_amendment_lifecycle_events
  to authenticated;

grant all privileges on table public.booking_amendment_lifecycle_events
  to service_role;

commit;
