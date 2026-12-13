-- Jira #48: an inactive employee must lose all technician authorization.
-- Keep the existing primary and secondary assignment model; only tighten the
-- shared authorization predicates used by RLS and technician mutations.

begin;

create or replace function public.is_assigned_technician(
  p_business_id uuid,
  p_job_id uuid
) returns boolean
language sql stable security definer set search_path=public
as $$
  select exists (
    select 1
    from public.technician_profiles technician
    join public.employees employee
      on employee.business_id=technician.business_id
     and employee.id=technician.employee_id
     and employee.is_active=true
    where technician.business_id=p_business_id
      and technician.member_user_id=auth.uid()
      and technician.is_active=true
      and technician.is_technician=true
      and (
        exists (
          select 1
          from public.job_assignments assignment
          where assignment.business_id=p_business_id
            and assignment.job_id=p_job_id
            and assignment.technician_id=technician.id
            and assignment.is_active=true
        )
        or exists (
          select 1
          from public.jobs job
          where job.business_id=p_business_id
            and job.id=p_job_id
            and job.assigned_technician_id=technician.id
            and job.is_deleted=false
        )
      )
  );
$$;

create or replace function public.technician_can_access_customer(
  p_business_id uuid,
  p_customer_id uuid
) returns boolean
language sql stable security definer set search_path=public
as $$
  select exists (
    select 1
    from public.jobs job
    where job.business_id=p_business_id
      and job.customer_id=p_customer_id
      and job.is_deleted=false
      and public.is_assigned_technician(job.business_id,job.id)
  );
$$;

create or replace function public.technician_can_access_location(
  p_business_id uuid,
  p_location_id uuid
) returns boolean
language sql stable security definer set search_path=public
as $$
  select exists (
    select 1
    from public.jobs job
    where job.business_id=p_business_id
      and job.service_location_id=p_location_id
      and job.is_deleted=false
      and public.is_assigned_technician(job.business_id,job.id)
  );
$$;

create or replace function public.is_active_assigned_job_technician(
  p_business_id uuid,
  p_job_id uuid
) returns boolean
language sql stable security definer set search_path=public
as $$
  select exists (
    select 1
    from public.job_assignments assignment
    join public.technician_profiles technician
      on technician.business_id=assignment.business_id
     and technician.id=assignment.technician_id
    join public.employees employee
      on employee.business_id=technician.business_id
     and employee.id=technician.employee_id
    where assignment.business_id=p_business_id
      and assignment.job_id=p_job_id
      and assignment.is_active=true
      and technician.member_user_id=auth.uid()
      and technician.is_active=true
      and technician.is_technician=true
      and technician.can_be_assigned_jobs=true
      and employee.is_active=true
  );
$$;

create or replace function public.is_active_primary_job_technician(
  p_business_id uuid,
  p_job_id uuid
) returns boolean
language sql stable security definer set search_path=public
as $$
  select exists (
    select 1
    from public.job_assignments assignment
    join public.technician_profiles technician
      on technician.business_id=assignment.business_id
     and technician.id=assignment.technician_id
    join public.employees employee
      on employee.business_id=technician.business_id
     and employee.id=technician.employee_id
    where assignment.business_id=p_business_id
      and assignment.job_id=p_job_id
      and assignment.assignment_role='primary'
      and assignment.is_active=true
      and technician.member_user_id=auth.uid()
      and technician.is_active=true
      and technician.is_technician=true
      and technician.can_be_assigned_jobs=true
      and employee.is_active=true
  );
$$;

revoke all on function public.is_assigned_technician(uuid,uuid) from public;
grant execute on function public.is_assigned_technician(uuid,uuid) to authenticated,service_role;
revoke all on function public.technician_can_access_customer(uuid,uuid) from public;
grant execute on function public.technician_can_access_customer(uuid,uuid) to authenticated,service_role;
revoke all on function public.technician_can_access_location(uuid,uuid) from public;
grant execute on function public.technician_can_access_location(uuid,uuid) to authenticated,service_role;
revoke all on function public.is_active_assigned_job_technician(uuid,uuid) from public;
grant execute on function public.is_active_assigned_job_technician(uuid,uuid) to authenticated,service_role;
revoke all on function public.is_active_primary_job_technician(uuid,uuid) from public;
grant execute on function public.is_active_primary_job_technician(uuid,uuid) to authenticated,service_role;

commit;
