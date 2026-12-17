\set ON_ERROR_STOP on
create function public.jira171_assert_true(value boolean, label text) returns void language plpgsql as $$
begin
 if value is distinct from true then raise exception 'FAIL: %',label; end if;
 raise notice 'PASS: %',label;
end;$$;
insert into auth.users values('00000000-0000-0000-0000-000000000001');
insert into businesses values('10000000-0000-0000-0000-000000000001','Example','America/Phoenix'),
 ('10000000-0000-0000-0000-000000000002','Other','UTC');
insert into customers values('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Jessica','Smith');
insert into inventory_items values('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Castle');
insert into bookings(id,business_id,customer_id,booking_number,status,total_cents) values
 ('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',156,'pending_payment',23285),
 ('40000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',null,157,'pending_payment',0),
 ('40000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001',null,158,'confirmed',10),
 ('40000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001',null,159,'pending_payment',10);
insert into booking_items values('50000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',
 '30000000-0000-0000-0000-000000000001','2026-12-27','Castle',1,'pending_payment');
select public.jira171_assert_true(not has_table_privilege('authenticated','booking_confirmation_events','SELECT'),'authenticated cannot read snapshots');
select public.jira171_assert_true(not has_table_privilege('authenticated','booking_confirmation_events','INSERT'),'authenticated cannot insert events');
select public.jira171_assert_true(not has_function_privilege('authenticated','register_booking_confirmation_origin(uuid,uuid,text,uuid)','EXECUTE'),'authenticated cannot register origins');
select public.jira171_assert_true((select relrowsecurity from pg_class where oid='booking_confirmation_events'::regclass),'RLS enabled');
do $$ begin
 begin
  perform register_booking_confirmation_origin('10000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000001','customer',null);
  raise exception 'cross tenant accepted';
 exception when no_data_found then null; end;
end;$$;
select register_booking_confirmation_origin('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','manual','00000000-0000-0000-0000-000000000001');
select public.jira171_assert_true((select actor_user_id='00000000-0000-0000-0000-000000000001' from booking_confirmation_origins),'manual actor retained');
select public.jira171_assert_true((select count(*)=0 from booking_confirmation_events),'pending booking has no event');
do $$ begin
 begin
  perform confirm_legacy_rental_booking('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','{"amount_paid_cents":10000,"stripe_checkout_session_id":"cs_one"}');
  raise exception using errcode='P1710',message='simulate rollback';
 exception when sqlstate 'P1710' then null; end;
end;$$;
select public.jira171_assert_true((select count(*)=0 from booking_confirmation_events),'rollback removes event');
select public.jira171_assert_true((select status='pending_payment' from bookings where booking_number=156),'rollback restores booking');
select * from confirm_legacy_rental_booking('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','{"amount_paid_cents":10000,"stripe_checkout_session_id":"cs_one"}');
select * from confirm_legacy_rental_booking('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','{"stripe_checkout_session_id":"cs_one"}');
select public.jira171_assert_true((select count(*)=1 from booking_confirmation_events),'replay produces one event');
select public.jira171_assert_true((select state='suppressed' and snapshot->>'totalCents'='23285' and snapshot->>'eventDate'='2026-12-27' from booking_confirmation_events),'snapshot and disabled state');
select public.jira171_assert_true((select status='confirmed' from booking_items),'items confirmed');
update booking_notification_control set enabled=true,activated_at=clock_timestamp();
select public.jira171_assert_true((select state='suppressed' from booking_confirmation_events),'activation does not release old event');
select register_booking_confirmation_origin('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000002','customer',null);
select finalize_mixed_checkout_with_confirmation_event('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000002','fingerprint',null);
select finalize_mixed_checkout_with_confirmation_event('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000002','fingerprint',null);
select public.jira171_assert_true((select count(*)=1 from booking_confirmation_events where booking_id='40000000-0000-0000-0000-000000000002' and state='pending'),'mixed replay unique');
select record_booking_confirmation_event('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000003',null);
select public.jira171_assert_true((select count(*)=2 from booking_confirmation_events),'unregistered historical booking ignored');
select * from create_service_job_with_confirmation_origin('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','{"title":"Service","status":"pending","subtotal":100,"is_return_visit":false}');
select public.jira171_assert_true((select count(*)=2 from booking_confirmation_events),'pending service has no event');
select confirm_registered_service_job('10000000-0000-0000-0000-000000000001',(select id from jobs where title='Service'),'00000000-0000-0000-0000-000000000001','pending');
select public.jira171_assert_true((select count(*)=1 from booking_confirmation_events where service_job_id is not null),'service confirmation recorded');
select public.jira171_assert_true((select count(*)=1 from create_service_job_with_confirmation_origin('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','{"status":"confirmed"}') where duplicate),'service request replay');
select public.jira171_assert_true((select count(*)=3 from booking_confirmation_events),'no duplicate service event');
select register_booking_confirmation_origin('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000004','customer',null);

select register_booking_confirmation_origin('10000000-0000-0000-0000-000000000099','40000000-0000-0000-0000-000000000099','customer',null);
select * from confirm_legacy_rental_booking('10000000-0000-0000-0000-000000000099','40000000-0000-0000-0000-000000000099','{}');
select public.jira171_assert_true((select count(*)=0 from booking_confirmation_events where business_id='10000000-0000-0000-0000-000000000099'),'historical pending checkout stays outside feature');
update bookings set status='cancelled' where booking_number=156;
update bookings set status='confirmed',total_cents=99999 where booking_number=156;
select record_booking_confirmation_event('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001',null);
select public.jira171_assert_true((select count(*)=1 and min(snapshot->>'totalCents')='23285' from booking_confirmation_events where booking_id='40000000-0000-0000-0000-000000000001'),'reinstatement preserves original event and snapshot');
