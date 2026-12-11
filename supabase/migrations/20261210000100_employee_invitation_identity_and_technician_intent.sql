-- Jira #128/#129: bind invitations to the tenant employee and retain explicit
-- technician intent until the invited identity has accepted.
alter table public.business_invitations
  add column if not exists employee_id uuid,
  add column if not exists technician_access_requested boolean not null default false;

alter table public.business_invitations
  drop constraint if exists business_invitations_employee_fk;
alter table public.business_invitations
  add constraint business_invitations_employee_fk
  foreign key (business_id, employee_id)
  references public.employees(business_id, id)
  on delete set null;

create index if not exists business_invitations_employee_idx
  on public.business_invitations(business_id, employee_id)
  where employee_id is not null;

-- Never copy auth profile names over authoritative employee data. Existing
-- incomplete employees are deliberately left unchanged.
create or replace function public.accept_business_invitation(p_token uuid)
returns table(business_id uuid, business_slug text)
language plpgsql security definer set search_path=public as $$
declare v_user uuid:=auth.uid(); v_email text; v_inv public.business_invitations; v_employee public.employees;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select lower(email) into v_email from auth.users where id=v_user;
  select * into v_inv from public.business_invitations where token=p_token and accepted_at is null and expires_at>now() for update;
  if v_inv.id is null then raise exception 'Invitation is invalid or expired'; end if;
  if lower(v_inv.email)<>v_email then raise exception 'Sign in with the invited email address'; end if;
  insert into public.business_members as member(business_id,user_id,role) values(v_inv.business_id,v_user,v_inv.role)
    on conflict on constraint business_members_pkey do update set role=case when member.role in ('owner','admin') then member.role else excluded.role end;
  if v_inv.employee_id is not null then
    select * into v_employee from public.employees where business_id=v_inv.business_id and id=v_inv.employee_id for update;
    if v_employee.id is null then raise exception 'The invited employee no longer exists'; end if;
    update public.employees set auth_user_id=v_user,updated_at=now() where business_id=v_inv.business_id and id=v_inv.employee_id and auth_user_id is null;
    update public.employee_onboarding set invitation_accepted=true,status='account_accepted',updated_at=now()
      where business_id=v_inv.business_id and employee_id=v_inv.employee_id;
    if v_inv.technician_access_requested then
      insert into public.technician_profiles(business_id,member_user_id,employee_id,display_name,phone,created_by,updated_by)
      values(v_inv.business_id,v_user,v_inv.employee_id,coalesce(nullif(trim(v_employee.preferred_name),''),trim(v_employee.first_name||' '||v_employee.last_name)),v_employee.phone,v_user,v_user)
      on conflict (business_id,member_user_id) do update set employee_id=coalesce(technician_profiles.employee_id,excluded.employee_id),updated_at=now();
      update public.employee_onboarding set field_worker_access_configured=true,updated_at=now()
        where business_id=v_inv.business_id and employee_id=v_inv.employee_id;
    end if;
  end if;
  update public.business_invitations set accepted_by=v_user,accepted_at=now() where id=v_inv.id;
  return query select b.id,b.slug from public.businesses b where b.id=v_inv.business_id;
end $$;
revoke all on function public.accept_business_invitation(uuid) from public;
grant execute on function public.accept_business_invitation(uuid) to authenticated;
