-- Mobile technicians can read every job in their tenant. Mutation policies stay assignment-scoped.
create or replace function public.is_active_business_technician(p_business_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
  select exists (select 1 from public.technician_profiles t
    where t.business_id=p_business_id and t.member_user_id=auth.uid()
      and t.is_active=true and t.is_technician=true);
$$;
revoke all on function public.is_active_business_technician(uuid) from public;
grant execute on function public.is_active_business_technician(uuid) to authenticated,service_role;

drop policy if exists "office and assigned technicians view jobs" on public.jobs;
create policy "office and mobile technicians view jobs" on public.jobs for select to authenticated using (
  public.has_business_role(business_id,array['owner','admin','manager']) or public.is_active_business_technician(business_id)
);
drop policy if exists "office and assigned technicians view customers" on public.customers;
create policy "office and mobile technicians view customers" on public.customers for select to authenticated using (
  public.has_business_role(business_id,array['owner','admin','manager']) or public.is_active_business_technician(business_id)
);
drop policy if exists "office and assigned technicians view locations" on public.service_locations;
create policy "office and mobile technicians view locations" on public.service_locations for select to authenticated using (
  public.has_business_role(business_id,array['owner','admin','manager']) or public.is_active_business_technician(business_id)
);
drop policy if exists "office and assigned technicians view job notes" on public.job_notes;
create policy "office and mobile technicians view job notes" on public.job_notes for select to authenticated using (
  public.has_business_role(business_id,array['owner','admin','manager']) or public.is_active_business_technician(business_id)
);
