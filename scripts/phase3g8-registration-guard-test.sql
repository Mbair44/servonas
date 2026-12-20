-- Disposable PostgreSQL only. The migration is applied between setup and assertions.
create role anon;
create role authenticated;
create role service_role bypassrls;
create role supabase_auth_admin;
create table public.secure_foundation_rollout_control(id boolean primary key,paused boolean not null);
insert into public.secure_foundation_rollout_control values(true,true);
