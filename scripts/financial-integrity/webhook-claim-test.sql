\set ON_ERROR_STOP on
begin;
set local request.jwt.claim.role='service_role';
do $$
declare b uuid:=md5('jira127-full-collection:booking')::uuid; c record; second record;
begin
 if has_function_privilege('authenticated','public.claim_paid_rental_event(text,text,text,text,uuid)','execute')
  or has_function_privilege('anon','public.claim_paid_rental_event(text,text,text,text,uuid)','execute')
  or has_function_privilege('service_role','public.release_paid_rental_after_review(uuid,uuid,text)','execute')
  or has_table_privilege('authenticated','public.paid_rental_webhook_reviews','select')
 then raise exception 'Webhook grants exposed'; end if;
 select * into c from public.claim_paid_rental_event('evt_fixture','acct_fixture','checkout.session.completed',repeat('a',64),b);
 if c.disposition<>'claimed' or c.claim_token is null then raise exception 'Initial claim failed'; end if;
 select * into second from public.claim_paid_rental_event('evt_fixture','acct_fixture','checkout.session.completed',repeat('a',64),b);
 if second.disposition<>'busy' then raise exception 'Concurrent claim allowed'; end if;
 update public.payment_webhook_events set processing_until=now()-interval '1 second' where id=c.event_id;
 select * into second from public.claim_paid_rental_event('evt_fixture','acct_fixture','checkout.session.completed',repeat('a',64),b);
 if second.disposition<>'busy' then raise exception 'Expired claim taken without review'; end if;
 begin
  perform public.claim_paid_rental_event('evt_fixture','acct_other','checkout.session.completed',repeat('a',64),b);
  raise exception 'Account mismatch accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.claim_paid_rental_event('evt_fixture','acct_fixture','checkout.session.completed',repeat('b',64),b);
  raise exception 'Payload mismatch accepted';
 exception when insufficient_privilege then null; end;
 update public.payment_webhook_events set processing_status='failed' where id=c.event_id and processing_token=c.claim_token;
 select * into second from public.claim_paid_rental_event('evt_fixture','acct_fixture','checkout.session.completed',repeat('a',64),b);
 if second.disposition<>'busy' then raise exception 'Failed event retried without review'; end if;
 if not public.release_paid_rental_after_review(c.event_id,c.claim_token,'synthetic-reviewed-no-side-effects') then raise exception 'Review failed'; end if;
 select * into second from public.claim_paid_rental_event('evt_fixture','acct_fixture','checkout.session.completed',repeat('a',64),b);
 if second.disposition<>'claimed' or second.claim_token=c.claim_token then raise exception 'Retry claim failed'; end if;
 update public.payment_webhook_events set processing_status='processed' where id=c.event_id and processing_token=c.claim_token;
 if found then raise exception 'Stale token completed new claim'; end if;
 update public.payment_webhook_events set processing_status='processed' where id=second.event_id and processing_token=second.claim_token;
 select * into second from public.claim_paid_rental_event('evt_fixture','acct_fixture','checkout.session.completed',repeat('a',64),b);
 if second.disposition<>'done' then raise exception 'Completed event replayed'; end if;
 select * into c from public.claim_paid_rental_event('evt_platform',null,'checkout.session.completed',repeat('c',64),b);
 if c.disposition<>'claimed' then raise exception 'Platform account claim failed'; end if;
end $$;
set local request.jwt.claim.role='authenticated';
do $$ begin
 begin
  perform public.claim_paid_rental_event('evt_no','acct_fixture','checkout.session.completed',repeat('a',64),md5('jira127-full-collection:booking')::uuid);
  raise exception 'Unauthorized claim accepted';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
