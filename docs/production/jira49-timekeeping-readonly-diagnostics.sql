-- Jira #49 production diagnostics. Read-only; never invokes a punch RPC.
-- Run in the Supabase SQL editor as a privileged diagnostic role.

select current_database() as database_name, current_user as execution_role,
       current_setting('server_version') as postgres_version;

select id, name, slug, owner_user_id
from public.businesses
where id = 'cb25acc0-3623-4c06-9041-89a88f4ad6ed';

select id, business_id, auth_user_id, preferred_name, email, is_active
from public.employees
where id = '1d76ef39-d884-40e9-818e-b6bd85896e6b';

select business_id, user_id, role
from public.business_members
where business_id = 'cb25acc0-3623-4c06-9041-89a88f4ad6ed'
  and user_id = 'caff64e8-d9d9-4ad9-8d1b-129aec9c3487';

select business_id, enabled, time_zone, workweek_start_day,
       workweek_start_time, pay_period_cadence, pay_period_anchor_date,
       weekly_overtime_threshold_minutes, capture_punch_location
from public.business_timekeeping_settings
where business_id = 'cb25acc0-3623-4c06-9041-89a88f4ad6ed';

select c.relname as table_name, c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as force_rls
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('employees', 'business_members',
                    'business_timekeeping_settings', 'time_shifts',
                    'time_breaks', 'time_punch_events');

select schemaname, tablename, policyname, permissive, roles, cmd,
       qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('employees', 'business_members',
                    'business_timekeeping_settings', 'time_shifts',
                    'time_breaks', 'time_punch_events')
order by tablename, policyname;

select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('employees', 'business_timekeeping_settings')
  and grantee in ('authenticated', 'anon', 'service_role')
order by table_name, grantee, privilege_type;

select n.nspname as schema_name, p.proname,
       pg_get_function_identity_arguments(p.oid) as arguments,
       p.prosecdef as security_definer,
       p.proowner,
       pg_get_userbyid(p.proowner) as owner_name,
       pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('timekeeping_employee', 'timekeeping_clock_in',
                    'timekeeping_clock_out', 'timekeeping_break')
order by p.proname;

select routine_schema, routine_name, privilege_type, grantee
from information_schema.routine_privileges
where routine_schema = 'public'
  and routine_name in ('timekeeping_employee', 'timekeeping_clock_in',
                       'timekeeping_clock_out', 'timekeeping_break')
order by routine_name, grantee, privilege_type;

-- Authenticated-role read simulation. This transaction is rolled back and
-- performs no writes or punch RPC calls. If SET ROLE is unavailable in the
-- SQL editor, run the same two SELECTs through PostgREST with the employee's
-- authenticated session instead.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub',
                  'caff64e8-d9d9-4ad9-8d1b-129aec9c3487', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select auth.uid() as simulated_auth_uid, auth.role() as simulated_auth_role;

select id, business_id, auth_user_id, preferred_name, is_active
from public.employees
where business_id = 'cb25acc0-3623-4c06-9041-89a88f4ad6ed'
  and auth_user_id = auth.uid()
  and is_active = true;

select business_id, enabled, time_zone, workweek_start_day,
       workweek_start_time, weekly_overtime_threshold_minutes
from public.business_timekeeping_settings
where business_id = 'cb25acc0-3623-4c06-9041-89a88f4ad6ed';
rollback;
