\set ON_ERROR_STOP on
create schema secure_test;
create table secure_test.assertions(label text primary key);
create function secure_test.ok(condition boolean,label text) returns void language plpgsql as $$
begin
 if condition is distinct from true then raise exception 'FAIL: %',label; end if;
 insert into secure_test.assertions values(label);
end $$;
create function secure_test.denied(statement text,label text,expected text default '42501')
returns void language plpgsql as $$
begin
 begin execute statement;
 exception when others then
  if sqlstate<>expected then raise exception 'Unexpected SQLSTATE % for %: %',sqlstate,label,sqlerrm; end if;
  perform secure_test.ok(true,label); return;
 end;
 raise exception 'Expected rejection: %',label;
end $$;
create table secure_test.existing_businesses as select id from public.businesses;
create table secure_test.existing_members as select to_jsonb(m) as row from public.business_members m;
create table secure_test.existing_entitlements as select to_jsonb(e) as row from public.business_entitlements e;
select secure_test.ok(exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname='create_anonymous_website_first_workspace'),'original provisioner exists');
select secure_test.ok(not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname='create_anonymous_website_first_workspace'
 and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE')
 or not has_function_privilege('service_role',p.oid,'EXECUTE'))),'original effective ACL');
select secure_test.ok(not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 where n.nspname='public' and p.proname='create_anonymous_website_first_workspace'
 and a.grantee=0 and a.privilege_type='EXECUTE'),'original PUBLIC ACL');
select secure_test.ok((select paused from public.secure_foundation_rollout_control where id),'rollout starts paused');
select secure_test.ok(not has_table_privilege('authenticated','public.secure_foundation_rollout_control','UPDATE')
 and not has_table_privilege('anon','public.secure_foundation_rollout_control','SELECT')
 and has_table_privilege('service_role','public.secure_foundation_rollout_control','SELECT'),'rollout ACL');
set role anon;
do $$ begin
 begin
  perform public.create_anonymous_website_first_workspace('Test','acl-test','test@example.com','4805550123','Mesa','AZ','','Test',array['Rental'],'event-party-rentals-website',null,'existing_domain','example.com');
  raise exception 'Anonymous direct call succeeded';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select secure_test.ok(true,'anon direct execution rejected');
set role authenticated;
do $$ begin
 begin
  perform public.create_anonymous_website_first_workspace('Test','acl-test','test@example.com','4805550123','Mesa','AZ','','Test',array['Rental'],'event-party-rentals-website',null,'existing_domain','example.com');
  raise exception 'Authenticated direct call succeeded';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select secure_test.ok(true,'authenticated direct execution rejected');
insert into auth.users(id,email,email_confirmed_at) values
 ('a0000000-0000-4000-8000-000000000001','secure-owner@example.com',now()),
 ('a0000000-0000-4000-8000-000000000002','secure-other@example.com',now()),
 ('a0000000-0000-4000-8000-000000000003','secure-unverified@example.com',null);
set role service_role;
select (public.provision_website_builder_draft(repeat('9',64),repeat('f',64),
 'Trusted Test','secure-trusted-test','secure-owner@example.com','4805550123','Mesa','AZ','',
 'Test description',array['Event rentals'],'event-party-rentals-website',null,'existing_domain','example.com',null)).id;
reset role;
select secure_test.ok(exists(select 1 from public.website_builder_drafts where token_hash=repeat('9',64)),'trusted wrapper succeeds');
create function secure_test.provision(token text,slug text) returns uuid language sql as $$
 select (public.provision_website_builder_draft(repeat(token,64),repeat('f',64),
 'Security Test',slug,'secure-owner@example.com','4805550123','Mesa','AZ','',
 'Test description',array['Event rentals'],'event-party-rentals-website',null,
 'existing_domain','example.com',null)).id
$$;
select secure_test.ok(secure_test.provision('a','secure-test-one') is not null,'provision');
select secure_test.ok(secure_test.provision('a','secure-test-one')=
 (select business_id from public.website_builder_drafts where token_hash=repeat('a',64)),'provision retry');
select secure_test.denied($q$select public.provision_website_builder_draft('invalid',repeat('f',64),
 'Test','invalid-token','secure-owner@example.com','4805550123','Mesa','AZ','','Test',
 array['Rental'],'event-party-rentals-website',null,'existing_domain','example.com',null)$q$,'invalid provision token','22023');
select secure_test.denied($q$select public.provision_website_builder_draft(repeat('a',64),repeat('e',64),
 'Test','changed-request','secure-owner@example.com','4805550123','Mesa','AZ','','Test',
 array['Rental'],'event-party-rentals-website',null,'existing_domain','example.com',null)$q$,'changed request rejected');
select secure_test.ok((select count(*)=1 from public.business_entitlements e join public.businesses b on b.id=e.business_id where b.slug='secure-test-one' and e.entitlement_key='pilot'),'pilot entitlement');
select secure_test.ok((select count(*)=1 from public.business_website_settings w join public.businesses b on b.id=w.business_id where b.slug='secure-test-one' and w.status='draft'),'initial website');
select secure_test.denied($q$select * from public.claim_website_builder_draft(repeat('a',64),'a0000000-0000-4000-8000-000000000002')$q$,'email mismatch');
select secure_test.denied($q$select * from public.claim_website_builder_draft(repeat('a',64),'a0000000-0000-4000-8000-000000000003')$q$,'unverified');
select secure_test.denied($q$select * from public.claim_website_builder_draft('invalid','a0000000-0000-4000-8000-000000000001')$q$,'invalid token');
select * from public.claim_website_builder_draft(repeat('a',64),'a0000000-0000-4000-8000-000000000001');
select secure_test.ok((select count(*)=1 from public.business_members m join public.businesses b on b.id=m.business_id where b.slug='secure-test-one' and m.role='owner' and m.user_id=b.owner_user_id),'owner membership');
select * from public.claim_website_builder_draft(repeat('a',64),'a0000000-0000-4000-8000-000000000001');
select secure_test.ok((select count(*)=1 from public.business_members m join public.businesses b on b.id=m.business_id where b.slug='secure-test-one'),'claim retry');
select secure_test.denied($q$select * from public.claim_website_builder_draft(repeat('a',64),'a0000000-0000-4000-8000-000000000002')$q$,'replay');
select secure_test.provision('b','secure-test-expired');
update public.website_builder_drafts set expires_at=now()-interval '1 second' where token_hash=repeat('b',64);
select secure_test.denied($q$select * from public.claim_website_builder_draft(repeat('b',64),'a0000000-0000-4000-8000-000000000001')$q$,'expired');
select secure_test.provision('1','secure-test-owner-mismatch');
update public.businesses set owner_user_id='a0000000-0000-4000-8000-000000000002' where slug='secure-test-owner-mismatch';
select secure_test.denied($q$select * from public.claim_website_builder_draft(repeat('1',64),'a0000000-0000-4000-8000-000000000001')$q$,'existing owner');
select secure_test.provision('c','secure-test-rollback');
create function secure_test.inject_failure() returns trigger language plpgsql as $$
begin raise exception 'injected failure'; end $$;
create trigger secure_test_fail_member before insert on public.business_members for each row execute function secure_test.inject_failure();
select secure_test.denied($q$select * from public.claim_website_builder_draft(repeat('c',64),'a0000000-0000-4000-8000-000000000001')$q$,'member failure','P0001');
drop trigger secure_test_fail_member on public.business_members;
select secure_test.ok((select owner_user_id is null from public.businesses where slug='secure-test-rollback'),'owner rollback');
select secure_test.ok((select claimed_by_user_id is null from public.website_builder_drafts where token_hash=repeat('c',64)),'draft rollback');
create trigger secure_test_fail_draft before insert on public.website_builder_drafts for each row execute function secure_test.inject_failure();
select secure_test.denied($q$select secure_test.provision('d','secure-test-failed')$q$,'draft failure','P0001');
drop trigger secure_test_fail_draft on public.website_builder_drafts;
select secure_test.ok(not exists(select 1 from public.businesses where slug='secure-test-failed'),'business rollback');
select secure_test.ok(not has_function_privilege('authenticated','public.claim_website_builder_draft(text,uuid)','execute'),'claim ACL');
select secure_test.ok(not has_function_privilege('authenticated','public.provision_website_builder_draft(text,text,text,text,text,text,text,text,text,text,text[],text,text,text,text,uuid)','execute'),'provision ACL');
select secure_test.ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.claim_website_builder_draft(text,uuid)'::regprocedure),'claim definer and search path');
-- A tenant administrator must not promote a pending domain to connected.
insert into public.business_members(business_id,user_id,role)
 select id,'a0000000-0000-4000-8000-000000000002','admin' from public.businesses where slug='secure-test-one';
set role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000002',false);
do $$ begin
 begin
  update public.business_website_settings set custom_domain='secure-test.example',domain_status='connected'
   where business_id=(select id from public.businesses where slug='secure-test-one');
  if found then raise exception 'Unauthorized verification succeeded'; end if;
 exception when insufficient_privilege then return;
 end;
end $$;
reset role;
select secure_test.ok(not exists(select 1 from public.business_website_settings where custom_domain='secure-test.example' and domain_status='connected'),'admin cannot verify');
set role service_role;
update public.business_website_settings set custom_domain='secure-test.example',domain_status='connected'
 where business_id=(select id from public.businesses where slug='secure-test-one');
reset role;
select secure_test.ok(exists(select 1 from public.business_website_settings where custom_domain='secure-test.example' and domain_status='connected'),'trusted verification');
select secure_test.ok(not exists(select 1 from public.business_members m join public.businesses b on b.id=m.business_id where b.slug='secure-test-rollback'),'cross tenant isolation');
set role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',false);
select (public.create_guided_business_workspace('Guided Test','Guided Test','secure-guided-test',
 'secure-owner@example.com','4805550123',null,'123 Test St',null,'Mesa','AZ','85201','US','America/Phoenix')).id;
reset role;
select secure_test.ok(exists(select 1 from public.businesses b join public.business_members m on m.business_id=b.id
 where b.slug='secure-guided-test' and b.owner_user_id=m.user_id and m.role='owner'),'guided owner');
select secure_test.ok(exists(select 1 from public.business_entitlements e join public.businesses b on b.id=e.business_id
 where b.slug='secure-guided-test' and e.entitlement_key='pilot'),'guided entitlement');
select secure_test.ok(not exists(
 (select to_jsonb(m) from public.business_members m join secure_test.existing_businesses b on b.id=m.business_id
  except select row from secure_test.existing_members)
 union all
 (select row from secure_test.existing_members except select to_jsonb(m) from public.business_members m)
),'existing memberships unchanged');
select secure_test.ok(not exists(
 (select to_jsonb(e) from public.business_entitlements e join secure_test.existing_businesses b on b.id=e.business_id
  except select row from secure_test.existing_entitlements)
 union all
 (select row from secure_test.existing_entitlements except select to_jsonb(e) from public.business_entitlements e)
),'existing entitlements unchanged');
select count(*) as executed_assertions from secure_test.assertions;
