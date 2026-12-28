begin;
set local lock_timeout='5s';
create or replace function public.technician_operational_payment_summary_v2(p_job_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare j public.jobs%rowtype; i public.invoices%rowtype; b public.bookings%rowtype;
 state text:='financial_state_unavailable'; reason text; collect boolean:=false;
 paid bigint:=0; due bigint; refunds bigint:=0;
begin
 select * into j from public.jobs where id=p_job_id and not is_deleted;
 if not found then reason:='access_denied';
 elsif not public.has_active_financial_identity() or not (
  public.can_view_operational_job_payment(j.business_id,p_job_id)
  or (public.is_assigned_technician(j.business_id,p_job_id) and exists(
   select 1 from public.business_members m join public.businesses biz on biz.id=m.business_id and not biz.is_deleted
   where m.business_id=j.business_id and m.user_id=auth.uid()
  ))
 ) then reason:='access_denied';
 else
  collect:=public.can_collect_assigned_job_payment(j.business_id,p_job_id);
  select * into b from public.bookings where business_id=j.business_id and job_id=p_job_id
   order by created_at desc limit 1;
  select * into i from public.invoices where business_id=j.business_id and job_id=p_job_id
   and not is_deleted order by created_at desc limit 1;
  if i.id is not null then
   if i.status in ('void','refunded','draft','partially_refunded') or exists(select 1 from public.payments p where p.business_id=j.business_id and p.invoice_id=i.id and coalesce(p.refunded_amount_cents,0)>0) then state:='office_attention_required'; reason:='invoice_not_collectible';
   elsif i.balance_due_cents is null or i.grand_total_cents is null or i.balance_due_cents<0
      or i.grand_total_cents<0 or i.balance_due_cents>i.grand_total_cents
      or (b.id is not null and (b.balance_due_cents is distinct from i.balance_due_cents or b.total_cents is distinct from i.grand_total_cents)) then
    reason:='booking_invoice_balance_conflict';
   elsif i.grand_total_cents=0 and i.balance_due_cents=0 and (b.id is null or b.total_cents=0) then state:='no_payment_required';
   elsif i.grand_total_cents=0 then reason:='booking_invoice_total_conflict';
   elsif i.balance_due_cents=0 then
    select coalesce(sum(p.amount_cents),0),coalesce(sum(p.refunded_amount_cents),0)
    into paid,refunds from public.payments p where p.business_id=j.business_id
      and (p.invoice_id=i.id or p.job_id=j.id or p.booking_id=b.id) and p.status='succeeded' and p.currency=i.currency;
    if paid=i.grand_total_cents and refunds=0 and i.amount_paid_cents=i.grand_total_cents then
      state:='fully_paid';
    else reason:='payment_evidence_missing'; end if;
   elsif i.balance_due_cents>0 and (
    select a.status from public.payment_attempts a where a.business_id=j.business_id and a.invoice_id=i.id
    order by a.attempted_at desc,a.created_at desc,a.id desc limit 1
   )='failed' then state:='office_attention_required'; reason:='payment_intervention_required';
   elsif i.balance_due_cents>0 then
    if j.status in ('scheduled','confirmed','dispatched','en_route','arrived','in_progress')
       and i.deposit_required_cents>0 and i.amount_paid_cents<i.deposit_required_cents then
     state:='payment_required_before_delivery';
    else state:='outstanding_balance'; end if;
    due:=i.balance_due_cents;
   end if;
  elsif b.id is null and j.total_amount=0 and not exists(
   select 1 from public.payments p where p.business_id=j.business_id and p.job_id=j.id and p.amount_cents>0
  ) then state:='no_payment_required';
  elsif b.id is null then reason:='invoice_and_booking_missing';
  elsif b.total_cents is null or b.balance_due_cents is null or b.total_cents<0 or b.balance_due_cents<0
   or b.balance_due_cents>b.total_cents or b.amount_paid_cents is null
   or b.total_cents-b.amount_paid_cents+coalesce(b.refunded_cents,0)<>b.balance_due_cents then
   reason:='booking_balance_conflict';
  elsif b.total_cents=0 and b.balance_due_cents=0 then state:='no_payment_required';
  else
   select coalesce(sum(p.amount_cents),0),coalesce(sum(p.refunded_amount_cents),0) into paid,refunds
   from public.payments p where p.business_id=j.business_id and (p.booking_id=b.id or p.job_id=j.id)
    and p.status='succeeded' and p.currency='USD';
   if refunds<>0 or paid<>b.amount_paid_cents then reason:='payment_evidence_missing';
   elsif b.balance_due_cents=0 and paid=b.total_cents then state:='fully_paid';
   elsif b.balance_due_cents>0 and j.status in ('scheduled','confirmed','dispatched','en_route','arrived','in_progress') then
    state:='payment_required_before_delivery';
   else state:='outstanding_balance'; end if;
  end if;
 end if;
 collect:=coalesce(collect and due>0 and state in ('outstanding_balance','payment_required_before_delivery')
   and i.status in ('sent','viewed','partially_paid','overdue'),false);
 return jsonb_build_object('version',2,'payment_state',state,'collection_authorized',collect,
  'permitted_methods',case when collect then jsonb_build_array('cash','check') else '[]'::jsonb end,
  'authorized_amount_cents',case when collect then due else null end,
  'partial_payments_allowed',collect and coalesce(i.allow_partial_payments,false),
  'minimum_partial_payment_cents',case when collect then i.minimum_partial_payment_cents else null end,
  'reason',reason);
end $$;

revoke all on function public.technician_operational_payment_summary_v2(uuid) from public,anon;
grant execute on function public.technician_operational_payment_summary_v2(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
