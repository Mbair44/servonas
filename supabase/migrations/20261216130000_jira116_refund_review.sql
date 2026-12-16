-- Jira #116: review and approval only. No provider dispatch.
begin;
create table public.refund_review_requests (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id),
 payment_id uuid not null,
 refund_id uuid not null,
 amendment_intent_id uuid,
 request_key uuid not null,
 reason text not null check(length(trim(reason)) between 3 and 1000),
 amount_cents bigint not null check(amount_cents>0),
 original_tax_job_id uuid references public.stripe_tax_lifecycle_jobs(id),
 deferred_tax_booking_id uuid references public.bookings(id),
 tax_evidence jsonb,
 tax_lines jsonb not null default '[]',
 non_tax_cents bigint not null check(non_tax_cents>=0),
 status text not null default 'review' check(status in ('review','approved','withdrawn')),
 requested_by uuid not null references auth.users(id),
 approved_by uuid references auth.users(id),
 approved_at timestamptz,
 created_at timestamptz not null default now(),
 unique(business_id,request_key), unique(business_id,refund_id),
 foreign key(business_id,payment_id) references public.payments(business_id,id),
 foreign key(business_id,refund_id) references public.payment_refunds(business_id,id),
 foreign key(business_id,amendment_intent_id) references public.booking_amendment_refund_intents(business_id,id)
);
create unique index refund_review_amendment_unique on public.refund_review_requests(business_id,amendment_intent_id) where amendment_intent_id is not null;
create table public.refund_review_events (
 id uuid primary key default gen_random_uuid(), business_id uuid not null,
 request_id uuid not null references public.refund_review_requests(id),
 actor_id uuid references auth.users(id), event text not null, created_at timestamptz not null default now()
);
alter table public.refund_review_requests enable row level security;
alter table public.refund_review_events enable row level security;
create policy refund_review_read on public.refund_review_requests for select to authenticated using(public.has_business_role(business_id,array['owner','admin']));
create policy refund_review_event_read on public.refund_review_events for select to authenticated using(public.has_business_role(business_id,array['owner','admin']));
revoke all on public.refund_review_requests,public.refund_review_events from public,anon,authenticated,service_role;
grant select on public.refund_review_requests,public.refund_review_events to authenticated,service_role;

create function public.request_refund_review(
 p_business uuid,p_payment uuid,p_amount bigint,p_reason text,p_key uuid,p_confirm boolean,
 p_tax_job uuid,p_lines jsonb,p_non_tax bigint,p_amendment uuid default null
) returns uuid language plpgsql security definer set search_path=public as $$
declare p public.payments; b public.bookings; r public.refund_review_requests;
 a public.booking_amendment_refund_intents; bid uuid; j public.stripe_tax_lifecycle_jobs;
 l jsonb; orig jsonb; evidence jsonb; deferred uuid; used bigint; total bigint:=0; amt bigint; tax bigint; used_amount bigint; used_tax bigint; rid uuid; refund_key text;
begin
 if auth.uid() is null or not public.has_business_role(p_business,array['owner','admin']) then raise exception 'Owner or admin required' using errcode='42501'; end if;
 if p_confirm is distinct from true or p_key is null or p_amount is null or p_amount<=0 or length(trim(coalesce(p_reason,''))) not between 3 and 1000
   or p_non_tax is null or p_non_tax<0 or jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'Invalid refund request'; end if;
 select * into p from public.payments where id=p_payment and business_id=p_business;
 if not found then raise exception 'Payment not found'; end if;
 select id into bid from public.bookings where business_id=p_business and (id=p.booking_id or (p.booking_id is null and job_id=p.job_id)) order by created_at desc limit 1;
 if bid is null then raise exception 'Booking payment not found'; end if;
 perform public.lock_booking_financial_operations(p_business,bid);
 select * into p from public.payments where id=p_payment and business_id=p_business for update;
 select * into r from public.refund_review_requests where business_id=p_business and request_key=p_key;
 if found then
  if r.payment_id<>p_payment or r.amount_cents<>p_amount or r.reason<>trim(p_reason) or r.original_tax_job_id is distinct from p_tax_job
   or r.tax_lines<>p_lines or r.non_tax_cents<>p_non_tax or r.amendment_intent_id is distinct from p_amendment then raise exception 'Request key reused with different values'; end if;
  return r.id;
 end if;
 if p.provider<>'stripe' or p.status not in ('succeeded','partially_refunded') or p.provider_payment_intent_id is null
  or not exists(select 1 from public.business_payment_accounts where business_id=p_business and provider='stripe' and provider_account_id=p.provider_account_id)
 then raise exception 'Connected Stripe payment unavailable'; end if;
 select * into b from public.bookings where id=bid and business_id=p_business;
 if not found then raise exception 'Booking not found'; end if;
 if p_amendment is not null then
  select * into a from public.booking_amendment_refund_intents where id=p_amendment and business_id=p_business and booking_id=bid and payment_id=p_payment for update;
  if not found or a.status not in ('pending','manual_review') or a.allocation_cents<>p_amount or a.provider<>'stripe' then raise exception 'Amendment refund requires review'; end if;
  if exists(select 1 from public.payment_refunds where id=a.id) then raise exception 'Amendment already claimed'; end if;
 end if;
 -- Refunded ledger amounts are already included in refunded_amount_cents.
 select coalesce(sum(amount_cents),0) into used from public.payment_refunds where business_id=p_business and payment_id=p_payment and status in ('pending','requires_action');
 if p_amount>p.amount_cents-coalesce(p.refunded_amount_cents,0)-used then raise exception 'Refund exceeds available amount'; end if;
 if p_tax_job is not null or b.tax_snapshot#>>'{taxLifecycle,recognition}'='final_payment' then
  if jsonb_array_length(p_lines)=0 then raise exception 'Tax lines required for a tax transaction'; end if;
  if p_tax_job is not null then
   select * into j from public.stripe_tax_lifecycle_jobs where id=p_tax_job and business_id=p_business and booking_id=bid
    and connected_account_id=p.provider_account_id and kind in ('booking','amendment') for update;
   if not found then raise exception 'Original tax evidence unavailable'; end if;
   evidence:=j.payload;
  else
   -- #8 creates the original job after final payment. Preserve accepted evidence
   -- now and bind it to the matching job when recognition occurs.
   evidence:=b.tax_snapshot->'taxLifecycle';
   if evidence->>'version' is distinct from '1' or nullif(evidence->>'calculationId','') is null
    or coalesce(evidence->>'displayMode','') not in ('inclusive','exclusive') or evidence->>'connectedAccountId' is distinct from p.provider_account_id
    or evidence->>'calculationId' is distinct from b.tax_snapshot->>'calculationId'
    or jsonb_typeof(evidence->'lines') is distinct from 'array' then raise exception 'Original tax evidence unavailable'; end if;
   if exists(select 1 from public.stripe_tax_lifecycle_jobs where business_id=p_business and booking_id=bid and kind='booking')
    then raise exception 'Select the original tax transaction'; end if;
   deferred:=bid;
  end if;
  if (select count(*)<>count(distinct x->>'reference') from jsonb_array_elements(p_lines) x) then raise exception 'Duplicate tax lines'; end if;
  for l in select value from jsonb_array_elements(p_lines) loop
   select value into orig from jsonb_array_elements(evidence->'lines') where value->>'reference'=l->>'reference';
   if not found or coalesce(l->>'amountCents','') !~ '^[0-9]+$' or coalesce(l->>'taxCents','') !~ '^[0-9]+$' then raise exception 'Invalid tax line'; end if;
   amt:=(l->>'amountCents')::bigint; tax:=(l->>'taxCents')::bigint;
   if amt+tax=0 or amt>(orig->>'amountCents')::bigint or tax>(orig->>'taxCents')::bigint then raise exception 'Tax line exceeds original'; end if;
   -- Reserve allocations across open reviews as well as prior completed tax jobs.
   select coalesce(sum((x->>'amountCents')::bigint),0),coalesce(sum((x->>'taxCents')::bigint),0)
    into used_amount,used_tax from (
     select x from public.refund_review_requests q cross join lateral jsonb_array_elements(q.tax_lines) x
      where (q.original_tax_job_id=p_tax_job or q.deferred_tax_booking_id=deferred) and q.status in ('review','approved') and x->>'reference'=l->>'reference'
     union all
     select x from public.stripe_tax_lifecycle_jobs q cross join lateral jsonb_array_elements(coalesce(q.payload->'lines','[]')) x
      where q.kind='refund' and q.original_job_id=p_tax_job and x->>'reference'=l->>'reference'
      and not exists(select 1 from public.refund_review_requests v where v.refund_id=q.source_id and v.business_id=p_business)
    ) allocations;
   if used_amount+amt>(orig->>'amountCents')::bigint or used_tax+tax>(orig->>'taxCents')::bigint then raise exception 'Tax line already allocated'; end if;
   total:=total+amt+case when evidence->>'displayMode'='exclusive' then tax else 0 end;
  end loop;
  if jsonb_array_length(p_lines)=0 and p_non_tax<>p_amount then raise exception 'Tax lines required'; end if;
 else
  if jsonb_array_length(p_lines)<>0 then raise exception 'Original tax job required'; end if;
  if exists(select 1 from public.stripe_tax_lifecycle_jobs where business_id=p_business and booking_id=bid and kind in ('booking','amendment'))
    or coalesce(b.tax_cents,0)>0 then raise exception 'Explicit tax allocation required'; end if;
 end if;
 if total+p_non_tax<>p_amount then raise exception 'Tax allocation does not reconcile'; end if;
 rid:=coalesce(p_amendment,gen_random_uuid()); refund_key:='refund-review:'||rid;
 insert into public.payment_refunds(id,business_id,payment_id,idempotency_key,amount_cents,status,refund_method,reason,requested_by,internal_notes)
 values(rid,p_business,p_payment,refund_key,p_amount,'pending','provider',trim(p_reason),auth.uid(),'Jira #116 review; provider execution disabled');
 insert into public.refund_review_requests(business_id,payment_id,refund_id,amendment_intent_id,request_key,reason,amount_cents,original_tax_job_id,deferred_tax_booking_id,tax_evidence,tax_lines,non_tax_cents,requested_by)
 values(p_business,p_payment,rid,p_amendment,p_key,trim(p_reason),p_amount,p_tax_job,deferred,evidence,p_lines,p_non_tax,auth.uid()) returning * into r;
 insert into public.refund_review_events(business_id,request_id,actor_id,event) values(p_business,r.id,auth.uid(),'requested');
 return r.id;
end $$;

create function public.approve_refund_review(p_business uuid,p_request uuid,p_confirm boolean)
returns void language plpgsql security definer set search_path=public as $$
declare r public.refund_review_requests;
begin
 if auth.uid() is null or not public.has_business_role(p_business,array['owner','admin']) then raise exception 'Owner or admin required' using errcode='42501'; end if;
 if p_confirm is distinct from true then raise exception 'Confirmation required'; end if;
 select * into r from public.refund_review_requests where business_id=p_business and id=p_request for update;
 if not found then raise exception 'Request not found'; end if;
 if r.status='approved' then return; end if;
 if r.status<>'review' then raise exception 'Request is not reviewable'; end if;
 update public.refund_review_requests set status='approved',approved_by=auth.uid(),approved_at=now() where id=r.id;
 insert into public.refund_review_events(business_id,request_id,actor_id,event) values(p_business,r.id,auth.uid(),'approved');
end $$;
revoke all on function public.request_refund_review(uuid,uuid,bigint,text,uuid,boolean,uuid,jsonb,bigint,uuid),
 public.approve_refund_review(uuid,uuid,boolean) from public,anon,service_role;
grant execute on function public.request_refund_review(uuid,uuid,bigint,text,uuid,boolean,uuid,jsonb,bigint,uuid),
 public.approve_refund_review(uuid,uuid,boolean) to authenticated;
-- The #39 worker may only surface an intent for explicit review. Existing
-- pending/unknown intents must never be dispatched by its recovery endpoint.
create or replace function public.claim_booking_amendment_refund_intent(p_business_id uuid,p_intent_id uuid)
returns table(intent_id uuid,payment_id uuid,allocation_cents bigint,provider text,provider_idempotency_key text,status text,manual_review boolean)
language plpgsql security definer set search_path=public as $$
declare i public.booking_amendment_refund_intents;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 select * into i from public.booking_amendment_refund_intents where business_id=p_business_id and id=p_intent_id;
 if not found then raise exception 'Intent not found'; end if;
 if i.status='pending' then
  update public.booking_amendment_refund_intents set status='manual_review',updated_at=now(),
   failure_reason='Explicit Jira #116 review required' where id=i.id and business_id=p_business_id;
 end if;
 return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,'manual_review'::text,true;
end $$;
revoke all on function public.claim_booking_amendment_refund_intent(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_booking_amendment_refund_intent(uuid,uuid) to service_role;

-- Service-only webhook reconciliation for an already approved request. This
-- function records a verified provider outcome and never initiates a refund.
create function public.reconcile_reviewed_booking_refund(
 p_business uuid,p_refund uuid,p_account text,p_provider_refund text,p_status text,p_failure text
) returns void language plpgsql security definer set search_path=public as $$
declare r public.refund_review_requests; p public.payments; b public.bookings;
 f public.payment_refunds; bid uuid; gross bigint; refunded bigint; new_refunded bigint;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 if p_status not in ('pending','requires_action','succeeded','failed','canceled') or nullif(p_provider_refund,'') is null then raise exception 'Invalid provider outcome'; end if;
 select * into r from public.refund_review_requests where business_id=p_business and refund_id=p_refund;
 if not found or r.status<>'approved' then raise exception 'Approved review required'; end if;
 select * into p from public.payments where business_id=p_business and id=r.payment_id;
 if not found then raise exception 'Payment not found'; end if;
 select id into bid from public.bookings where business_id=p_business and (id=p.booking_id or (p.booking_id is null and job_id=p.job_id)) order by created_at desc limit 1;
 if bid is null then raise exception 'Booking not found'; end if;
 perform public.lock_booking_financial_operations(p_business,bid);
 select * into p from public.payments where business_id=p_business and id=r.payment_id for update;
 select * into f from public.payment_refunds where business_id=p_business and id=p_refund for update;
 if p.provider<>'stripe' or p.provider_account_id is distinct from p_account or f.payment_id<>p.id
   or f.provider_refund_id is not null and f.provider_refund_id<>p_provider_refund
   or not exists(select 1 from public.business_payment_accounts where business_id=p_business and provider='stripe' and provider_account_id=p_account)
 then raise exception 'Provider identity mismatch'; end if;
 if f.status='succeeded' then return; end if;
 if f.status in ('failed','canceled') then raise exception 'Terminal refund requires review'; end if;
 select * into b from public.bookings where business_id=p_business and id=bid for update;
 if p_status='succeeded' then
  select coalesce(sum(amount_cents),0),coalesce(sum(refunded_amount_cents),0) into gross,refunded
   from public.payments where business_id=p_business and (booking_id=b.id or (b.job_id is not null and job_id=b.job_id))
   and status in ('succeeded','partially_refunded','refunded');
  if gross<>coalesce(b.amount_paid_cents,0) or refunded<>coalesce(b.refunded_cents,0)
    or p.refunded_amount_cents+f.amount_cents>p.amount_cents then raise exception 'Booking ledger mismatch; review required'; end if;
  if p.invoice_id is not null then
   perform public.reconcile_invoice_refund(p_business,p_refund,p_status,p_provider_refund,p_failure,now());
  else
   update public.payment_refunds set status='succeeded',provider_refund_id=p_provider_refund,completed_at=now() where id=f.id;
   new_refunded:=p.refunded_amount_cents+f.amount_cents;
   update public.payments set refunded_amount_cents=new_refunded,status=case when new_refunded=amount_cents then 'refunded' else 'partially_refunded' end where id=p.id;
  end if;
  update public.bookings set refunded_cents=refunded+f.amount_cents,
   balance_due_cents=greatest(0,total_cents-gross+refunded+f.amount_cents) where id=b.id and business_id=p_business;
 else
  update public.payment_refunds set status=p_status,provider_refund_id=p_provider_refund,
   failed_at=case when p_status='failed' then now() else failed_at end,
   failure_message=left(p_failure,1000) where id=f.id;
 end if;
 update public.refund_review_requests set execution_state=case when p_status='succeeded' then 'complete'
  when p_status in ('failed','canceled') then 'review' else 'awaiting_provider' end,lease_token=null,lease_until=null where id=r.id;
 if r.amendment_intent_id is not null and p_status='succeeded' then
  update public.booking_amendment_refund_intents set status='succeeded',provider_refund_id=p_provider_refund,updated_at=now()
   where business_id=p_business and id=r.amendment_intent_id;
 end if;
 insert into public.refund_review_events(business_id,request_id,event) values(p_business,r.id,'provider_'||p_status);
end $$;
revoke all on function public.reconcile_reviewed_booking_refund(uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.reconcile_reviewed_booking_refund(uuid,uuid,text,text,text,text) to service_role;
create function public.withdraw_refund_review(p_business uuid,p_request uuid,p_confirm boolean)
returns void language plpgsql security definer set search_path=public as $$
declare r public.refund_review_requests; f public.payment_refunds;
begin
 if auth.uid() is null or not public.has_business_role(p_business,array['owner','admin']) then raise exception 'Owner or admin required' using errcode='42501'; end if;
 if p_confirm is distinct from true then raise exception 'Confirmation required'; end if;
 select * into r from public.refund_review_requests where business_id=p_business and id=p_request for update;
 if not found then raise exception 'Request not found'; end if;
 if r.status='withdrawn' then return; end if;
 select * into f from public.payment_refunds where business_id=p_business and id=r.refund_id for update;
 if f.status<>'pending' or f.provider_refund_id is not null or r.first_attempt_at is not null then raise exception 'Provider activity requires reconciliation'; end if;
 update public.refund_review_requests set status='withdrawn' where id=r.id;
 update public.payment_refunds set status='canceled' where id=f.id;
 insert into public.refund_review_events(business_id,request_id,actor_id,event) values(p_business,r.id,auth.uid(),'withdrawn');
end $$;
revoke all on function public.withdraw_refund_review(uuid,uuid,boolean) from public,anon,service_role;
grant execute on function public.withdraw_refund_review(uuid,uuid,boolean) to authenticated;

-- #8's trigger handles booking-linked payments. Invoice payments linked only
-- through a job need the same review job, using the explicitly selected source.
create function public.enqueue_reviewed_refund_tax() returns trigger
language plpgsql security definer set search_path=public as $$
declare r public.refund_review_requests; j public.stripe_tax_lifecycle_jobs;
begin
 if new.status<>'succeeded' then return new; end if;
 select * into r from public.refund_review_requests where business_id=new.business_id and refund_id=new.id and status='approved';
 if not found then return new; end if;
 if r.original_tax_job_id is null and r.deferred_tax_booking_id is not null then
  select * into j from public.stripe_tax_lifecycle_jobs where business_id=r.business_id and kind='booking'
   and source_id=r.deferred_tax_booking_id and payload->>'calculationId'=r.tax_evidence->>'calculationId'
   and payload->'lines'=r.tax_evidence->'lines' and payload->>'displayMode'=r.tax_evidence->>'displayMode';
  if not found then return new; end if;
  update public.refund_review_requests set original_tax_job_id=j.id where id=r.id;
 elsif r.original_tax_job_id is not null then
  select * into j from public.stripe_tax_lifecycle_jobs where id=r.original_tax_job_id and business_id=r.business_id;
  if not found then raise exception 'Original tax job missing'; end if;
 else return new;
 end if;
 insert into public.stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,original_job_id,reference,payload,status,last_error)
 values(j.business_id,j.booking_id,j.connected_account_id,'refund',new.id,j.id,'servonas:refund:'||new.id,
   jsonb_build_object('refundCents',new.amount_cents),'review','Tax allocation required')
 on conflict (business_id,kind,source_id) do nothing;
 return new;
end $$;
-- Link requests made before final payment once #8 creates the original job.
create function public.bind_deferred_refund_tax() returns trigger
language plpgsql security definer set search_path=public as $$
declare r public.refund_review_requests; f public.payment_refunds;
begin
 if new.kind<>'booking' then return new; end if;
 for r in select * from public.refund_review_requests where business_id=new.business_id
  and deferred_tax_booking_id=new.booking_id and original_tax_job_id is null
  and tax_evidence->>'calculationId'=new.payload->>'calculationId'
  and tax_evidence->'lines'=new.payload->'lines'
  and tax_evidence->>'displayMode'=new.payload->>'displayMode' loop
  update public.refund_review_requests set original_tax_job_id=new.id where id=r.id;
  select * into f from public.payment_refunds where business_id=r.business_id and id=r.refund_id;
  if f.status='succeeded' then
   insert into public.stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,original_job_id,reference,payload,status,last_error)
   values(new.business_id,new.booking_id,new.connected_account_id,'refund',f.id,new.id,'servonas:refund:'||f.id,
    jsonb_build_object('refundCents',f.amount_cents),'review','Tax allocation required')
   on conflict (business_id,kind,source_id) do nothing;
  end if;
 end loop;
 return new;
end $$;
create trigger bind_deferred_refund_tax after insert on public.stripe_tax_lifecycle_jobs
 for each row execute function public.bind_deferred_refund_tax();
revoke all on function public.bind_deferred_refund_tax() from public,anon,authenticated;
create trigger enqueue_reviewed_refund_tax after update of status on public.payment_refunds
 for each row execute function public.enqueue_reviewed_refund_tax();
revoke all on function public.enqueue_reviewed_refund_tax() from public,anon,authenticated;

-- Durable provider claim. No database function contacts Stripe.
alter table public.refund_review_requests
 add column execution_state text not null default 'disabled' check(execution_state in ('disabled','ready','processing','retry','awaiting_provider','complete','review')),
 add column first_attempt_at timestamptz,
 add column lease_token uuid,
 add column lease_until timestamptz;

create function public.claim_reviewed_refund(p_business uuid,p_request uuid)
returns table(refund_id uuid,payment_intent text,account_id text,amount_cents bigint,idempotency_key text,lease uuid)
language plpgsql security definer set search_path=public as $$
declare r public.refund_review_requests; p public.payments; f public.payment_refunds; bid uuid; token uuid;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 select * into r from public.refund_review_requests where business_id=p_business and id=p_request;
 if not found then raise exception 'Request not found'; end if;
 select * into p from public.payments where business_id=p_business and id=r.payment_id;
 select id into bid from public.bookings where business_id=p_business and (id=p.booking_id or (p.booking_id is null and job_id=p.job_id)) order by created_at desc limit 1;
 if bid is null then raise exception 'Booking not found'; end if;
 perform public.lock_booking_financial_operations(p_business,bid);
 select * into r from public.refund_review_requests where business_id=p_business and id=p_request for update;
 select * into p from public.payments where business_id=p_business and id=r.payment_id for update;
 select * into f from public.payment_refunds where business_id=p_business and id=r.refund_id for update;
 if r.status<>'approved' or r.execution_state not in ('ready','retry','processing') or f.status<>'pending'
  or f.provider_refund_id is not null then return; end if;
 if r.execution_state='processing' and r.lease_until>now() then return; end if;
 if r.first_attempt_at is not null and r.first_attempt_at<now()-interval '23 hours' then
  update public.refund_review_requests set execution_state='review',lease_token=null,lease_until=null where id=r.id;
  insert into public.refund_review_events(business_id,request_id,event) values(p_business,r.id,'retry_window_expired'); return;
 end if;
 if p.provider<>'stripe' or p.provider_payment_intent_id is null or p.status not in ('succeeded','partially_refunded')
  or not exists(select 1 from public.business_payment_accounts where business_id=p_business and provider='stripe' and provider_account_id=p.provider_account_id)
  or r.amount_cents>p.amount_cents-p.refunded_amount_cents then raise exception 'Payment requires review'; end if;
 token:=gen_random_uuid();
 update public.refund_review_requests set execution_state='processing',first_attempt_at=coalesce(first_attempt_at,now()),
  lease_token=token,lease_until=now()+interval '5 minutes' where id=r.id;
 insert into public.refund_review_events(business_id,request_id,event) values(p_business,r.id,'provider_claimed');
 return query select r.refund_id,p.provider_payment_intent_id,p.provider_account_id,r.amount_cents,'servonas-review-'||r.refund_id,token;
end $$;

create function public.release_reviewed_refund_retry(p_business uuid,p_request uuid,p_lease uuid)
returns boolean language plpgsql security definer set search_path=public as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 update public.refund_review_requests set execution_state=case when first_attempt_at<now()-interval '23 hours' then 'review' else 'retry' end,
  lease_token=null,lease_until=null where business_id=p_business and id=p_request and execution_state='processing' and lease_token=p_lease;
 if not found then return false; end if;
 insert into public.refund_review_events(business_id,request_id,event) values(p_business,p_request,'provider_outcome_unknown');
 return true;
end $$;

-- Approval alone never enables dispatch. This separate service action is
-- intentionally unavailable to authenticated users and has no application caller.
create function public.prepare_reviewed_refund(p_business uuid,p_request uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 update public.refund_review_requests set execution_state='ready' where business_id=p_business and id=p_request
  and status='approved' and execution_state='disabled';
 if not found then raise exception 'Approved disabled request required'; end if;
 insert into public.refund_review_events(business_id,request_id,event) values(p_business,p_request,'execution_prepared');
end $$;
revoke all on function public.claim_reviewed_refund(uuid,uuid),public.release_reviewed_refund_retry(uuid,uuid,uuid),
 public.prepare_reviewed_refund(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_reviewed_refund(uuid,uuid),public.release_reviewed_refund_retry(uuid,uuid,uuid),
 public.prepare_reviewed_refund(uuid,uuid) to service_role;

-- Existing invoice reconciliation must not bypass the review boundary.
create function public.protect_reviewed_refund() returns trigger
language plpgsql security definer set search_path=public as $$
declare r public.refund_review_requests;
begin
 select * into r from public.refund_review_requests where business_id=old.business_id and refund_id=old.id;
 if not found then return new; end if;
 if new.business_id<>old.business_id or new.payment_id<>old.payment_id or new.amount_cents<>old.amount_cents
  or new.idempotency_key<>old.idempotency_key then raise exception 'Reviewed refund identity is immutable'; end if;
 if auth.role() is distinct from 'service_role' and not (
  new.status='canceled' and old.status='pending' and r.status='withdrawn'
  and auth.uid() is not null and public.has_business_role(old.business_id,array['owner','admin'])
 ) then raise exception 'Reviewed refund requires service reconciliation' using errcode='42501'; end if;
 return new;
end $$;
create trigger protect_reviewed_refund before update on public.payment_refunds
 for each row execute function public.protect_reviewed_refund();

-- Include requires_action claims in the shared ledger limit.
create or replace function public.enforce_refund_limit() returns trigger
language plpgsql set search_path=public as $$
declare captured bigint; used bigint;
begin
 select amount_cents into captured from public.payments where id=new.payment_id and business_id=new.business_id for update;
 if captured is null then raise exception 'Payment does not belong to this business' using errcode='23503'; end if;
 if new.status not in ('pending','requires_action','succeeded') then return new; end if;
 select coalesce(sum(amount_cents),0) into used from public.payment_refunds
  where payment_id=new.payment_id and business_id=new.business_id and status in ('pending','requires_action','succeeded') and id<>new.id;
 if used+new.amount_cents>captured then raise exception 'Refund total cannot exceed captured payment amount' using errcode='23514'; end if;
 return new;
end $$;
revoke all on function public.protect_reviewed_refund() from public,anon,authenticated;

create function public.ready_reviewed_refund_tax(p_limit integer)
returns table(business_id uuid,refund_id uuid)
language plpgsql security definer set search_path=public as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 return query select r.business_id,r.refund_id from public.refund_review_requests r
 join public.payment_refunds f on f.business_id=r.business_id and f.id=r.refund_id and f.status='succeeded'
 join public.stripe_tax_lifecycle_jobs j on j.business_id=r.business_id and j.source_id=r.refund_id and j.kind='refund'
 join public.stripe_tax_lifecycle_jobs o on o.id=r.original_tax_job_id and o.business_id=r.business_id and o.status='posted'
 where r.status='approved' and j.status='review' and j.last_error='Tax allocation required'
 order by r.created_at limit greatest(1,least(coalesce(p_limit,50),100));
end $$;
revoke all on function public.ready_reviewed_refund_tax(integer) from public,anon,authenticated;
grant execute on function public.ready_reviewed_refund_tax(integer) to service_role;
commit;
