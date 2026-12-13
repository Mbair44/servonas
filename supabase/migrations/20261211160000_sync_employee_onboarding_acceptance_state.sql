-- Jira #128/#130 hotfix: make the onboarding checklist reflect authoritative
-- membership and invitation acceptance after employee-bound acceptance.
-- Reconcile only checklist facts for already accepted, employee-bound
-- invitations. This does not create memberships, grant access, or alter roles.
update public.employee_onboarding onboarding
set invitation_accepted=true,
    workspace_role_assigned=true,
    status=case when onboarding.status in ('not_started','invited') then 'account_accepted' else onboarding.status end,
    updated_at=now()
where exists (
  select 1 from public.business_invitations invitation
  join public.employees employee on employee.business_id=invitation.business_id and employee.id=invitation.employee_id
  join public.business_members member on member.business_id=employee.business_id and member.user_id=employee.auth_user_id
  where invitation.business_id=onboarding.business_id
    and invitation.employee_id=onboarding.employee_id
    and invitation.accepted_at is not null
    and invitation.accepted_by=employee.auth_user_id
    and invitation.revoked_at is null
);

create or replace function public.accept_business_invitation(p_token uuid)
returns table(business_id uuid, business_slug text)
language plpgsql security definer set search_path=public as $$
declare
  v_user uuid := auth.uid(); v_email text; v_inv public.business_invitations;
  v_employee public.employees; v_profile public.technician_profiles;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select lower(nullif(trim(u.email),'')) into v_email from auth.users u where u.id=v_user;
  select inv.* into v_inv from public.business_invitations inv
  where inv.token=p_token and inv.revoked_at is null and inv.expires_at>now() for update;
  if v_inv.id is null then raise exception 'Invitation is invalid or expired'; end if;
  if v_email is null or v_inv.email is null or lower(trim(v_inv.email)) is distinct from v_email then
    raise exception 'Sign in with the invited email address';
  end if;
  if v_inv.accepted_at is not null then
    if v_inv.accepted_by is distinct from v_user then raise exception 'Invitation has already been accepted by another account'; end if;
    return query select b.id,b.slug from public.businesses b where b.id=v_inv.business_id; return;
  end if;
  if v_inv.employee_id is not null then
    select * into v_employee from public.employees e where e.business_id=v_inv.business_id and e.id=v_inv.employee_id for update;
    if v_employee.id is null then raise exception 'The invited employee no longer exists'; end if;
    if v_employee.auth_user_id is not null and v_employee.auth_user_id<>v_user then raise exception 'The invited employee is already linked to another account'; end if;
    if v_inv.technician_access_requested then
      if v_employee.employee_type is distinct from 'technician' then raise exception 'Technician access is not enabled for this employee role'; end if;
      select * into v_profile from public.technician_profiles p where p.business_id=v_inv.business_id and p.member_user_id=v_user for update;
      if v_profile.id is not null and v_profile.employee_id is not null and v_profile.employee_id<>v_employee.id then raise exception 'Technician access is linked to a different employee'; end if;
      select * into v_profile from public.technician_profiles p where p.business_id=v_inv.business_id and p.employee_id=v_employee.id for update;
      if v_profile.id is not null and v_profile.member_user_id<>v_user then raise exception 'The employee already has technician access for another account'; end if;
    end if;
  end if;
  insert into public.business_members as member(business_id,user_id,role) values(v_inv.business_id,v_user,v_inv.role)
  on conflict on constraint business_members_pkey do update set role=case
    when member.role='owner' then 'owner'
    when member.role='admin' and excluded.role in ('manager','staff') then 'admin'
    when member.role='manager' and excluded.role='staff' then 'manager'
    else excluded.role end;
  if v_inv.employee_id is not null then
    update public.employees as employee set auth_user_id=v_user,updated_at=now()
    where employee.business_id=v_inv.business_id and employee.id=v_inv.employee_id and employee.auth_user_id is null;
    update public.employee_onboarding as onboarding
    set invitation_accepted=true,workspace_role_assigned=true,status='account_accepted',updated_at=now()
    where onboarding.business_id=v_inv.business_id and onboarding.employee_id=v_inv.employee_id;
    if v_inv.technician_access_requested then
      insert into public.technician_profiles as profile(business_id,member_user_id,employee_id,display_name,phone,created_by,updated_by)
      values(v_inv.business_id,v_user,v_inv.employee_id,coalesce(nullif(trim(v_employee.preferred_name),''),trim(v_employee.first_name||' '||v_employee.last_name)),v_employee.phone,v_user,v_user)
      on conflict on constraint technician_profiles_business_member_unique do update set employee_id=excluded.employee_id,updated_at=now() where profile.employee_id is null or profile.employee_id=excluded.employee_id;
      select * into v_profile from public.technician_profiles p where p.business_id=v_inv.business_id and p.member_user_id=v_user for update;
      if v_profile.employee_id is distinct from v_employee.id then raise exception 'Technician access is linked to a different employee'; end if;
      update public.employee_onboarding as onboarding
      set field_worker_access_configured=true,updated_at=now()
      where onboarding.business_id=v_inv.business_id and onboarding.employee_id=v_inv.employee_id;
    end if;
  end if;
  update public.business_invitations as invitation
  set accepted_by=v_user,accepted_at=now()
  where invitation.id=v_inv.id and invitation.business_id=v_inv.business_id;
  return query select b.id,b.slug from public.businesses b where b.id=v_inv.business_id;
end $$;
revoke all on function public.accept_business_invitation(uuid) from public,anon;
grant execute on function public.accept_business_invitation(uuid) to authenticated;
