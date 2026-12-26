select set_config('request.jwt.claim.role','service_role',false);
do $$
declare business uuid:='00000000-0000-0000-0000-000000000001';
 booking uuid:='00000000-0000-0000-0000-000000000003';
 job uuid:='00000000-0000-0000-0000-000000000002';
 revision timestamptz; claim uuid;
begin
 if booking_job_payment_projection(business,booking)<>'partially_paid' then raise exception 'Partial projection failed'; end if;
 begin
  update bookings set total_cents=null,amount_paid_cents=null,balance_due_cents=null where id=booking;
  if booking_job_payment_projection(business,booking) is not null then raise exception 'Missing evidence confirmed'; end if;
  raise exception 'Rollback null fixture' using errcode='P1234';
 exception when sqlstate 'P1234' then null; end;
 if booking_job_payment_projection('00000000-0000-0000-0000-000000000099',booking) is not null then raise exception 'Tenant leak'; end if;
 select updated_at into revision from bookings where id=booking;
 update completed_job_payment_operations set status='quarantined' where job_id=job;
 begin
  perform claim_jira183_booking_checkout(business,booking,9250,'blocked',revision);
  raise exception 'Quarantined operation bypassed';
 exception when object_not_in_prerequisite_state then null; end;
 update completed_job_payment_operations set status='failed' where job_id=job;
 begin
  perform claim_jira183_booking_checkout(business,booking,9200,'stale-request',revision);
  raise exception 'Stale amount accepted';
 exception when object_not_in_prerequisite_state then null; end;
 begin
  perform claim_jira183_booking_checkout(business,booking,9250,'stale-revision',revision-interval '1 second');
  raise exception 'Stale revision accepted';
 exception when object_not_in_prerequisite_state then null; end;
 begin
  perform claim_jira183_booking_checkout('00000000-0000-0000-0000-000000000099',booking,9250,'wrong-tenant',revision);
  raise exception 'Cross-tenant claim accepted';
 exception when object_not_in_prerequisite_state then null; end;
 claim:=claim_jira183_booking_checkout(business,booking,9250,'request-1',revision);
 if claim is null then raise exception 'Claim failed'; end if;
 if claim_jira183_booking_checkout(business,booking,9250,'request-1',revision)<>claim
 then raise exception 'Idempotent claim failed'; end if;
 begin
  perform claim_jira183_booking_checkout(business,booking,9250,'request-2',revision);
  raise exception 'Concurrent claim accepted';
 exception when object_not_in_prerequisite_state then null; end;
 update p0_booking_checkout_claims set session_id='cs_fixture' where id=claim;
 -- Simulate signed provider success using the canonical payment RPC.
 perform record_rental_stripe_payment(business,booking,null,job,null,'acct_test','pi_recovery','cs_fixture','ch_fixture',
  9250,300,0,8950,'USD','card',now(),'balance','recovery-key');
 perform record_rental_stripe_payment(business,booking,null,job,null,'acct_test','pi_recovery','cs_fixture','ch_fixture',
  9250,300,0,8950,'USD','card',now(),'balance','recovery-key');
 if (select count(*) from payments where provider_payment_intent_id='pi_recovery')<>1
 then raise exception 'Canonical payment replay duplicated'; end if;
 if (select amount_paid_cents from bookings where id=booking)<>18500
 or (select balance_due_cents from bookings where id=booking)<>0
 or (select payment_status from jobs where id=job)<>'paid'
 or (select status from jobs where id=job)<>'completed'
 or (select status from bookings where id=booking)<>'completed'
 or (select status from payments where id='00000000-0000-0000-0000-000000000004')<>'failed'
 or (select amount_cents from payments where id='00000000-0000-0000-0000-000000000007')<>9250
 or (select count(*) from tax_recognition_fixture)<>1
 or (select status from inventory_custody)<>'returned'
 then raise exception 'Recovery projection or operational preservation failed'; end if;
 update payments set status='succeeded' where provider_payment_intent_id='pi_recovery';
 if (select amount_paid_cents from bookings where id=booking)<>18500 then raise exception 'Replay double counted'; end if;
 begin
  perform claim_jira183_booking_checkout(business,booking,9250,'already-paid',revision);
  raise exception 'Paid booking accepted';
 exception when object_not_in_prerequisite_state then null; end;
end $$;

-- Standalone legacy bookings have no job or invoice.
do $$
declare b uuid:='00000000-0000-0000-0000-000000000011';
begin
 insert into bookings(id,business_id,status,total_cents,amount_paid_cents,balance_due_cents)
 values(b,'00000000-0000-0000-0000-000000000001','completed',1000,0,1000);
 insert into payments(id,business_id,booking_id,provider,provider_account_id,amount_cents,status)
 values('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000001',b,'stripe','acct_test',1000,'succeeded');
 if (select balance_due_cents from bookings where id=b)<>0 then raise exception 'Standalone booking not reconciled'; end if;
end $$;
