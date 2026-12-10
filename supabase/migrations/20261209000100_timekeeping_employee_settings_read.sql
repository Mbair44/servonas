-- Jira #49: let an eligible employee read only their tenant's timekeeping
-- configuration. Settings writes remain owner/admin-only.

create policy "active employees read own timekeeping settings"
on public.business_timekeeping_settings
for select
to authenticated
using (
  exists (
    select 1
    from public.employees e
    join public.business_members m
      on m.business_id = e.business_id
     and m.user_id = auth.uid()
    where e.business_id = business_timekeeping_settings.business_id
      and e.auth_user_id = auth.uid()
      and e.is_active = true
  )
);
