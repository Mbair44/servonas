-- Forward migration matching the already-applied production checkout hotfix.
-- Unpaid deposit-split bookings may collect the outstanding total, not merely the post-deposit balance.
CREATE OR REPLACE FUNCTION public.claim_p0_booking_checkout(p_business uuid, p_booking uuid, p_amount bigint, p_request text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b public.bookings; c public.p0_booking_checkout_claims; result uuid; collectible bigint;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 perform public.lock_booking_financial_operations(p_business,p_booking);
 select * into b from public.bookings where business_id=p_business and id=p_booking for update;
 collectible:=coalesce(b.balance_due_cents,0);
 if b.status='pending_payment'
  and coalesce(b.amount_paid_cents,0)=0 and b.paid_at is null
  and coalesce(b.refunded_cents,0)=0
  and b.payment_reconciliation_status='clear'
  and b.deposit_cents>0 and b.balance_due_cents>=0
  and b.total_cents::bigint=b.deposit_cents::bigint+b.balance_due_cents::bigint
  and not exists(select 1 from public.booking_amendment_financial_adjustments a where a.business_id=p_business and a.booking_id=p_booking)
 then collectible:=b.total_cents; end if;
 if p_amount is null or p_amount<=0 or nullif(p_request,'') is null or p_amount>collectible
  or b.payment_reconciliation_status='reconciliation_required' then raise exception 'Balance unavailable' using errcode='55000'; end if;
 select * into c from public.p0_booking_checkout_claims where business_id=p_business and booking_id=p_booking and status='active' for update;
 if found then
  if c.request_key=p_request and c.amount_cents=p_amount then return c.id; end if;
  raise exception 'Checkout already active' using errcode='55000';
 end if;
 if exists(select 1 from public.payments p where p.business_id=p_business and
  (p.booking_id=p_booking or (b.job_id is not null and p.job_id=b.job_id))
  and p.status in ('pending','processing','requires_action')) then raise exception 'Payment pending' using errcode='55000'; end if;
 insert into public.p0_booking_checkout_claims(business_id,booking_id,amount_cents,request_key)
 values(p_business,p_booking,p_amount,p_request) returning id into result;
 return result;
end $function$;
revoke all on function public.claim_p0_booking_checkout(uuid,uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.claim_p0_booking_checkout(uuid,uuid,bigint,text) to service_role;
