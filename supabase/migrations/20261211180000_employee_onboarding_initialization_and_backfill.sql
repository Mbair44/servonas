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

-- Preserve explicitly selected workforce roles. Staff workspace membership
-- remains authoritative for access, while the default Office Staff workforce
-- role is added only when no explicit workforce role exists.
create or replace function public.sync_business_member_employee()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_employee_id uuid; v_role_id uuid; v_name text; v_email text;
  v_has_explicit_workforce_role boolean;
begin
  perform public.seed_default_workforce_roles(new.business_id);
  select nullif(trim(full_name),''),nullif(lower(trim(email)),'') into v_name,v_email
  from public.profiles where id=new.user_id;
  if v_email is not null then
    update public.employees
    set auth_user_id=coalesce(auth_user_id,new.user_id),
        preferred_name=coalesce(nullif(trim(preferred_name),''),coalesce(v_name,v_email,'Team member')),
        legal_name=coalesce(legal_name,v_name),
        email=coalesce(email,v_email),
        updated_at=now(),
        updated_by=new.user_id
    where business_id=new.business_id and lower(email)=v_email
    returning id,auth_user_id into v_employee_id;
    if v_employee_id is not null and exists(
      select 1 from public.employees
      where id=v_employee_id and auth_user_id is distinct from new.user_id
    ) then
      raise exception 'Employee email is already linked to another account';
    end if;
  end if;
  if v_employee_id is null then
    insert into public.employees(business_id,auth_user_id,preferred_name,legal_name,email,created_by)
    values(new.business_id,new.user_id,coalesce(v_name,v_email,'Team member'),v_name,v_email,new.user_id)
    on conflict(business_id,auth_user_id) where auth_user_id is not null
    do update set updated_at=now()
    returning id into v_employee_id;
  end if;
  select exists(
    select 1
    from public.employee_role_assignments assignment
    join public.workforce_roles workforce_role on workforce_role.business_id=assignment.business_id and workforce_role.id=assignment.workforce_role_id
    where assignment.business_id=new.business_id
      and assignment.employee_id=v_employee_id
      and assignment.is_active
      and workforce_role.role_key not in ('owner','manager','office_staff')
  ) into v_has_explicit_workforce_role;
  if not coalesce(v_has_explicit_workforce_role,false) then
    select id into v_role_id from public.workforce_roles
    where business_id=new.business_id
      and role_key=case new.role when 'owner' then 'owner' when 'manager' then 'manager' else 'office_staff' end;
    update public.employee_role_assignments assignment
    set is_active=false,effective_through=current_date,ended_at=now(),ended_by=new.user_id
    from public.workforce_roles workforce_role
    where assignment.business_id=new.business_id and assignment.employee_id=v_employee_id and assignment.is_active
      and workforce_role.business_id=assignment.business_id and workforce_role.id=assignment.workforce_role_id
      and workforce_role.role_key in ('owner','manager','office_staff') and workforce_role.id<>v_role_id;
    insert into public.employee_role_assignments(business_id,employee_id,workforce_role_id,assigned_by)
    values(new.business_id,v_employee_id,v_role_id,new.user_id) on conflict do nothing;
  end if;
  return new;
end $$;
