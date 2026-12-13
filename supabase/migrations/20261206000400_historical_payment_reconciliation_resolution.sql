-- #99 Phase 1C: expose an explicit, audited resolution path for blocked history.
begin;

create or replace function public.resolve_rental_payment_reconciliation(
  p_business_id uuid,p_booking_id uuid,p_payment_id uuid,p_evidence jsonb
) returns void language plpgsql security definer set search_path=public as $$
declare b public.bookings%rowtype; p public.payments%rowtype;
begin
  if auth.uid() is null or not public.has_business_role(p_business_id,array['owner','admin','manager']) then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if jsonb_typeof(coalesce(p_evidence,'{}'::jsonb))<>'object' or p_evidence='{}'::jsonb then
    raise exception 'verified reconciliation evidence is required' using errcode='22023';
  end if;
  select * into b from public.bookings where id=p_booking_id and business_id=p_business_id for update;
  if not found then raise exception 'booking_not_found' using errcode='P0002'; end if;
  select * into p from public.payments where id=p_payment_id and business_id=p_business_id and booking_id=p_booking_id and status='succeeded' for share;
  if not found then raise exception 'verified_payment_not_found' using errcode='P0002'; end if;
  update public.bookings set payment_reconciliation_status='clear',payment_reconciliation_reason=null,updated_at=now()
    where id=b.id and business_id=p_business_id;
  insert into public.billing_audit_events(business_id,customer_id,job_id,payment_id,event_type,metadata)
  select p_business_id,b.customer_id,b.job_id,p.id,'historical_payment_reconciliation_resolved',
    jsonb_build_object('evidence',p_evidence,'booking_id',b.id)
  where not exists (select 1 from public.billing_audit_events e
    where e.business_id=p_business_id and e.payment_id=p.id
      and e.event_type='historical_payment_reconciliation_resolved');
end $$;
revoke all on function public.resolve_rental_payment_reconciliation(uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function public.resolve_rental_payment_reconciliation(uuid,uuid,uuid,jsonb) to authenticated;
commit;
