-- Jira #128/#130: initialize onboarding for every employee creation path and
-- reconcile existing employee-bound checklist facts without granting access.

create or replace function public.initialize_employee_onboarding()
returns trigger
language plpgsql
security definer
set search_path=public as $$
begin
  insert into public.employee_onboarding(
    employee_id,business_id,status,profile_completed,workspace_role_assigned,
    invitation_sent,invitation_accepted,field_worker_access_configured,updated_by
  ) values (
    new.id,new.business_id,'not_started',
    coalesce(nullif(trim(new.first_name),'') is not null and nullif(trim(new.last_name),'') is not null,false),
    false,false,false,false,new.updated_by
  ) on conflict(employee_id) do nothing;
  return new;
end $$;

drop trigger if exists employees_initialize_onboarding on public.employees;
create trigger employees_initialize_onboarding
after insert or update of auth_user_id on public.employees
for each row execute function public.initialize_employee_onboarding();

-- Add only missing rows. Existing onboarding progress is never overwritten,
-- and this statement creates no memberships, invitations, roles, or access.
insert into public.employee_onboarding(
  employee_id,business_id,status,profile_completed,workspace_role_assigned,
  invitation_sent,invitation_accepted,field_worker_access_configured,updated_by
)
select
  employee.id,
  employee.business_id,
  case
    when exists (
      select 1 from public.business_invitations invitation
      where invitation.business_id=employee.business_id
        and invitation.employee_id=employee.id
        and invitation.accepted_at is not null
        and invitation.accepted_by=employee.auth_user_id
        and invitation.revoked_at is null
    ) then 'account_accepted'
    when exists (
      select 1 from public.business_invitations invitation
      where invitation.business_id=employee.business_id
        and invitation.employee_id=employee.id
        and invitation.revoked_at is null
    ) then 'invited'
    else 'not_started'
  end,
  nullif(trim(employee.first_name),'') is not null and nullif(trim(employee.last_name),'') is not null,
  exists (
    select 1 from public.business_members member
    where member.business_id=employee.business_id and member.user_id=employee.auth_user_id
  ),
  exists (
    select 1 from public.business_invitations invitation
    where invitation.business_id=employee.business_id and invitation.employee_id=employee.id
  ),
  exists (
    select 1 from public.business_invitations invitation
    where invitation.business_id=employee.business_id
      and invitation.employee_id=employee.id
      and invitation.accepted_at is not null
      and invitation.accepted_by=employee.auth_user_id
      and invitation.revoked_at is null
  ),
  exists (
    select 1 from public.technician_profiles profile
    where profile.business_id=employee.business_id
      and profile.employee_id=employee.id
      and profile.member_user_id=employee.auth_user_id
      and profile.is_active
      and profile.is_technician
      and profile.can_be_assigned_jobs
  ),
  employee.updated_by
from public.employees employee
where not exists (
  select 1 from public.employee_onboarding onboarding
  where onboarding.employee_id=employee.id
);

-- Complete only facts proven by authoritative records; never turn progress off.
update public.employee_onboarding onboarding
set profile_completed=onboarding.profile_completed or (
      nullif(trim(employee.first_name),'') is not null and nullif(trim(employee.last_name),'') is not null
    ),
    workspace_role_assigned=onboarding.workspace_role_assigned or exists (
      select 1 from public.business_members member
      where member.business_id=employee.business_id and member.user_id=employee.auth_user_id
    ),
    invitation_sent=onboarding.invitation_sent or exists (
      select 1 from public.business_invitations invitation
      where invitation.business_id=employee.business_id and invitation.employee_id=employee.id
    ),
    invitation_accepted=onboarding.invitation_accepted or exists (
      select 1 from public.business_invitations invitation
      where invitation.business_id=employee.business_id
        and invitation.employee_id=employee.id
        and invitation.accepted_at is not null
        and invitation.accepted_by=employee.auth_user_id
        and invitation.revoked_at is null
    ),
    field_worker_access_configured=onboarding.field_worker_access_configured or exists (
      select 1 from public.technician_profiles profile
      where profile.business_id=employee.business_id
        and profile.employee_id=employee.id
        and profile.member_user_id=employee.auth_user_id
        and profile.is_active
        and profile.is_technician
        and profile.can_be_assigned_jobs
    ),
    status=case
      when onboarding.status in ('not_started','invited') and exists (
        select 1 from public.business_invitations invitation
        where invitation.business_id=employee.business_id
          and invitation.employee_id=employee.id
          and invitation.accepted_at is not null
          and invitation.accepted_by=employee.auth_user_id
          and invitation.revoked_at is null
      ) then 'account_accepted'
      else onboarding.status
    end,
    updated_at=now(),updated_by=employee.updated_by
from public.employees employee
where onboarding.business_id=employee.business_id and onboarding.employee_id=employee.id;

revoke all on function public.initialize_employee_onboarding() from public,anon;
