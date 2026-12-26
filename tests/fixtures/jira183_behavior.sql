select set_config('request.jwt.claim.role','service_role',false);
insert into businesses values ('00000000-0000-0000-0000-000000000001');
insert into jobs values ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','completed');
insert into bookings(id,business_id,job_id,total_cents,amount_paid_cents,balance_due_cents)
 values ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',18500,9250,9250);
insert into payments(id,business_id,job_id,booking_id,provider,provider_account_id,amount_cents,status)
 values ('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003','stripe','acct_test',9250,'pending');
insert into payment_attempts(id,business_id,payment_id,status)
 values ('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004','pending');
insert into completed_job_payment_operations(id,business_id,job_id,payment_id,payment_attempt_id,provider_account_id,status)
 values ('00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000005','acct_test','quarantined');
insert into payments(id,business_id,job_id,booking_id,provider,provider_account_id,amount_cents,status)
 values ('00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003','stripe','acct_test',9250,'succeeded');
insert into booking_manage_tokens values ('00000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000003','synthetic_hash',null);
insert into inventory_custody values ('00000000-0000-0000-0000-000000000002','returned');
insert into tax_recognition_fixture values ('00000000-0000-0000-0000-000000000007',0);
do $$
declare b uuid:='00000000-0000-0000-0000-000000000001'; p uuid:='00000000-0000-0000-0000-000000000004';
 e jsonb:='{"source":"connected_account_retrieval","provider_status":"canceled","classification":"decline"}';
begin
 begin
  perform reconcile_retired_automatic_payment(b,p,'wrong','pi_test','card_declined','insufficient_funds','51','Insufficient funds',null,e);
  raise exception 'Wrong account accepted';
 exception when insufficient_privilege then null; end;
 if not record_automatic_decline_evidence(b,p,'acct_test','pi_test','card_declined','insufficient_funds','51','Insufficient funds',null)
 then raise exception 'Decline evidence not recorded'; end if;
 if (select status from payments where id=p)<>'pending' or (select status from completed_job_payment_operations)<>'quarantined'
 then raise exception 'Evidence alone released a lock'; end if;
 if not reconcile_retired_automatic_payment(b,p,'acct_test','pi_test',null,null,null,null,null,e)
 then raise exception 'Verified decline rejected'; end if;
 if not reconcile_retired_automatic_payment(b,p,'acct_test','pi_test','card_declined','insufficient_funds','51','Insufficient funds',null,e)
 then raise exception 'Replay rejected'; end if;
 if not exists(select 1 from payments where id='00000000-0000-0000-0000-000000000007' and status='succeeded' and amount_cents=9250)
 or (select count(*) from payments)<>2 or (select count(*) from tax_recognition_fixture)<>1
 or (select status from inventory_custody)<>'returned'
 or not exists(select 1 from booking_manage_tokens where revoked_at is null)
 then raise exception 'Original deposit, link, tax or custody changed'; end if;
 if exists(select 1 from completed_job_payment_operations where status in ('quarantined','ready','provider_pending','processing','requires_action'))
 then raise exception 'Recovery remains blocked'; end if;
 if (select count(*) from automatic_payment_failure_evidence)<>1
 or (select status from payments where id=p)<>'failed'
 or (select status from payment_attempts)<>'failed'
 or (select status from completed_job_payment_operations)<>'failed'
 or (select balance_due_cents from bookings)<>9250
 or (select amount_paid_cents from bookings)<>9250
 or (select status from jobs)<>'completed' then raise exception 'Regression failed'; end if;
end $$;
do $$
declare c record;
begin
 select * into c from claim_invoice_webhook_event('evt_test','acct_test','payment_intent.payment_failed','hash','pay');
 if c.disposition<>'claimed' then raise exception 'Initial claim failed'; end if;
 if (select disposition from claim_invoice_webhook_event('evt_test','acct_test','payment_intent.payment_failed','hash','pay'))<>'busy'
 then raise exception 'Concurrent claim accepted'; end if;
 update payment_webhook_events set processing_status='failed' where id=c.event_id;
 if (select disposition from claim_invoice_webhook_event('evt_test','acct_test','payment_intent.payment_failed','hash','pay'))<>'claimed'
 then raise exception 'Failed event not reclaimable'; end if;
 update payment_webhook_events set processing_status='processed' where id=c.event_id;
 if (select disposition from claim_invoice_webhook_event('evt_test','acct_test','payment_intent.payment_failed','hash','pay'))<>'done'
 then raise exception 'Completed event not deduplicated'; end if;
end $$;
