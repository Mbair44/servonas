-- CI-only legacy provisioning fixture. The hosted rollout requires an owner to
-- provision an approved administrator and review these existing policies.
-- No production migration imports this file.
-- These two hosted legacy relations have no tracked CREATE TABLE in the
-- historical chain. Only their policy-bearing identity is needed here.
create table public.rental_agreements(id uuid primary key);
create table public.agreement_acceptances(id uuid primary key);
alter table public.rental_agreements enable row level security;
alter table public.agreement_acceptances enable row level security;
create table public.admin_users(user_id uuid primary key references auth.users(id));
insert into auth.users(id,email,email_confirmed_at)
 values('17100000-0000-4000-8000-000000000001','jira171-fixture@example.invalid',now());
insert into public.admin_users(user_id) values('17100000-0000-4000-8000-000000000001');
do $$
declare target record;
begin
 for target in select * from (values
  ('agreement_acceptances','admins manage agreement acceptances'),
  ('blocked_dates','admins manage blocked dates'),
  ('booking_items','admins manage booking items'),
  ('bookings','admins manage bookings'),
  ('inventory_items','admins manage inventory'),
  ('payments','admins manage payments'),
  ('rental_agreements','admins manage agreements')
 ) as policies(table_name,policy_name) loop
  execute format('create policy %I on public.%I for all to authenticated using (exists(select 1 from public.admin_users a where a.user_id=auth.uid())) with check (exists(select 1 from public.admin_users a where a.user_id=auth.uid()))',target.policy_name,target.table_name);
 end loop;
end;$$;
