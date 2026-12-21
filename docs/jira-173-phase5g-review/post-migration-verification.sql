-- Read-only structural checks. Behavioral checks require authorized test identities.
select p.oid::regprocedure as signature, p.prosecdef, p.provolatile, p.proconfig,
       has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
       has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
       position('is_active_assigned_rental_operation' in pg_get_functiondef(p.oid))>0 as operation_guard_present,
       position('is_business_member' in pg_get_functiondef(p.oid))>0 as membership_guard_present
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('rental_return_context','record_rental_return')
order by p.proname,p.oid;
