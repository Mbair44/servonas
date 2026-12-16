-- Read-only preflight. Run with a role allowed to inspect the target schema.
-- Compare definitions with repository migrations before approving deployment.
select p.oid::regprocedure as function_signature,p.prosecdef as security_definer,
       p.proconfig as function_settings,p.proacl as execution_acl,
       pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in (
 'refresh_booking_electrical_snapshot','refresh_pending_electrical_reminders',
 'refresh_accepted_amendment_electrical','refresh_rescheduled_electrical',
 'refresh_generator_electrical','protect_booking_electrical_snapshot',
 'approve_booking_generator_coverage','sync_generator_inventory',
 'sync_generator_inventory_trigger','generator_booking_reserves')
order by p.proname,p.oid;

select c.relname,t.tgname,pg_get_triggerdef(t.oid) as definition
from pg_trigger t join pg_class c on c.oid=t.tgrelid
join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and not t.tgisinternal and c.relname in
 ('bookings','booking_amendments','booking_amendment_revisions','job_addons',
  'booking_inventory_reservations','job_communication_events')
order by c.relname,t.tgname;

select p.oid::regprocedure as function_signature,
       has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in
 ('refresh_booking_electrical_snapshot','refresh_pending_electrical_reminders',
  'approve_booking_generator_coverage')
order by p.proname,p.oid;
