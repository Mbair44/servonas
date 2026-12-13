-- Jira #49: expose only the five settings fields required by the employee
-- Time Clock. RLS is row-scoped, so employees do not receive a direct SELECT
-- policy on business_timekeeping_settings. Existing owner/admin access remains.

drop policy if exists "active employees read own timekeeping settings"
on public.business_timekeeping_settings;

create or replace function public.timekeeping_settings_for_employee(
  p_business_id uuid
)
returns table(
  enabled boolean,
  time_zone text,
  workweek_start_day smallint,
  workweek_start_time time,
  weekly_overtime_threshold_minutes integer
)
language sql
security definer
set search_path = public, pg_catalog
as $$
  select
    s.enabled,
    s.time_zone,
    s.workweek_start_day,
    s.workweek_start_time,
    s.weekly_overtime_threshold_minutes
  from public.business_timekeeping_settings s
  where s.business_id = p_business_id
    and exists (
      select 1
      from public.employees e
      join public.business_members m
        on m.business_id = e.business_id
       and m.user_id = auth.uid()
      where e.business_id = p_business_id
        and e.auth_user_id = auth.uid()
        and e.is_active = true
    );
$$;

revoke all on function public.timekeeping_settings_for_employee(uuid) from public;
grant execute on function public.timekeeping_settings_for_employee(uuid) to authenticated;
