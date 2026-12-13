-- Read-only production diagnostic for Test128 / employee #1009 and Matthew.
-- Run in the NRS Rentals SQL Editor only after confirming the business row.
begin transaction read only;

select id, name, slug from public.businesses
where name ilike '%NRS Rentals%';

with target as (
  select e.business_id,e.id,e.employee_number,e.preferred_name,e.auth_user_id,
         e.is_active,e.employment_status,e.termination_date
  from public.employees e join public.businesses b on b.id=e.business_id
  where b.name ilike '%NRS Rentals%'
    and (e.employee_number='1009' or e.preferred_name ilike '%Matthew%' or e.preferred_name ilike '%Test128%')
)
select target.*, t.id as technician_profile_id,t.member_user_id,t.is_active as profile_active,
       t.is_technician,t.can_be_assigned_jobs,t.technician_status,
       m.role as workspace_role,
       (target.is_active and target.employment_status='active' and target.termination_date is null
        and t.is_active and t.is_technician and t.can_be_assigned_jobs
        and target.auth_user_id=t.member_user_id and m.role in ('owner','admin','manager','staff')) as assignment_eligible
from target
left join public.technician_profiles t on t.business_id=target.business_id and t.employee_id=target.id
left join public.business_members m on m.business_id=target.business_id and m.user_id=t.member_user_id
order by target.preferred_name,t.id;

rollback;
