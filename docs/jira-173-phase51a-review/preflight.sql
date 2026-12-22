-- Read-only. Run against the intended database before any separately approved migration.
begin read only;
select
  to_regprocedure('public.has_business_role(uuid,text[])') as role_check,
  to_regprocedure('public.is_assignable_technician_v1(uuid,uuid)') as eligibility_check,
  to_regprocedure('public.set_job_technicians_with_rental_sync_v1(uuid,uuid[],uuid)') as job_rpc,
  to_regprocedure('public.set_rental_operation_assignment_v1(uuid,uuid,text,uuid)') as operation_rpc,
  to_regprocedure('public.remove_rental_operation_assignment_v1(uuid,uuid)') as removal_rpc,
  to_regprocedure('public.set_mobile_technician_assignment_v1(uuid,uuid,text,uuid,uuid,uuid)') as proposed_rpc,
  to_regclass('public.mobile_assignment_requests') as proposed_table;
select table_name,column_name,data_type from information_schema.columns
where table_schema='public' and (table_name,column_name) in (
 ('jobs','assigned_technician_id'),('jobs','status'),('jobs','is_deleted'),('jobs','updated_by'),
 ('job_assignments','assigned_at'),('job_assignments','assignment_role'),
 ('rental_operations','operation_type'),('rental_operations','status'),
 ('rental_operation_assignments','assignment_source'),('job_communication_events','template_key'))
order by table_name,column_name;
select p.oid::regprocedure,pg_get_userbyid(p.proowner) as owner,p.prosecdef,p.proconfig,p.proacl
from pg_proc p where p.oid in (
 to_regprocedure('public.has_business_role(uuid,text[])'),
 to_regprocedure('public.is_assignable_technician_v1(uuid,uuid)'),
 to_regprocedure('public.set_job_technicians_with_rental_sync_v1(uuid,uuid[],uuid)'),
 to_regprocedure('public.set_rental_operation_assignment_v1(uuid,uuid,text,uuid)'),
 to_regprocedure('public.remove_rental_operation_assignment_v1(uuid,uuid)'));
rollback;

-- Additional read-only dependencies for the Phase 5.1B direct-call guard.
begin read only;
select table_name,column_name,data_type from information_schema.columns
where table_schema='public' and (table_name,column_name) in (
 ('businesses','is_deleted'),('business_entitlements','entitlement_key'),
 ('business_entitlements','status'),('business_entitlements','starts_at'),
 ('business_entitlements','ends_at'),('business_entitlements','grace_period_ends_at'),
 ('business_entitlements','created_at'),('business_routing_policies','enforce_technician_schedule_conflicts'),
 ('jobs','starts_at'),('jobs','ends_at'),('jobs','arrival_window_start'),('jobs','arrival_window_end'),
 ('employees','auth_user_id'),('employees','is_active'),('employees','employment_status'),
 ('employees','termination_date'),('technician_profiles','technician_status'))
order by table_name,column_name;
rollback;
