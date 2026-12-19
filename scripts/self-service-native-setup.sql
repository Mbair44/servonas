\set ON_ERROR_STOP on
create schema launch_test;
create table launch_test.assertions(label text primary key);
create function launch_test.ok(v boolean,label text) returns void language plpgsql as $$
begin
 if v is distinct from true then raise exception 'FAIL: %',label; end if;
 insert into launch_test.assertions values(label);
end $$;
create function launch_test.denied(statement text,label text,expected text default '42501')
returns void language plpgsql as $$
begin
 begin execute statement;
 exception when others then
  if sqlstate<>expected then raise exception 'Unexpected SQLSTATE % for %: %',sqlstate,label,sqlerrm; end if;
  perform launch_test.ok(true,label); return;
 end;
 raise exception 'Expected rejection: %',label;
end $$;
insert into auth.users(id,email,email_confirmed_at) values
 ('b0000000-0000-4000-8000-000000000011','launch-owner@example.invalid',now()),
 ('b0000000-0000-4000-8000-000000000012','launch-other@example.invalid',now()),
 ('b0000000-0000-4000-8000-000000000013','launch-unverified@example.invalid',null),
 ('b0000000-0000-4000-8000-000000000014','launch-rollback@example.invalid',now()),
 ('b0000000-0000-4000-8000-000000000015','launch-claim@example.invalid',now()),
 ('b0000000-0000-4000-8000-000000000016','launch-remediate@example.invalid',now()),
 ('b0000000-0000-4000-8000-000000000017','launch-website@example.invalid',now());
create table launch_test.existing_members as select to_jsonb(m) row from public.business_members m;
create table launch_test.existing_entitlements as select to_jsonb(e) row from public.business_entitlements e;
select launch_test.ok((select paused from public.secure_foundation_rollout_control where id),'initial rollout paused');
select launch_test.ok(not has_table_privilege('authenticated','public.businesses','insert')
 and not has_table_privilege('anon','public.businesses','insert'),'direct inserts denied');
select launch_test.ok(not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('create_business_workspace','create_guided_business_workspace',
 'create_website_first_workspace_internal','create_anonymous_website_first_workspace','provision_customer_onboarding_internal',
 'provision_website_builder_draft','finalize_self_service_starter','require_self_service_rollout')
 and (has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('anon',p.oid,'execute'))),
 'legacy and internal RPCs denied');
select launch_test.ok(not has_function_privilege('service_role',
 'public.provision_website_builder_draft(text,text,text,text,text,text,text,text,text,text,text[],text,text,text,text,uuid)','execute'),
 'anonymous allocation denied');
select launch_test.ok(not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('provision_customer_onboarding','create_website_first_workspace',
 'finalize_self_service_starter','require_self_service_rollout')
 and (not p.prosecdef or not coalesce(p.proconfig @> array['search_path=""'],false))),
 'secure definer search paths');
set request.jwt.claim.sub='b0000000-0000-4000-8000-000000000011';
select launch_test.denied($q$select public.provision_customer_onboarding('Paused','new')$q$,'paused setup');
select launch_test.denied($q$select public.create_website_first_workspace('Paused','paused','x@example.invalid','4805550123','Mesa','AZ','','',array['Rental'],'event-party-rentals-website',null,'existing_domain','example.invalid')$q$,'paused website setup');
update public.secure_foundation_rollout_control set paused=false where id=true;
set request.jwt.claim.sub='b0000000-0000-4000-8000-000000000013';
select launch_test.denied($q$select public.provision_customer_onboarding('Unverified','new')$q$,'unverified setup');
select launch_test.denied($q$select public.create_website_first_workspace('Unverified','unverified','x@example.invalid','4805550123','Mesa','AZ','','',array['Rental'],'event-party-rentals-website',null,'existing_domain','example.invalid')$q$,'unverified website setup');
create function launch_test.fail_insert() returns trigger language plpgsql as $$begin raise exception 'injected';end $$;
create trigger launch_fail before insert on public.customer_onboarding for each row execute function launch_test.fail_insert();
set request.jwt.claim.sub='b0000000-0000-4000-8000-000000000014';
select launch_test.denied($q$select public.provision_customer_onboarding('Rollback','new')$q$,'injected rollback','P0001');
drop trigger launch_fail on public.customer_onboarding;
select launch_test.ok(not exists(select 1 from public.businesses where owner_user_id=auth.uid())
 and not exists(select 1 from public.business_members where user_id=auth.uid()),'rollback leaves no workspace');
-- A real pre-existing anonymous draft, created only in the disposable database.
select (public.create_anonymous_website_first_workspace('Draft','native-draft','launch-claim@example.invalid',
 '4805550123','Mesa','AZ','','',array['Rental'],'event-party-rentals-website',null,'existing_domain','example.invalid')).id as draft_business \gset
insert into public.website_builder_drafts(token_hash,business_id,source,email,current_step)
 values(repeat('a',64),:'draft_business','event-party-rentals-website','launch-claim@example.invalid','preview');
update public.secure_foundation_rollout_control set paused=true where id=true;
select launch_test.denied(format('select public.claim_website_builder_draft(%L,%L)',repeat('a',64),'b0000000-0000-4000-8000-000000000015'),'paused draft claim');
update public.secure_foundation_rollout_control set paused=false where id=true;
select launch_test.denied(format('select public.claim_website_builder_draft(%L,%L)',repeat('a',64),'b0000000-0000-4000-8000-000000000012'),'wrong draft identity');
select public.claim_website_builder_draft(repeat('a',64),'b0000000-0000-4000-8000-000000000015');
select public.claim_website_builder_draft(repeat('a',64),'b0000000-0000-4000-8000-000000000015');
select launch_test.ok((select count(*)=1 from public.business_entitlements where business_id=:'draft_business'
 and entitlement_key='starter' and status='active'),'claimed draft starter once');
select launch_test.denied(format('select public.claim_website_builder_draft(%L,%L)',repeat('a',64),'b0000000-0000-4000-8000-000000000012'),'draft replay');
