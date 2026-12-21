-- Read-only. Run only after separate authorization for production SQL access.
-- Capture definitions and grants before any future migration.
select p.oid::regprocedure as signature, p.prosecdef, p.provolatile, p.proconfig,
       pg_get_functiondef(p.oid) as definition, p.proacl
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in
 ('rental_return_context','record_rental_return','is_active_assigned_rental_operation',
  'is_active_assigned_job_technician')
order by p.proname,p.oid;
-- Aggregate active operation assignments lacking a parent assignment.
select o.operation_type, count(*) as assignments,
       count(*) filter (where not exists (
         select 1 from public.job_assignments j
         where j.business_id=o.business_id and j.job_id=o.job_id
           and j.technician_id=a.technician_id and j.is_active
       )) as without_parent
from public.rental_operations o
join public.rental_operation_assignments a on a.business_id=o.business_id and a.operation_id=o.id
where a.is_active and o.status not in ('completed','canceled')
group by o.operation_type order by o.operation_type;
