-- Synthetic identities only. No provider calls.
create function public.test171_id(n integer) returns uuid language sql immutable as $$select md5(n::text)::uuid$$;
insert into auth.users(id) select test171_id(n) from generate_series(1,12) n;
update businesses set owner_user_id=test171_id(1) where id='10000000-0000-0000-0000-000000000001';
insert into business_members values
 ('10000000-0000-0000-0000-000000000001',test171_id(2),'admin'),
 ('10000000-0000-0000-0000-000000000001',test171_id(3),'manager'),
 ('10000000-0000-0000-0000-000000000001',test171_id(4),'staff'),
 ('10000000-0000-0000-0000-000000000001',test171_id(5),'staff'),
 ('10000000-0000-0000-0000-000000000002',test171_id(8),'admin');
insert into employees values(test171_id(21),'10000000-0000-0000-0000-000000000001',test171_id(1),true);
insert into employee_mobile_notification_preferences(business_id,employee_id,receive_new_booking_notifications)
 values('10000000-0000-0000-0000-000000000001',test171_id(21),true);
insert into booking_notification_settings(business_id,user_id,manager_enabled,privacy_mode)
 values('10000000-0000-0000-0000-000000000001',test171_id(3),true,true);
-- Use the customer event for role checks.
create function public.test171_policy(n integer) returns table(eligible boolean,financial boolean,privacy boolean) language sql as $$
 select * from booking_recipient_policy((select id from booking_confirmation_events where booking_id='40000000-0000-0000-0000-000000000002'),test171_id(n))
$$;
select jira171_assert_true((select eligible and financial from test171_policy(1)),'owner employee');
select jira171_assert_true((select eligible and financial from test171_policy(2)),'admin without employee');
select jira171_assert_true((select eligible and not financial and privacy from test171_policy(3)),'enabled manager privacy no financial');
update booking_notification_settings set manager_enabled=false;
select jira171_assert_true((select not eligible from test171_policy(3)),'manager disabled');
select jira171_assert_true((select not eligible from test171_policy(4)),'technician excluded');
select jira171_assert_true((select not eligible from test171_policy(5)),'office excluded');
select jira171_assert_true((select not eligible from test171_policy(6)),'platform only excluded');
select jira171_assert_true((select not eligible from test171_policy(7)),'removed or pending excluded');
select jira171_assert_true((select not eligible from test171_policy(8)),'other tenant excluded');
update employee_mobile_notification_preferences set receive_new_booking_notifications=false;
select jira171_assert_true((select not eligible from test171_policy(1)),'employee opt out');
update employee_mobile_notification_preferences set receive_new_booking_notifications=true;
insert into booking_notification_settings(business_id,user_id,receive_new_booking_notifications)
 values('10000000-0000-0000-0000-000000000001',test171_id(2),false);
select jira171_assert_true((select not eligible from test171_policy(2)),'nonemployee opt out');
insert into booking_notification_settings(business_id,user_id,receive_new_booking_notifications)
 values('10000000-0000-0000-0000-000000000002',test171_id(1),false);
select jira171_assert_true((select eligible from test171_policy(1)),'workspace preferences independent');
-- Create a manual event for an existing authorized owner without changing suppressed events.
insert into bookings(id,business_id,booking_number,status,total_cents) values(test171_id(40),'10000000-0000-0000-0000-000000000001',400,'pending_payment',100);
select register_booking_confirmation_origin('10000000-0000-0000-0000-000000000001',test171_id(40),'manual',test171_id(1));
select * from confirm_legacy_rental_booking('10000000-0000-0000-0000-000000000001',test171_id(40),'{}');
select jira171_assert_true((select not eligible from booking_recipient_policy((select id from booking_confirmation_events where booking_id=test171_id(40)),test171_id(1))),'manual creator excluded');
update booking_notification_settings set receive_new_booking_notifications=true where user_id=test171_id(2);
select jira171_assert_true((select eligible from booking_recipient_policy((select id from booking_confirmation_events where booking_id=test171_id(40)),test171_id(2))),'other admin receives manual');
insert into mobile_device_registrations(id,business_id,user_id,installation_id,expo_push_token) values
 (test171_id(31),'10000000-0000-0000-0000-000000000001',test171_id(1),'phone','ExpoPushToken[phone123456789012345]'),
 (test171_id(32),'10000000-0000-0000-0000-000000000001',test171_id(1),'tablet','ExpoPushToken[tablet123456789012345]'),
 (test171_id(33),'10000000-0000-0000-0000-000000000002',test171_id(1),'other','ExpoPushToken[other123456789012345]');
select expand_booking_push(25);
select expand_booking_push(25);
select jira171_assert_true((select count(*)=2 from booking_push_deliveries d join booking_confirmation_events e on e.id=d.event_id where e.booking_id='40000000-0000-0000-0000-000000000002'),'multiple devices deduplicated');
select jira171_assert_true((select count(*)=0 from booking_push_deliveries where installation_id='other'),'cross tenant device excluded');
select jira171_assert_true((select count(*)=0 from booking_push_deliveries d join booking_confirmation_events e on e.id=d.event_id where e.state='suppressed'),'suppressed never expanded');
create temporary table claims as select * from claim_booking_push(25,'worker-one',false) where event_id=(select id from booking_confirmation_events where booking_id='40000000-0000-0000-0000-000000000002');
select jira171_assert_true((select count(*)=0 from claim_booking_push(25,'worker-two',false)),'claims exclusive');
-- Rotate token and registration row for the same installation before submission.
update mobile_device_registrations set is_active=false where id=test171_id(31);
insert into mobile_device_registrations(id,business_id,user_id,installation_id,expo_push_token)
 values(test171_id(34),'10000000-0000-0000-0000-000000000001',test171_id(1),'phone','ExpoPushToken[rotated123456789012345]');
select jira171_assert_true((select begin_booking_push(id,'worker-one',test171_id(50))->>'registrationId'=test171_id(34)::text from claims where installation_id='phone'),'rotation uses current registration');
select jira171_assert_true((select finish_booking_push(id,'worker-one',test171_id(50),'accepted','accepted','ticket-1',null) from claims where installation_id='phone'),'ticket persisted');
select jira171_assert_true((select ticket_id='ticket-1' from booking_push_deliveries where id=(select id from claims where installation_id='phone')),'ticket available');
select jira171_assert_true((select begin_booking_push(id,'worker-one',test171_id(51)) is not null from claims where installation_id='tablet'),'begin second device');
update booking_notification_settings set receive_new_booking_notifications=false where user_id=test171_id(1) and business_id='10000000-0000-0000-0000-000000000001';
update employee_mobile_notification_preferences set receive_new_booking_notifications=false where employee_id=test171_id(21);
select jira171_assert_true(finish_booking_push((select id from claims where installation_id='tablet'),'worker-one',test171_id(51),'retryable','rate',null,now()),'retry scheduled');
create temporary table retries as select * from claim_booking_push(25,'retry-worker',false);
select jira171_assert_true((select begin_booking_push(id,'retry-worker',test171_id(52)) is null from retries where installation_id='tablet'),'revoked preference blocks retry');
create temporary table receipts as select * from claim_booking_push(25,'receipt-worker',true);
select jira171_assert_true((select count(*)=1 from receipts where ticket_id='ticket-1'),'receipt claim');
update mobile_device_registrations set updated_at=updated_at+interval '1 second' where id=test171_id(34);
select jira171_assert_true((select finish_booking_receipt(id,'receipt-worker','terminal','invalid_device',null) from receipts),'stale receipt completed');
select jira171_assert_true((select is_active from mobile_device_registrations where id=test171_id(34)),'stale receipt cannot deactivate rotation');
select jira171_assert_true((select count(*)=0 from claim_booking_push(25,'disabled',false)),'no additional sends');
-- Owner without employee, changes to financial authority, and settings ACL.
update businesses set owner_user_id=test171_id(9) where id='10000000-0000-0000-0000-000000000001';
select jira171_assert_true((select eligible and financial from test171_policy(9)),'owner without employee');
update business_members set role='manager' where user_id=test171_id(2);
update booking_notification_settings set manager_enabled=true where user_id=test171_id(2);
select jira171_assert_true((select eligible and not financial from test171_policy(2)),'financial authority revoked');
insert into business_members values('10000000-0000-0000-0000-000000000001',test171_id(1),'admin');
select set_config('request.jwt.claim.sub',test171_id(9)::text,false);
select set_booking_notification_settings('10000000-0000-0000-0000-000000000001',test171_id(1),true,true,null);
select jira171_assert_true((select receive_new_booking_notifications and privacy_mode from get_booking_notification_settings('10000000-0000-0000-0000-000000000001',test171_id(1))),'settings saved');
select jira171_assert_true((select receive_new_booking_notifications from employee_mobile_notification_preferences where employee_id=test171_id(21)),'existing preference reused');
select set_config('request.jwt.claim.sub',test171_id(4)::text,false);
do $$ begin
 begin
  perform set_booking_notification_settings('10000000-0000-0000-0000-000000000001',test171_id(3),false,false,true);
  raise exception 'unauthorized settings accepted';
 exception when insufficient_privilege then null; end;
end;$$;
select set_config('request.jwt.claim.sub','',false);
update auth.users set banned_until=now()+interval '1 day' where id=test171_id(9);
select jira171_assert_true(not exists(select 1 from test171_policy(9) where eligible),'disabled user excluded');

update booking_notification_control set enabled=false;
select jira171_assert_true(expand_booking_push(25)=0,'disabled expansion');
update booking_notification_control set enabled=true;
select jira171_assert_true((select count(*)=0 from claim_booking_push(25,'after-reactivation',false)),'reactivation does not replay old work');
-- New events after reactivation exercise retry exhaustion and ownership checks.
update auth.users set banned_until=null where id=test171_id(9);
insert into bookings(id,business_id,booking_number,status,total_cents)
 values(test171_id(61),'10000000-0000-0000-0000-000000000001',601,'pending_payment',100);
select register_booking_confirmation_origin('10000000-0000-0000-0000-000000000001',test171_id(61),'customer',null);
select * from confirm_legacy_rental_booking('10000000-0000-0000-0000-000000000001',test171_id(61),'{}');
select expand_booking_push(25);
create temporary table new_claims as select * from claim_booking_push(25,'new-worker',false);
update booking_push_deliveries set attempts=4 where id in (select id from new_claims where installation_id='phone');
select jira171_assert_true((select begin_booking_push(id,'new-worker',test171_id(80)) is not null from new_claims where installation_id='phone'),'retry authorized');
select jira171_assert_true((select finish_booking_push(id,'new-worker',test171_id(80),'retryable','rate',null,now()) from new_claims where installation_id='phone'),'retry completion');
select jira171_assert_true((select status='terminal' from booking_push_deliveries where id in (select id from new_claims where installation_id='phone')),'retry bounded');
update mobile_device_registrations set user_id=test171_id(8) where id=test171_id(32);
select jira171_assert_true((select begin_booking_push(id,'new-worker',test171_id(81)) is null from new_claims where installation_id='tablet'),'revoked device ownership');
-- Cross-tenant registrations cannot be attached to a delivery even by a worker.
do $$ begin
 begin
  insert into booking_push_deliveries(business_id,event_id,user_id,installation_id,registration_id)
  select business_id,id,test171_id(1),'cross-tenant',test171_id(33) from booking_confirmation_events where booking_id=test171_id(61);
  raise exception 'cross tenant registration accepted';
 exception when foreign_key_violation then null; end;
end;$$;
insert into employees values(test171_id(22),'10000000-0000-0000-0000-000000000001',test171_id(2),false);
select jira171_assert_true((select not eligible from test171_policy(2)),'inactive employee excluded');
insert into mobile_device_registrations(id,business_id,user_id,installation_id,expo_push_token,updated_at)
 values(test171_id(35),'10000000-0000-0000-0000-000000000001',test171_id(8),'phone','ExpoPushToken[another123456789012345]',now()+interval '1 minute');
select jira171_assert_true((select count(*)=0 from mobile_device_registrations d where d.id=test171_id(34) and d.is_active
 and not exists(select 1 from mobile_device_registrations n where n.business_id=d.business_id and n.installation_id=d.installation_id and n.is_active and (n.updated_at,n.id)>(d.updated_at,d.id))),'new installation owner supersedes old');
update booking_push_deliveries set status='processing',lease_owner='ownership-test',lease_expires_at=now()+interval '1 minute'
 where id in (select id from new_claims where installation_id='phone');
select jira171_assert_true((select begin_booking_push(id,'ownership-test',test171_id(82)) is null from new_claims where installation_id='phone'),'superseded owner cannot submit');
-- Estimate conversion creates a pending manual job and confirms only on a later action.
select * from create_service_job_with_confirmation_origin('10000000-0000-0000-0000-000000000001',test171_id(1),test171_id(90),
 '{"title":"Estimate conversion","status":"pending","booking_source":"estimate","is_return_visit":false}');
select jira171_assert_true((select count(*)=0 from booking_confirmation_events e join jobs j on j.id=e.service_job_id where j.request_key=test171_id(90)),'estimate conversion is not confirmation');
select confirm_registered_service_job('10000000-0000-0000-0000-000000000001',(select id from jobs where request_key=test171_id(90)),test171_id(1),'pending');
select jira171_assert_true((select count(*)=1 from booking_confirmation_events e join jobs j on j.id=e.service_job_id
 where j.request_key=test171_id(90) and e.source='manual' and e.actor_user_id=test171_id(1)),'converted job confirmation retains actor');
-- Emergency stop blocks sends but still permits receipt reconciliation.
update booking_push_deliveries set status='accepted',ticket_id='receipt-success',lease_owner=null,lease_expires_at=null,next_attempt_at=now()
 where id in (select id from new_claims where installation_id='phone');
update booking_notification_control set enabled=false;
create temporary table stopped_receipts as select * from claim_booking_push(25,'stopped-receipts',true);
select jira171_assert_true((select count(*)=1 from stopped_receipts where ticket_id='receipt-success'),'receipts continue while disabled');
select jira171_assert_true((select finish_booking_receipt(id,'stopped-receipts','confirmed','confirmed',null) from stopped_receipts where ticket_id='receipt-success'),'receipt success');
select jira171_assert_true((select count(*)=0 from claim_booking_push(25,'stopped-sends',false)),'disabled sends blocked');
-- Immediate assisted confirmations and their retries share one origin and event.
update booking_notification_control set enabled=true;
select * from create_assisted_booking_with_confirmation_origin('10000000-0000-0000-0000-000000000001',
 test171_id(91),'[]','{"zero":true}',null,null,null,null,null,'payment_link',null,test171_id(1));
select * from create_assisted_booking_with_confirmation_origin('10000000-0000-0000-0000-000000000001',
 test171_id(91),'[]','{"zero":true}',null,null,null,null,null,'payment_link',null,test171_id(2));
select jira171_assert_true((select count(*)=1 and bool_and(source='manual' and actor_user_id=test171_id(1))
 from booking_confirmation_events where booking_id=test171_id(91)),'zero total assisted confirmation and original actor');
