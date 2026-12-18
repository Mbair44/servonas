\set ON_ERROR_STOP on
-- Runs after the complete disposable Supabase migration chain and Phase 1 harness.
update public.secure_foundation_rollout_control set paused=false where id=true;
insert into auth.users(id,email,email_confirmed_at) values
 ('a0000000-0000-4000-8000-000000000011','phase2-owner@example.com',now()),
 ('a0000000-0000-4000-8000-000000000012','phase2-other@example.com',now()),
 ('a0000000-0000-4000-8000-000000000013','phase2-failure@example.com',now()),
 ('a0000000-0000-4000-8000-000000000014','phase2-unverified@example.com',null),
 ('a0000000-0000-4000-8000-000000000015','phase2-race-a@example.com',now()),
 ('a0000000-0000-4000-8000-000000000016','phase2-race-b@example.com',now());
create table secure_test.phase2_members as select to_jsonb(m) as row from public.business_members m;
create table secure_test.phase2_entitlements as select to_jsonb(e) as row from public.business_entitlements e;
select secure_test.ok(not has_function_privilege('anon','public.phase2d_publish_website(uuid,boolean,text)','execute')
 and not has_function_privilege('anon','public.provision_customer_onboarding(text,text)','execute'),
 'phase2 anonymous execution denied');
select secure_test.ok(not has_function_privilege('authenticated','public.phase2c_require_manager(uuid)','execute'),
 'phase2 internal manager check not exposed');
select secure_test.ok(not exists(
 select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname like 'phase2d_%'
 and (p.proconfig is null or not ('search_path=""'=any(p.proconfig)))
),'phase2d secure search paths');
select secure_test.ok(not has_table_privilege('authenticated','public.platform_website_subdomains','insert')
 and not has_table_privilege('anon','public.platform_website_subdomains','select')
 and (select relrowsecurity from pg_class where oid='public.platform_website_subdomains'::regclass),
 'subdomain registry RLS and grants');
set request.jwt.claim.sub='a0000000-0000-4000-8000-000000000014';
select secure_test.denied($q$select public.provision_customer_onboarding('Unverified','new')$q$,'unverified provisioning denied');
create function secure_test.fail_onboarding() returns trigger language plpgsql as $$
begin raise exception 'injected onboarding failure'; end $$;
create trigger fail_onboarding before insert on public.customer_onboarding
 for each row execute function secure_test.fail_onboarding();
set request.jwt.claim.sub='a0000000-0000-4000-8000-000000000013';
select secure_test.denied($q$select public.provision_customer_onboarding('Rollback Test','new')$q$,
 'provisioning failure rejected','P0001');
drop trigger fail_onboarding on public.customer_onboarding;
select secure_test.ok(not exists(select 1 from public.business_members where user_id=auth.uid())
 and not exists(select 1 from public.businesses where owner_user_id=auth.uid()),
 'provisioning rollback leaves no workspace or membership');
set request.jwt.claim.sub='a0000000-0000-4000-8000-000000000011';
