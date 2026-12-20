-- Roles are created by the test harness.
create schema auth;
create table auth.users(id uuid primary key,deleted_at timestamptz,banned_until timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated,anon;
grant execute on function auth.uid() to authenticated,anon;
create table public.businesses(id uuid primary key,owner_user_id uuid,is_deleted boolean not null default false);
create table public.business_members(business_id uuid,user_id uuid,role text);
create table public.employees(business_id uuid,auth_user_id uuid,is_active boolean not null);
create function public.booking_notification_workspace_role(p_business uuid,p_user uuid)
returns text language sql stable security definer set search_path=public,pg_temp as $$
 select case when b.owner_user_id=p_user then 'owner' else m.role end
 from businesses b
 join auth.users u on u.id=p_user and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 left join business_members m on m.business_id=b.id and m.user_id=p_user
 where b.id=p_business and not b.is_deleted
 and (b.owner_user_id=p_user or m.role in ('owner','admin','manager','staff'))
 and not exists(select 1 from employees e where e.business_id=b.id and e.auth_user_id=p_user and not e.is_active)
$$;
revoke all on function public.booking_notification_workspace_role(uuid,uuid) from public,anon,authenticated;
