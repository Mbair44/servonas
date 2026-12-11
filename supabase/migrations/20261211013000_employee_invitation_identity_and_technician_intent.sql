-- Jira #128/#129: bind invitations to the tenant employee and retain explicit
-- technician intent until the invited identity has accepted.
-- Version 20261211013000 is unique across origin/main and active pending releases.
alter table public.business_invitations
  add column if not exists employee_id uuid,
  add column if not exists technician_access_requested boolean not null default false,
  add column if not exists revoked_at timestamptz;

alter table public.business_invitations
  drop constraint if exists business_invitations_employee_fk;
alter table public.business_invitations
  add constraint business_invitations_employee_fk
  foreign key (business_id, employee_id)
  references public.employees(business_id, id)
  on delete set null (employee_id);

create index if not exists business_invitations_employee_idx
  on public.business_invitations(business_id, employee_id)
  where employee_id is not null;

-- Preserve the existing acceptance safeguards: authenticated caller, locked
-- unaccepted/unexpired invitation, invited-email identity, and membership role
-- protection. Employee/account conflicts abort the function transaction.
create or replace function public.accept_business_invitation(p_token uuid)
returns table(business_id uuid, business_slug text)
language plpgsql security definer set search_path=public as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_inv public.business_invitations;
  v_employee public.employees;
  v_profile public.technician_profiles;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select lower(nullif(trim(u.email),'')) into v_email from auth.users u where u.id=v_user;
  select inv.* into v_inv
  from public.business_invitations inv
  where inv.token=p_token and inv.revoked_at is null and inv.expires_at>now()
  for update;
  if v_inv.id is null then raise exception 'Invitation is invalid or expired'; end if;
  if v_email is null or v_inv.email is null or lower(trim(v_inv.email)) is distinct from v_email then
    raise exception 'Sign in with the invited email address';
  end if;
  if v_inv.accepted_at is not null then
    if v_inv.accepted_by is distinct from v_user then
      raise exception 'Invitation has already been accepted by another account';
    end if;
    return query select b.id as business_id,b.slug as business_slug
      from public.businesses as b where b.id=v_inv.business_id;
    return;
  end if;

  if v_inv.employee_id is not null then
    select * into v_employee
    from public.employees as employee
    where employee.business_id=v_inv.business_id and employee.id=v_inv.employee_id
    for update;
    if v_employee.id is null then raise exception 'The invited employee no longer exists'; end if;
    if v_employee.auth_user_id is not null and v_employee.auth_user_id<>v_user then
      raise exception 'The invited employee is already linked to another account';
    end if;
    if v_inv.technician_access_requested then
      if v_employee.employee_type is distinct from 'technician' then
        raise exception 'Technician access is not enabled for this employee role';
      end if;
      select * into v_profile from public.technician_profiles as profile
      where profile.business_id=v_inv.business_id and profile.member_user_id=v_user
      for update;
      if v_profile.id is not null and v_profile.employee_id is not null and v_profile.employee_id<>v_employee.id then
        raise exception 'Technician access is linked to a different employee';
      end if;
      select * into v_profile from public.technician_profiles as profile
      where profile.business_id=v_inv.business_id and profile.employee_id=v_employee.id
      for update;
      if v_profile.id is not null and v_profile.member_user_id<>v_user then
        raise exception 'The employee already has technician access for another account';
      end if;
    end if;
  end if;

  insert into public.business_members as member(business_id,user_id,role)
  values(v_inv.business_id,v_user,v_inv.role)
  on conflict on constraint business_members_pkey
  do update set role=case
    when member.role='owner' then 'owner'
    when member.role='admin' and excluded.role in ('manager','staff') then 'admin'
    when member.role='manager' and excluded.role='staff' then 'manager'
    else excluded.role
  end;

  if v_inv.employee_id is not null then
    update public.employees as employee set auth_user_id=v_user,updated_at=now()
    where employee.business_id=v_inv.business_id and employee.id=v_inv.employee_id and employee.auth_user_id is null;
    update public.employee_onboarding as onboarding set invitation_accepted=true,status='account_accepted',updated_at=now()
    where onboarding.business_id=v_inv.business_id and onboarding.employee_id=v_inv.employee_id;
    if v_inv.technician_access_requested then
      insert into public.technician_profiles as profile(business_id,member_user_id,employee_id,display_name,phone,created_by,updated_by)
      values(v_inv.business_id,v_user,v_inv.employee_id,
        coalesce(nullif(trim(v_employee.preferred_name),''),trim(v_employee.first_name||' '||v_employee.last_name)),
        v_employee.phone,v_user,v_user)
      on conflict (business_id,member_user_id) do update
        set employee_id=excluded.employee_id,updated_at=now()
        where profile.employee_id is null or profile.employee_id=excluded.employee_id;
      select * into v_profile from public.technician_profiles as profile
      where profile.business_id=v_inv.business_id and profile.member_user_id=v_user
      for update;
      if v_profile.employee_id is distinct from v_employee.id then
        raise exception 'Technician access is linked to a different employee';
      end if;
      update public.employee_onboarding as onboarding set field_worker_access_configured=true,updated_at=now()
      where onboarding.business_id=v_inv.business_id and onboarding.employee_id=v_inv.employee_id;
    end if;
  end if;

  update public.business_invitations as inv
  set accepted_by=v_user,accepted_at=now()
  where inv.id=v_inv.id and inv.business_id=v_inv.business_id;
  return query select b.id as business_id,b.slug as business_slug
    from public.businesses as b where b.id=v_inv.business_id;
end $$;
revoke all on function public.accept_business_invitation(uuid) from public,anon;
grant execute on function public.accept_business_invitation(uuid) to authenticated;
