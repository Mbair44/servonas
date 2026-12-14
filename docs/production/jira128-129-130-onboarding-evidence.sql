-- Read-only production evidence for Copper State Bounce synthetic employees.
-- Run in the NRS Rentals Supabase SQL Editor. No data is changed.
-- First result: verify live columns and types against the repository migrations.
select table_name, column_name, data_type
from information_schema.columns
where table_schema = 'public'
  and table_name in ('businesses', 'employees', 'business_members',
    'business_invitations', 'employee_role_assignments', 'workforce_roles',
    'technician_profiles', 'employee_onboarding')
order by table_name, ordinal_position;

-- Second result: one row per target employee. JSON objects preserve the exact
-- live record, including profile fields and onboarding flags. Invitation tokens
-- and authentication secrets are deliberately omitted.
with tenant as (
  select id, slug, name from public.businesses
  where lower(name) = lower('Copper State Bounce')
), target as (
  select e.* from public.employees e join tenant t on t.id = e.business_id
  where e.employee_number in ('1009','1010','1011','1012','1014','1015')
), report as (
  select t.slug as business_slug, e.id as employee_id,
    e.employee_number, e.employee_type, e.employment_status, e.is_active,
    e.first_name, e.last_name, e.preferred_name, e.legal_name,
    e.email, e.phone, e.job_title, e.auth_user_id,
    (select jsonb_build_object('id', u.id, 'email', u.email,
      'email_confirmed_at', u.email_confirmed_at, 'created_at', u.created_at)
      from auth.users u where u.id = e.auth_user_id) as linked_auth_user,
    (select coalesce(jsonb_agg(jsonb_build_object('id', u.id,
      'email', u.email, 'email_confirmed_at', u.email_confirmed_at,
      'created_at', u.created_at)), '[]'::jsonb)
      from auth.users u where lower(u.email) = lower(e.email))
      as auth_users_with_employee_email,
    (select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id,
      'role', m.role) order by m.role), '[]'::jsonb)
      from public.business_members m
      where m.business_id = e.business_id and m.user_id = e.auth_user_id)
      as business_memberships,
    (select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'email', i.email, 'employee_id', i.employee_id,
      'role', i.role, 'technician_access_requested', i.technician_access_requested,
      'created_at', i.created_at, 'expires_at', i.expires_at,
      'accepted_at', i.accepted_at, 'accepted_by', i.accepted_by,
      'revoked_at', i.revoked_at) order by i.created_at desc), '[]'::jsonb)
      from public.business_invitations i
      where i.business_id = e.business_id
        and (i.employee_id = e.id or lower(i.email) = lower(e.email)))
      as invitations,
    (select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'role_id', a.workforce_role_id, 'role_name', r.name,
      'role_key', r.role_key, 'is_active', a.is_active,
      'effective_from', a.effective_from, 'effective_through', a.effective_through,
      'assigned_at', a.assigned_at, 'ended_at', a.ended_at)
      order by a.assigned_at), '[]'::jsonb)
      from public.employee_role_assignments a
      join public.workforce_roles r on r.id = a.workforce_role_id
        and r.business_id = a.business_id
      where a.business_id = e.business_id and a.employee_id = e.id)
      as workforce_role_history,
    (select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]'::jsonb)
      from public.technician_profiles p
      where p.business_id = e.business_id and
        (p.employee_id = e.id or p.member_user_id = e.auth_user_id))
      as technician_profiles,
    (select to_jsonb(o) from public.employee_onboarding o
      where o.business_id = e.business_id and o.employee_id = e.id)
      as onboarding
  from target e join tenant t on t.id = e.business_id
)
select * from report order by employee_number;
