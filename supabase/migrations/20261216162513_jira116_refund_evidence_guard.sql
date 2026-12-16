-- Validate the same payment associations at request, approval and provider claim.
-- Existing financial records are never rewritten.
begin;
create function public.assert_refund_payment_evidence(p_business uuid,p_payment uuid)
returns void language plpgsql security definer set search_path=public as $$
declare p public.payments; b public.bookings; i public.invoices; x public.payments;
 bid uuid; jid uuid; iid uuid; n bigint; gross bigint:=0; refunded bigint:=0; ledger bigint; identities text[]:='{}'; ident text;
begin
 select * into p from public.payments where business_id=p_business and id=p_payment;
 if not found then raise exception 'Payment not found'; end if;
 if p.invoice_id is not null then
  select * into i from public.invoices where business_id=p_business and id=p.invoice_id and not is_deleted;
  if not found then raise exception 'Invoice association unavailable'; end if;
 end if;
 if p.booking_id is not null then
  select * into b from public.bookings where business_id=p_business and id=p.booking_id;
  if not found then raise exception 'Booking association unavailable'; end if;
 end if;
 jid:=coalesce(b.job_id,i.job_id,p.job_id);
 if p.job_id is not null and p.job_id is distinct from jid or b.id is not null and i.id is not null and b.job_id is distinct from i.job_id then
  raise exception 'Conflicting payment associations';
 end if;
 if jid is not null then
  select count(*) into n from public.bookings where business_id=p_business and job_id=jid;
  if n>1 then raise exception 'Ambiguous booking association'; end if;
  if n=1 and b.id is null then select * into b from public.bookings where business_id=p_business and job_id=jid; end if;
  select count(*) into n from public.invoices where business_id=p_business and job_id=jid and not is_deleted;
  if n>1 then raise exception 'Ambiguous invoice association'; end if;
  if n=1 and i.id is null then select * into i from public.invoices where business_id=p_business and job_id=jid and not is_deleted; end if;
 end if;
 bid:=b.id; iid:=i.id;
 for x in select * from public.payments where business_id=p_business and
  ((iid is not null and invoice_id=iid) or (bid is not null and booking_id=bid) or (jid is not null and job_id=jid))
 loop
  if (x.invoice_id is not null and x.invoice_id is distinct from iid)
   or (x.booking_id is not null and x.booking_id is distinct from bid)
   or (x.job_id is not null and x.job_id is distinct from jid) then raise exception 'Conflicting payment associations'; end if;
  if x.status not in ('succeeded','partially_refunded','refunded') then continue; end if;
  if x.amount_cents<0 or coalesce(x.refunded_amount_cents,0) not between 0 and x.amount_cents then raise exception 'Invalid payment amounts'; end if;
  if i.id is not null and trim(x.currency)<>trim(i.currency) then raise exception 'Payment currency mismatch'; end if;
  if x.provider='stripe' then
   if x.provider_account_id is null or x.provider_payment_intent_id is null or not exists(
    select 1 from public.business_payment_accounts a where a.business_id=p_business and a.provider='stripe'
     and a.provider_account_id=x.provider_account_id) then raise exception 'Stripe payment identity missing or outside tenant'; end if;
   ident:=x.provider_account_id||':'||x.provider_payment_intent_id;
   if ident=any(identities) then raise exception 'Duplicate Stripe payment identity'; end if;
   identities:=array_append(identities,ident);
  end if;
  select coalesce(sum(amount_cents),0) into ledger from public.payment_refunds where business_id=p_business and payment_id=x.id and status='succeeded';
  if ledger<>coalesce(x.refunded_amount_cents,0) then raise exception 'Payment refund ledger mismatch'; end if;
  gross:=gross+x.amount_cents; refunded:=refunded+coalesce(x.refunded_amount_cents,0);
 end loop;
 if gross=0 then raise exception 'No collected payment evidence'; end if;
 if i.id is not null and (gross<>i.amount_paid_cents or refunded<>i.amount_refunded_cents
  or greatest(0,i.grand_total_cents-gross+refunded)<>i.balance_due_cents) then raise exception 'Invoice totals require reconciliation'; end if;
 if b.id is not null and (gross<>b.amount_paid_cents or refunded<>coalesce(b.refunded_cents,0)
  or greatest(0,b.total_cents-gross+refunded)<>b.balance_due_cents) then raise exception 'Booking totals require reconciliation'; end if;
 if i.id is not null and b.id is not null and i.grand_total_cents<>b.total_cents then raise exception 'Invoice and booking totals differ'; end if;
end $$;

create function public.guard_refund_review_evidence() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if tg_op='INSERT' then perform public.assert_refund_payment_evidence(new.business_id,new.payment_id);
 elsif (new.status='approved' and old.status<>'approved') or (new.execution_state='processing' and old.execution_state<>'processing') then
  perform public.assert_refund_payment_evidence(new.business_id,new.payment_id);
 end if;
 return new;
end $$;
create trigger guard_refund_review_evidence before insert or update on public.refund_review_requests
 for each row execute function public.guard_refund_review_evidence();
revoke all on function public.assert_refund_payment_evidence(uuid,uuid),public.guard_refund_review_evidence() from public,anon,authenticated,service_role;
-- The legacy invoice workflow can issue or record refunds immediately.
-- Reviewed requests and service-only reconciliation replace that entry point.
revoke execute on function public.create_invoice_refund_request(uuid,uuid,bigint,text,text,text,text,text) from authenticated;
revoke execute on function public.reconcile_invoice_refund(uuid,uuid,text,text,text,timestamptz) from authenticated;
commit;
