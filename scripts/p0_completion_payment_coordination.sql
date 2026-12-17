-- All changes in this test are rolled back before the concurrent test.
truncate completed_job_payment_operations,payment_attempts,payments;
begin;
select set_config('request.jwt.claim.role','service_role',true);
do $$declare c uuid; d uuid; begin
 c:=claim_p0_booking_checkout('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000006',800,'request-a');
 d:=claim_p0_booking_checkout('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000006',800,'request-a');
 if c is distinct from d then raise exception 'Checkout replay changed identity'; end if;
 begin
  perform claim_p0_booking_checkout('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000006',800,'request-b');
  raise exception 'Concurrent checkout accepted';
 exception when object_not_in_prerequisite_state then null; end;
 begin perform p0_test_claim(); raise exception 'Completion accepted during checkout';
 exception when object_not_in_prerequisite_state then null; end;
end$$;
rollback;
begin;
select set_config('request.jwt.claim.role','service_role',true);
do $$declare o completed_job_payment_operations; begin
 perform p0_test_claim();
 select * into o from completed_job_payment_operations;
 begin
  perform claim_p0_booking_checkout('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000006',800,'request-c');
  raise exception 'Checkout accepted during completion';
 exception when object_not_in_prerequisite_state then null; end;
 update completed_job_payment_operations set status='canceled',provider_payment_intent_id='pi_canceled' where id=o.id;
 update payments set status='canceled' where id=o.payment_id;
 if prepare_p0_completed_payment_retry(o.business_id,o.id,o.payment_id,'pi_other') then raise exception 'Unverified retry accepted'; end if;
 if not prepare_p0_completed_payment_retry(o.business_id,o.id,o.payment_id,'pi_canceled') then raise exception 'Verified retry refused'; end if;
 if prepare_p0_completed_payment_retry(o.business_id,o.id,o.payment_id,'pi_canceled') then raise exception 'Duplicate retry accepted'; end if;
 if (select count(*) from payments)<>2 or (select count(*) from billing_audit_events)<>1 then raise exception 'Retry audit missing'; end if;
end$$;
rollback;

begin;
select set_config('request.jwt.claim.role','service_role',true);
do $$begin
 if claim_p0_completion_billing('00000000-0000-0000-0000-000000000003','defer')<>'claimed' then raise exception 'Completion receipt missing'; end if;
 if claim_p0_completion_billing('00000000-0000-0000-0000-000000000003','charge')<>'processing' then raise exception 'Duplicate completion accepted'; end if;
 perform finish_p0_completion_billing('00000000-0000-0000-0000-000000000003','deferred',false);
 if claim_p0_completion_billing('00000000-0000-0000-0000-000000000003','charge')<>'finished' then raise exception 'Finished completion replay accepted'; end if;
end$$;
rollback;
