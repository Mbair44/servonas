-- Run after test-phase2c-concurrency.sh has created its disposable fixtures.
-- Every assertion raises on failure; no production schema is used.
do $$
begin
 if has_function_privilege('anon','public.phase2c_create_rental(uuid,uuid,text,text,integer,integer)','execute')
 or has_function_privilege('authenticated','public.phase2c_require_manager(uuid)','execute') then
  raise exception 'Unexpected RPC privileges'; end if;
 if exists(select 1 from pg_proc where pronamespace='public'::regnamespace and proname like 'phase2c_%'
  and prosecdef and not coalesce(proconfig @> array['search_path=""'],false)) then
  raise exception 'Unsafe security definer search path'; end if;
end $$;
insert into auth.users values('22222222-2222-4222-8222-222222222222','b@example.com',now());
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$
declare b uuid;
begin
 select business_id into b from public.customer_onboarding limit 1;
 -- RLS may hide the row; use a known id supplied via the privileged lookup below instead.
end $$;
rollback;
-- The test runner passes the actual workspace id through a psql variable.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select set_config('phase2c.test_business', :'business_id',true);
do $$
begin
 begin
  perform public.phase2c_create_rental(current_setting('phase2c.test_business')::uuid,
   '44444444-4444-4444-8444-444444444444','Unauthorized','Category',100,1);
  raise exception 'Cross-tenant write unexpectedly allowed';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
create function public.phase2c_test_failure() returns trigger language plpgsql as $$
begin raise exception 'injected failure'; end $$;
create trigger phase2c_test_failure before insert on public.customer_rental_drafts
 for each row execute function public.phase2c_test_failure();
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('phase2c.test_business', :'business_id',true);
do $$
begin
 begin
  perform public.phase2c_create_rental(current_setting('phase2c.test_business')::uuid,
   '55555555-5555-4555-8555-555555555555','Rollback','Rollback category',100,1);
  raise exception 'Injected failure did not run';
 exception when raise_exception then
  if sqlerrm<>'injected failure' then raise; end if;
 end;
end $$;
commit;
drop trigger phase2c_test_failure on public.customer_rental_drafts;
drop function public.phase2c_test_failure();
do $$
begin
 if exists(select 1 from public.inventory_items where name='Rollback')
 or exists(select 1 from public.rental_inventory_categories where name='Rollback category') then
  raise exception 'Provisioning rollback left records'; end if;
 if (select count(*) from public.business_entitlements where status='active' and entitlement_key='starter')<>1 then
  raise exception 'Starter entitlement mismatch'; end if;
end $$;
