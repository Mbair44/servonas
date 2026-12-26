select set_config('request.jwt.claim.role','service_role',false);
insert into auth.users(id) values
 ('00000000-0000-0000-0000-000000000011'),('00000000-0000-0000-0000-000000000012'),
 ('00000000-0000-0000-0000-000000000013'),('00000000-0000-0000-0000-000000000014'),
 ('00000000-0000-0000-0000-000000000015');
insert into businesses(id,owner_user_id,name) values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','Synthetic Rental'),
 ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000015','Other tenant');
insert into business_members values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012','admin'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013','manager'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000014','staff');
insert into mobile_device_registrations(id,business_id,user_id,installation_id,expo_push_token,is_active)
 select gen_random_uuid(),'00000000-0000-0000-0000-000000000001',id,id::text,'ExpoPushToken[synthetic]',true from auth.users;
insert into jobs(id,business_id,status,job_number) values('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','completed',139);
insert into customers(id,business_id,first_name) values('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000001','Alex');
insert into bookings(id,business_id,job_id,total_cents,amount_paid_cents,balance_due_cents,booking_number,customer_id)
 values('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000002',18500,9250,9250,139,'00000000-0000-0000-0000-000000000031');
create function pg_temp.seed_attempt(n integer) returns void language plpgsql as $$
declare b uuid:='00000000-0000-0000-0000-000000000001'; j uuid:='00000000-0000-0000-0000-000000000002';
 k uuid:='00000000-0000-0000-0000-000000000003'; p uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); o uuid:=gen_random_uuid();
begin
 insert into payments(id,business_id,job_id,booking_id,provider,provider_account_id,amount_cents,status) values(p,b,j,k,'stripe','acct_test',9250,'pending');
 insert into payment_attempts(id,business_id,payment_id,status) values(a,b,p,'pending');
 insert into completed_job_payment_operations(id,business_id,job_id,payment_id,payment_attempt_id,provider_account_id,status)
 values(o,b,j,p,a,'acct_test','quarantined');
 if not record_automatic_decline_evidence(b,p,'acct_test','pi_test_'||n,'card_declined','insufficient_funds','51','Insufficient funds',null) then
  raise exception 'Evidence failed'; end if;
 if not reconcile_retired_automatic_payment(b,p,'acct_test','pi_test_'||n,null,null,null,null,null,
  '{"source":"connected_account_retrieval","provider_status":"canceled","classification":"decline"}') then
  raise exception 'Reconciliation failed'; end if;
end;$$;
-- Disabled activation records evidence without sending historical messages.
select pg_temp.seed_attempt(1);
do $$begin
 if (select count(*) from payment_failure_incidents)<>1 or (select count(*) from payment_failure_deliveries)<>0
 then raise exception 'Disabled notification gate failed'; end if;
end$$;
update payment_failure_notification_control set activated_at=clock_timestamp();
select pg_temp.seed_attempt(2);
do $$declare b uuid:='00000000-0000-0000-0000-000000000001'; begin
 if (select count(*) from payment_failure_incidents)<>2
 or (select count(*) from payment_failure_deliveries where channel='sms')<>1
 or (select count(*) from payment_failure_deliveries where channel='push')<>2
 then raise exception 'Incident expansion failed: incidents %, sms %, push %', (select count(*) from payment_failure_incidents), (select count(*) from payment_failure_deliveries where channel='sms'), (select count(*) from payment_failure_deliveries where channel='push'); end if;
 if exists(select 1 from payment_failure_deliveries where recipient_id in
 ('00000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000014','00000000-0000-0000-0000-000000000015'))
 then raise exception 'Unauthorized recipient'; end if;
 if (payment_failure_summary(b)->>'bookings')::int<>1 or (payment_failure_summary(b)->>'balanceCents')::int<>9250
 then raise exception 'Summary double counted'; end if;
end$$;
-- Replaying the same reconciliation must not create deliveries.
select reconcile_retired_automatic_payment(business_id,payment_id,'acct_test',payment_intent_id,null,null,null,null,null,
 '{"source":"connected_account_retrieval","provider_status":"canceled","classification":"decline"}')
 from automatic_payment_failure_evidence where payment_intent_id='pi_test_2';
do $$begin
 if (select count(*) from payment_failure_deliveries)<>3 then raise exception 'Replay duplicated delivery'; end if;
end$$;
select * from claim_payment_failure_deliveries(10);
do $$declare d uuid; begin
 if exists(select 1 from claim_payment_failure_deliveries(10)) then raise exception 'Duplicate claim'; end if;
 select id into d from payment_failure_deliveries where channel='push' and recipient_id='00000000-0000-0000-0000-000000000012';
 if payment_failure_delivery_context(d) is null then raise exception 'Authorized context missing'; end if;
 update business_members set role='staff' where user_id='00000000-0000-0000-0000-000000000012';
 if payment_failure_delivery_context(d) is not null then raise exception 'Revoked role accepted'; end if;
end$$;

-- Native financial RPC checks the current authenticated identity independently.
select set_config('fixture.uid','00000000-0000-0000-0000-000000000011',false);
do $$begin
 if (mobile_payment_failure_dashboard('00000000-0000-0000-0000-000000000001')->'summary'->>'bookings')::int<>1
 then raise exception 'Native financial projection failed'; end if;
 begin
  perform mobile_payment_failure_dashboard('00000000-0000-0000-0000-000000000021');
  raise exception 'Cross-tenant native access';
 exception when insufficient_privilege then null; end;
end$$;
select set_config('fixture.uid','00000000-0000-0000-0000-000000000013',false);
do $$begin
 begin
  perform mobile_payment_failure_dashboard('00000000-0000-0000-0000-000000000001');
  raise exception 'Manager native access';
 exception when insufficient_privilege then null; end;
 if has_table_privilege('authenticated','public.payment_failure_incidents','select')
 then raise exception 'Incident table exposed'; end if;
end$$;
