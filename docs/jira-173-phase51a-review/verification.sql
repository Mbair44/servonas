-- Read-only post-migration checks. Expected values are documented in README.
begin read only;
select c.relrowsecurity,c.relacl from pg_class c
where c.oid=to_regclass('public.mobile_assignment_requests');
select p.oid::regprocedure,p.prosecdef,p.proconfig,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
 has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
 pg_get_userbyid(p.proowner) as owner
from pg_proc p where p.oid=to_regprocedure('public.set_mobile_technician_assignment_v1(uuid,uuid,text,uuid,uuid,uuid)');
select has_table_privilege('authenticated','public.mobile_assignment_requests','SELECT') as client_can_read,
 has_table_privilege('authenticated','public.mobile_assignment_requests','INSERT') as client_can_write;
rollback;
