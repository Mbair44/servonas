begin;
create or replace function public.guard_collection_permission_change()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.can_collect_cash_check is distinct from old.can_collect_cash_check
     and not public.has_business_role(new.business_id,array['owner','admin']) then
    raise exception 'Only business owners and administrators may change collection permission' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_collection_permission_change() from public,anon,authenticated;
drop trigger if exists technician_collection_permission_guard on public.technician_profiles;
create trigger technician_collection_permission_guard before update of can_collect_cash_check on public.technician_profiles
for each row execute function public.guard_collection_permission_change();
create or replace function public.set_employee_collection_permission(p_business_id uuid,p_employee_id uuid,p_enabled boolean)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_profile public.technician_profiles%rowtype;
begin
  if auth.uid() is null or not public.has_business_role(p_business_id,array['owner','admin']) then
    raise exception 'Only business owners and administrators may change collection permission' using errcode='42501';
  end if;
  select t.* into v_profile from public.technician_profiles t where t.business_id=p_business_id and t.employee_id=p_employee_id for update;
  if not found then raise exception 'Employee does not have technician access' using errcode='P0002'; end if;
  update public.technician_profiles set can_collect_cash_check=coalesce(p_enabled,false),updated_by=auth.uid() where id=v_profile.id and business_id=p_business_id;
  insert into public.business_activity(business_id,actor_user_id,action,entity_type,entity_id,summary)
  values(p_business_id,auth.uid(),case when p_enabled then 'employee_collection_permission_granted' else 'employee_collection_permission_revoked' end,'employee',p_employee_id,case when p_enabled then 'Allowed cash/check collection for employee' else 'Revoked cash/check collection for employee' end);
  return coalesce(p_enabled,false);
end;
$$;
revoke all on function public.set_employee_collection_permission(uuid,uuid,boolean) from public,anon;
grant execute on function public.set_employee_collection_permission(uuid,uuid,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
