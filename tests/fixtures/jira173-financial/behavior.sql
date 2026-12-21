\set ON_ERROR_STOP on
insert into auth.users(id,deleted_at,banned_until) values
 ('00000000-0000-4000-8000-000000000001',null,null),
 ('00000000-0000-4000-8000-000000000002',null,null),
 ('00000000-0000-4000-8000-000000000003',null,null),
 ('00000000-0000-4000-8000-000000000004',null,null),
 ('00000000-0000-4000-8000-000000000005',null,null);
insert into businesses values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',false,'America/Phoenix'),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002',false,'UTC');
insert into business_members values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','owner'),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','admin'),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','manager'),
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005','staff');
create function test_assert(ok boolean,msg text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'Assertion failed: %',msg; end if; end; $$;
create function test_denied(statement text) returns void language plpgsql as $$
begin
 begin execute statement; exception when insufficient_privilege then return; end;
 raise exception 'Unexpected success: %',statement;
end; $$;
-- The mobile migration must leave all existing report definitions, ACLs and
-- revenue policies unchanged.
select test_assert(not exists(
 select 1 from jira173_test_reporting_before b
 left join pg_proc p on p.oid=to_regprocedure(b.signature)
 where p.oid is null or md5(pg_get_functiondef(p.oid))<>b.definition_hash or p.proacl::text is distinct from b.acl
),'legacy reporting definitions and grants unchanged');
select test_assert(not exists(
 (select tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies where schemaname='public'
  and tablename in ('revenue_events','revenue_event_attribution_issues')
  except select * from jira173_test_policies_before)
 union all
 (select * from jira173_test_policies_before except
  select tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies where schemaname='public'
  and tablename in ('revenue_events','revenue_event_attribution_issues'))
),'legacy financial policies unchanged');
-- One invoiced booking, one non-invoiced booking, one canceled booking.
insert into jobs values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',false,'scheduled'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001',false,'canceled');
insert into bookings values
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',null,'confirmed',10000,3000,7000,0,null,now()),
 ('30000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001',null,null,'paid',5000,1000,4000,0,now(),now()),
 ('30000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002',null,'canceled',9000,0,9000,0,null,now());
insert into invoices values
 ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',false,'partially_paid',10000,3000,7000,null,'USD');
insert into payments values
 ('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',null,'30000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000001',3000,500,now(),now(),'partially_refunded','USD');
insert into revenue_events values ('10000000-0000-4000-8000-000000000001');
set role anon;
select test_denied($q$select mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')$q$);
reset role;
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'collectedTodayCents')::bigint=3500,'net receipts including refund and booking payment');
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'outstandingCents')::bigint=11000,'invoice replaces booking balance');
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'bookedMonthCents')::bigint=15000,'canceled booking excluded');
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'confirmedMonthCount')::bigint=2,'confirmed count');
select test_assert(mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'upcoming30DayCents' is null,'future unavailable');
reset role;
-- Duplicate booking payment is excluded by the canonical reporting function.
insert into payments values
 ('50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001',null,'30000000-0000-4000-8000-000000000002',null,1000,0,now(),now(),'succeeded','USD');
update bookings set total_cents=12000,balance_due_cents=9000 where id='30000000-0000-4000-8000-000000000001';
insert into smart_upsell_offers values ('60000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','accepted');
insert into booking_amendments values ('70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',
 '30000000-0000-4000-8000-000000000001','applied',now(),'{"total_cents":10000}','{"total_cents":12000}','{"smart_upsell_offer_id":"60000000-0000-4000-8000-000000000001"}');
set role authenticated;
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'collectedTodayCents')::bigint=3500,'duplicate payment excluded');
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'bookedMonthCents')::bigint=17000,'accepted amendment counted once');
reset role;
update payments set paid_at=(date_trunc('day',now() at time zone 'America/Phoenix') at time zone 'America/Phoenix')-interval '1 second'
 where id='50000000-0000-4000-8000-000000000001';
set role authenticated;
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'collectedTodayCents')::bigint=1000,'business midnight boundary');
select test_denied($q$select mobile_dashboard_financials('10000000-0000-4000-8000-000000000002')$q$);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select test_assert(mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'currency'='USD','admin access');
select test_assert((select count(*) from revenue_events)=1,'admin direct attribution read');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
select test_denied($q$select mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')$q$);
select test_assert(sales_performance_summary('10000000-0000-4000-8000-000000000001',(now() at time zone 'America/Phoenix')::date,(now() at time zone 'America/Phoenix')::date) is not null,'legacy manager reporting preserved');
select test_assert(financial_dashboard_summary('10000000-0000-4000-8000-000000000001',current_date) is not null,'legacy manager dashboard preserved');
select test_assert((select count(*) from sales_performance_booked_attribution('10000000-0000-4000-8000-000000000001',(now() at time zone 'America/Phoenix')::date,(now() at time zone 'America/Phoenix')::date))>=0,'legacy manager attribution preserved');
select test_assert((select count(*) from financial_collected_payment_details('10000000-0000-4000-8000-000000000001'))>=0,'legacy manager receipts preserved');
select test_assert((select count(*) from revenue_events)=1,'legacy manager revenue policy preserved');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',false);
select test_denied($q$select mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')$q$);
reset role;
-- An ambiguous non-smart amendment makes booked attribution unavailable.
insert into booking_amendments values ('70000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001',
 '30000000-0000-4000-8000-000000000002','applied',now(),'{}','{}','{}');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select test_assert(mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'bookedMonthCents' is null,'ambiguous attribution unavailable');
reset role;
delete from booking_amendments where id='70000000-0000-4000-8000-000000000002';
update bookings set status='confirmed' where id='30000000-0000-4000-8000-000000000003';
set role authenticated;
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'bookedMonthCents')::bigint=26000,'canceled job does not cancel confirmed booking');
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'confirmedMonthCount')::bigint=3,'confirmed booking with canceled job counted');
reset role;
update bookings set status='canceled' where id='30000000-0000-4000-8000-000000000003';
do $$ begin
 begin
  insert into mobile_dashboard_preferences(user_id,business_id,layout) values
   ('00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','[]');
  raise exception 'Invalid layout accepted';
 exception when check_violation then null; end;
end; $$;
delete from business_members where user_id='00000000-0000-4000-8000-000000000003';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select test_denied($q$select mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')$q$);
reset role;
insert into business_members values ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','admin');
update employees set is_active=false where auth_user_id='00000000-0000-4000-8000-000000000003';
insert into employees values ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003',false);
update payments set currency='EUR';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
select test_denied($q$select mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')$q$);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select test_assert(mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'available'='false','mixed currency unavailable');
reset role;

select test_assert(not has_function_privilege('anon','public.mobile_dashboard_financials(uuid)','execute'),'anonymous execution denied');
select test_assert(not has_table_privilege('authenticated','public.mobile_dashboard_preferences','insert,update,delete'),'no direct preference writes');
select test_assert((select pg_get_userbyid(proowner)='postgres' from pg_proc where oid='public.mobile_dashboard_financials(uuid)'::regprocedure),'financial RPC owner');
select test_assert((select pg_get_userbyid(proowner)='postgres' from pg_proc where oid='public.save_mobile_dashboard_preferences(uuid,jsonb,bigint)'::regprocedure),'preference RPC owner');
-- Preserve the live report's existing treatment of ready invoices.
update payments set currency='USD';
update invoices set status='ready' where id='40000000-0000-4000-8000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'outstandingCents')::bigint=4000,'ready invoice follows live report');
reset role;

-- A soft-deleted job and independently canceled rental operations do not change booking eligibility.
create table rental_operations(booking_id uuid,operation_type text,status text);
insert into rental_operations values
 ('30000000-0000-4000-8000-000000000001','delivery','canceled'),
 ('30000000-0000-4000-8000-000000000002','pickup','canceled');
update jobs set is_deleted=true where id='20000000-0000-4000-8000-000000000001';
set role authenticated;
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'bookedMonthCents')::bigint=17000,'soft-deleted job and canceled operations retain valid booked value');
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'confirmedMonthCount')::bigint=2,'canceled operations do not cancel bookings');
reset role;
-- Canceled bookings with ambiguous amendments must not invalidate eligible bookings.
insert into booking_amendments values ('70000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001',
 '30000000-0000-4000-8000-000000000003','applied',now(),'{}','{}','{}');
update bookings set status='completed' where id='30000000-0000-4000-8000-000000000002';
set role authenticated;
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'bookedMonthCents')::bigint=17000,'canceled booking ambiguity ignored');
select test_assert((mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'confirmedMonthCount')::bigint=2,'completed booking counted');
reset role;
-- A malformed accepted smart amendment must remain unavailable even when applied outside the month.
insert into booking_amendments values ('70000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001',
 '30000000-0000-4000-8000-000000000002','applied',now()-interval '2 months','{}','{}',
 '{"smart_upsell_offer_id":"60000000-0000-4000-8000-000000000001"}');
set role authenticated;
select test_assert(mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'bookedMonthCents' is null,'malformed smart attribution unavailable');
reset role;

-- A genuinely ambiguous amendment on an eligible booking remains unavailable,
-- even if its job was deleted.
insert into booking_amendments values ('70000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000001',
 '30000000-0000-4000-8000-000000000001','applied',now(),'{}','{}','{}');
set role authenticated;
select test_assert(mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'bookedMonthCents' is null,'eligible ambiguous booking unavailable');
reset role;

-- Ownership without reporting membership must not bypass the legacy report.
delete from business_members where business_id='10000000-0000-4000-8000-000000000001'
 and user_id='00000000-0000-4000-8000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select test_assert(mobile_dashboard_financials('10000000-0000-4000-8000-000000000001')->>'available'='false','owner without reporting membership unavailable');
reset role;
insert into business_members values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','owner');
