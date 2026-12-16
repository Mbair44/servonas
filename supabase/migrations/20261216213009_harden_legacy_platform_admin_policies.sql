-- Replace only the seven verified legacy platform predicates. Abort if any
-- policy has drifted so tenant predicates or policy attributes cannot be lost.
begin;
set local lock_timeout = '5s';
lock table public.agreement_acceptances, public.blocked_dates,
  public.booking_items, public.bookings, public.inventory_items,
  public.payments, public.rental_agreements in access exclusive mode;

do $$
declare
  target record;
  existing record;
  expected text := '(exists(select1fromadmin_usersawhere(a.user_id=auth.uid())))';
begin
  if to_regprocedure('public.is_servonas_platform_admin()') is null
    or to_regprocedure('public.platform_admin_entitlement_verified()') is null then
    raise exception 'Explicit platform administrator entitlement migration is required';
  end if;
  if not exists (
    select 1 from pg_proc
    where oid = 'public.is_servonas_platform_admin()'::regprocedure
      and prosecdef and prosrc like '%platform_admin_entitlement_verified%'
  ) then
    raise exception 'Platform administrator guard has not been hardened';
  end if;

  for target in
    select * from (values
      ('agreement_acceptances', 'admins manage agreement acceptances'),
      ('blocked_dates', 'admins manage blocked dates'),
      ('booking_items', 'admins manage booking items'),
      ('bookings', 'admins manage bookings'),
      ('inventory_items', 'admins manage inventory'),
      ('payments', 'admins manage payments'),
      ('rental_agreements', 'admins manage agreements')
    ) as policies(table_name, policy_name)
  loop
    select * into existing from pg_policies
    where schemaname = 'public' and tablename = target.table_name
      and policyname = target.policy_name;
    if not found then
      raise exception 'Missing policy %.%', target.table_name, target.policy_name;
    end if;
    if existing.cmd <> 'ALL' or existing.permissive <> 'PERMISSIVE'
      or existing.roles <> array['authenticated']::name[]
      or replace(regexp_replace(lower(coalesce(existing.qual, '')), '[[:space:]]', '', 'g'), 'public.admin_users', 'admin_users') <> expected
      or replace(regexp_replace(lower(coalesce(existing.with_check, '')), '[[:space:]]', '', 'g'), 'public.admin_users', 'admin_users') <> expected then
      raise exception 'Unexpected policy definition %.%', target.table_name, target.policy_name;
    end if;
    execute format(
      'alter policy %I on public.%I using (public.is_servonas_platform_admin()) with check (public.is_servonas_platform_admin())',
      target.policy_name, target.table_name
    );
  end loop;
end;
$$;
commit;
