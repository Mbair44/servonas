do $$
declare job uuid:='00000000-0000-0000-0000-000000000002'; result jsonb;
begin
 perform set_config('fixture.uid','',true);
 result:=technician_operational_payment_summary_v2(job);
 if result->>'payment_state'<>'financial_state_unavailable' then raise exception 'Anonymous financial exposure'; end if;
 perform set_config('fixture.uid','00000000-0000-0000-0000-000000000099',true);
 perform set_config('fixture.owner','true',true);
 result:=technician_operational_payment_summary_v2(job);
 if result->>'payment_state'<>'fully_paid' or (result->>'collection_authorized')::boolean then
  raise exception 'Native projection incorrect: %',result;
 end if;
end $$;
-- A checkout reference remains stable when the final metadata records a payment ID.
select set_config('request.jwt.claim.role','service_role',false);
do $$
declare c record;
begin
 select * into c from claim_invoice_webhook_event('evt_checkout','acct_test','checkout.session.completed','hash','checkout:cs:booking');
 if c.disposition<>'claimed' then raise exception 'Checkout claim failed'; end if;
 update payment_webhook_events set processing_status='processed',
  safe_metadata='{"claim_reference":"checkout:cs:booking","payment_id":"actual_payment"}' where id=c.event_id;
 if (select disposition from claim_invoice_webhook_event('evt_checkout','acct_test','checkout.session.completed','hash','checkout:cs:booking'))<>'done'
 then raise exception 'Checkout replay identity failed'; end if;
end $$;
