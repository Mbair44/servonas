-- Provision explicitly approved Auth user IDs in public.admin_users as the
-- database owner before applying. Never infer grants from email or metadata.
begin;
lock table public.admin_users in share row exclusive mode;

do $$
begin
  if not exists (
    select 1
    from public.admin_users a
    join auth.users u on u.id = a.user_id
    where u.email_confirmed_at is not null
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
  ) then
    raise exception 'Provision at least one approved, active platform administrator in public.admin_users before applying this migration';
  end if;
end;
$$;

-- Only database-owner administration may change platform entitlements.
-- RLS does not protect TRUNCATE, so remove table privileges as well.
alter table public.admin_users enable row level security;
revoke all on table public.admin_users from public, anon, authenticated, service_role;
grant select on table public.admin_users to authenticated;

create or replace function public.platform_admin_entitlement_verified()
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.admin_users a
    join auth.users u on u.id = a.user_id
    where a.user_id = auth.uid()
      and u.email_confirmed_at is not null
      and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
  );
$$;
revoke all on function public.platform_admin_entitlement_verified() from public, anon;
grant execute on function public.platform_admin_entitlement_verified() to authenticated, service_role;

create or replace function public.is_servonas_platform_admin()
returns boolean
language sql stable security definer set search_path = '' as $$
  select public.platform_admin_entitlement_verified();
$$;
revoke all on function public.is_servonas_platform_admin() from public, anon;
grant execute on function public.is_servonas_platform_admin() to authenticated, service_role;
commit;
