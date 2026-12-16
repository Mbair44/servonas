begin;
create function public.guard_offline_payment_void_evidence() returns trigger
language plpgsql security definer set search_path=public as $$
declare bid uuid; b public.bookings;
begin
 if old.provider<>'offline' or new.status<>'void' or old.status='void' then return new; end if;
 if auth.uid() is null or not public.has_business_role(old.business_id,array['owner','admin']) then
  raise exception 'Payment void permission denied' using errcode='42501';
 end if;
 if old.status<>'succeeded' or coalesce(old.refunded_amount_cents,0)<>0 or old.invoice_id is null
  or exists(select 1 from public.payment_refunds where business_id=old.business_id and payment_id=old.id and status in ('pending','requires_action','succeeded')) then
  raise exception 'Only an unrefunded, unreserved invoice payment can be voided';
 end if;
 perform public.assert_refund_payment_evidence(old.business_id,old.id);
 select b1.id into bid from public.bookings b1 join public.invoices i on i.business_id=b1.business_id and i.job_id=b1.job_id
  where i.business_id=old.business_id and i.id=old.invoice_id and not i.is_deleted;
 if bid is not null then
  select * into b from public.bookings where business_id=old.business_id and id=bid for update;
  update public.bookings set amount_paid_cents=amount_paid_cents-old.amount_cents,
   balance_due_cents=greatest(0,total_cents-(amount_paid_cents-old.amount_cents)+coalesce(refunded_cents,0))
   where business_id=old.business_id and id=bid;
 end if;
 return new;
end $$;
revoke all on function public.guard_offline_payment_void_evidence() from public,anon,authenticated,service_role;
create trigger guard_offline_payment_void_evidence before update of status on public.payments
 for each row execute function public.guard_offline_payment_void_evidence();
commit;
