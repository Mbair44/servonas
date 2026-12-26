begin;
-- Only unambiguous, ledger-reconciled bookings may update a job projection.
-- A null result signals review and never authorizes a financial mutation.
create function public.booking_job_payment_projection(p_business uuid,p_booking uuid)
returns text language sql stable security definer set search_path=public as $$
 select case
  when b.job_id is null or b.status not in ('confirmed','paid','completed','pending_payment') then null
  when b.total_cents is null or b.amount_paid_cents is null or b.balance_due_cents is null then null
  when (select count(*) from public.bookings x where x.business_id=b.business_id and x.job_id=b.job_id)<>1 then null
  when coalesce(b.total_cents,0)<0 or coalesce(b.amount_paid_cents,0)<0
    or coalesce(b.refunded_cents,0)<0 or coalesce(b.refunded_cents,0)>coalesce(b.amount_paid_cents,0) then null
  when coalesce(l.net,0)<>coalesce(b.amount_paid_cents,0)-coalesce(b.refunded_cents,0) then null
  when coalesce(b.balance_due_cents,0)<>greatest(0,coalesce(b.total_cents,0)-coalesce(b.amount_paid_cents,0)+coalesce(b.refunded_cents,0)) then null
  when coalesce(b.refunded_cents,0)>0 and coalesce(b.amount_paid_cents,0)=coalesce(b.refunded_cents,0) then 'refunded'
  when coalesce(b.balance_due_cents,0)=0 then 'paid'
  when coalesce(b.amount_paid_cents,0)-coalesce(b.refunded_cents,0)>0 then 'partially_paid'
  else 'unpaid' end
 from public.bookings b
 left join lateral (
  select sum(greatest(p.amount_cents-coalesce(p.refunded_amount_cents,0),0)) as net
  from public.payments p where p.business_id=b.business_id
   and p.status in ('succeeded','partially_refunded','refunded')
   and (p.booking_id=b.id or (p.booking_id is null and
     (p.job_id=b.job_id or exists(select 1 from public.invoices i where i.business_id=b.business_id
      and i.id=p.invoice_id and i.job_id=b.job_id and not i.is_deleted))))
 ) l on true
 where b.business_id=p_business and b.id=p_booking
$$;
revoke all on function public.booking_job_payment_projection(uuid,uuid) from public,anon,authenticated;
grant execute on function public.booking_job_payment_projection(uuid,uuid) to service_role;

-- Prefer the explicit booking identity, including standalone bookings.
-- Legacy job-only payments must have exactly one matching booking.
create or replace function public.reconcile_booking_after_payment()
returns trigger language plpgsql security definer set search_path=public as $$
declare b public.bookings; job_ref uuid; matches bigint; paid bigint; balance bigint;
begin
 if new.status<>'succeeded' or coalesce(old.status,'') in ('succeeded','partially_refunded','refunded') then return new; end if;
 if new.booking_id is not null then
  select * into b from public.bookings where business_id=new.business_id and id=new.booking_id for update;
  if not found then raise exception 'Payment booking tenant mismatch' using errcode='42501'; end if;
 else
  job_ref:=new.job_id;
  if job_ref is null and new.invoice_id is not null then
   select job_id into job_ref from public.invoices where business_id=new.business_id and id=new.invoice_id;
  end if;
  if job_ref is null then return new; end if;
  select count(*) into matches from public.bookings where business_id=new.business_id and job_id=job_ref;
  if matches=0 then return new; end if;
  if matches<>1 then raise exception 'Ambiguous payment booking' using errcode='55000'; end if;
  select * into b from public.bookings where business_id=new.business_id and job_id=job_ref for update;
 end if;
 paid:=least(greatest(coalesce(b.total_cents,0)+coalesce(b.refunded_cents,0),0),
  greatest(coalesce(b.amount_paid_cents,0),0)+greatest(coalesce(new.amount_cents,0),0));
 balance:=greatest(0,coalesce(b.total_cents,0)-paid+coalesce(b.refunded_cents,0));
 update public.bookings set amount_paid_cents=paid,balance_due_cents=balance,
  balance_charge_scheduled_for=case when balance=0 then null else balance_charge_scheduled_for end,
  updated_at=now() where business_id=b.business_id and id=b.id;
 return new;
end $$;

create function public.sync_booking_job_payment_projection() returns trigger
language plpgsql security definer set search_path=public as $$
declare projected text;
begin
 if new.job_id is null then return new; end if;
 projected:=public.booking_job_payment_projection(new.business_id,new.id);
 if projected is null then return new; end if;
 update public.jobs set payment_status=projected,updated_at=now()
 where business_id=new.business_id and id=new.job_id and not is_deleted
  and payment_status<>'void' and payment_status is distinct from projected;
 -- Booking status changes can trigger rental operation and inventory work.
 -- Keep lifecycle unchanged; financial status is projected from the balance.
 return new;
end $$;
revoke all on function public.sync_booking_job_payment_projection() from public,anon,authenticated;
create trigger sync_booking_job_payment_projection
after insert or update of total_cents,amount_paid_cents,refunded_cents,balance_due_cents,job_id
on public.bookings for each row execute function public.sync_booking_job_payment_projection();
-- Bind the displayed obligation to the claim under the same lock used by
-- amendments, staff collection and scheduled collection.
create function public.claim_jira183_booking_checkout(
 p_business uuid,p_booking uuid,p_amount bigint,p_request text,p_revision timestamptz
) returns uuid language plpgsql security definer set search_path=public as $$
declare b public.bookings; i public.invoices; ledger_net bigint; invoice_count bigint;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 perform public.lock_booking_financial_operations(p_business,p_booking);
 select * into b from public.bookings where business_id=p_business and id=p_booking for update;
 if not found or b.updated_at is distinct from p_revision
  or b.status not in ('paid','confirmed','completed') or p_amount is distinct from b.balance_due_cents
  or p_amount<=0 or b.total_cents is null or b.amount_paid_cents is null or b.balance_due_cents is null
  or b.amount_paid_cents<0 or b.total_cents<0 or coalesce(b.refunded_cents,0)<0
  or coalesce(b.refunded_cents,0)>b.amount_paid_cents or b.payment_reconciliation_status='reconciliation_required'
  or greatest(0,b.total_cents-b.amount_paid_cents+coalesce(b.refunded_cents,0))<>p_amount
 then raise exception 'Booking obligation changed' using errcode='55000'; end if;
 -- The locked booking balance must agree with successful payment evidence.
 -- A revised total is never sufficient evidence of money already collected.
 if b.job_id is not null then
  if public.booking_job_payment_projection(p_business,p_booking) is null then
   raise exception 'Booking payment evidence requires reconciliation' using errcode='55000';
  end if;
 else
  select coalesce(sum(greatest(p.amount_cents-coalesce(p.refunded_amount_cents,0),0)),0)
   into ledger_net from public.payments p where p.business_id=p_business and p.booking_id=p_booking
    and p.status in ('succeeded','partially_refunded','refunded');
  if ledger_net<>b.amount_paid_cents-coalesce(b.refunded_cents,0) then
   raise exception 'Booking payment evidence requires reconciliation' using errcode='55000';
  end if;
 end if;
 if b.job_id is not null then
  select count(*) into invoice_count from public.invoices x
   where x.business_id=p_business and x.job_id=b.job_id and not x.is_deleted and x.status is distinct from 'void';
  if invoice_count>1 then raise exception 'Invoice selection requires review' using errcode='55000'; end if;
  if invoice_count=1 then
   select * into i from public.invoices x where x.business_id=p_business and x.job_id=b.job_id
    and not x.is_deleted and x.status is distinct from 'void' for update;
   if i.grand_total_cents is distinct from b.total_cents::bigint
    or i.balance_due_cents is distinct from b.balance_due_cents::bigint or i.amount_paid_cents is null
    or i.amount_paid_cents-coalesce(i.amount_refunded_cents,0)<>b.amount_paid_cents-coalesce(b.refunded_cents,0)
   then raise exception 'Invoice payment evidence requires reconciliation' using errcode='55000'; end if;
  end if;
 end if;
 if b.job_id is not null and (select count(*) from public.bookings x where x.business_id=p_business and x.job_id=b.job_id)<>1
 then raise exception 'Ambiguous booking job' using errcode='55000'; end if;
 if b.job_id is not null and exists(
  select 1 from public.completed_job_payment_operations o
  where o.business_id=p_business and o.job_id=b.job_id
   and o.status in ('quarantined','ready','provider_pending','processing','requires_action')
 ) then raise exception 'Collection requires reconciliation' using errcode='55000'; end if;
 return public.claim_p0_booking_checkout(p_business,p_booking,p_amount,p_request);
end $$;
revoke all on function public.claim_jira183_booking_checkout(uuid,uuid,bigint,text,timestamptz) from public,anon,authenticated;
grant execute on function public.claim_jira183_booking_checkout(uuid,uuid,bigint,text,timestamptz) to service_role;
create or replace function public.claim_invoice_webhook_event(p_event text,p_account text,p_type text,p_hash text,p_payment text)
returns table(event_id uuid,claim_token uuid,disposition text)
language plpgsql security definer set search_path=public as $$
declare e public.payment_webhook_events; tok uuid:=gen_random_uuid();
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 if nullif(p_account,'') is null then raise exception 'Account required'; end if;
 insert into public.payment_webhook_events(provider,provider_event_id,provider_account_id,event_type,processing_status,attempt_count,payload_hash,safe_metadata)
 values('stripe',p_event,p_account,p_type,'pending',0,p_hash,jsonb_build_object('payment_id',p_payment,'claim_reference',p_payment))
 on conflict(provider,provider_event_id) do nothing;
 select * into e from public.payment_webhook_events where provider='stripe' and provider_event_id=p_event for update;
 if e.provider_account_id is distinct from p_account or e.event_type<>p_type or e.payload_hash<>p_hash
  or coalesce(e.safe_metadata->>'claim_reference',
    case when e.safe_metadata->>'workflow'='customer_balance'
     then 'checkout:'||(e.safe_metadata->>'checkout_session_id')||':'||(e.safe_metadata->>'booking_id') end,
    e.safe_metadata->>'payment_id') is distinct from p_payment then
  raise exception 'Webhook identity mismatch' using errcode='42501';
 end if;
 if e.processing_status in ('processed','ignored') then return query select e.id,null::uuid,'done'::text; return; end if;
 if e.processing_status='processing' and e.processing_until>now() then
  return query select e.id,null::uuid,'busy'::text; return;
 end if;
 -- Legacy processing records without a lease are immediately recoverable.
 update public.payment_webhook_events set processing_status='processing',processing_token=tok,
 processing_until=now()+interval '5 minutes',attempt_count=attempt_count+1,last_error=null where id=e.id;
 return query select e.id,tok,'claimed'::text;
end $$;
commit;
