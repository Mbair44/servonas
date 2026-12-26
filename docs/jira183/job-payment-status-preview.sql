-- Read-only preview. Run only with separately authorized read access.
-- psql -v business_id=<tenant UUID> -f job-payment-status-preview.sql
-- No writes or provider calls. Review rows requiring manual investigation.
begin transaction read only;
with candidates as (
 select b.id booking_id,b.business_id,b.job_id,b.status booking_status,
  b.total_cents,b.amount_paid_cents,b.refunded_cents,b.balance_due_cents,
  j.payment_status current_job_payment_status,
  count(*) over(partition by b.business_id,b.job_id) booking_count
 from public.bookings b join public.jobs j
 on j.business_id=b.business_id and j.id=b.job_id
 where b.business_id=:'business_id'::uuid and not j.is_deleted
), evidence as (
 select c.*,coalesce(l.net,0) ledger_net_cents
 from candidates c left join lateral (
  select sum(greatest(p.amount_cents-coalesce(p.refunded_amount_cents,0),0)) net
  from public.payments p where p.business_id=c.business_id
   and p.status in ('succeeded','partially_refunded','refunded')
   and (p.booking_id=c.booking_id or (p.booking_id is null and
    (p.job_id=c.job_id or exists(select 1 from public.invoices i where i.business_id=c.business_id
     and i.id=p.invoice_id and i.job_id=c.job_id and not i.is_deleted))))
 ) l on true
), proposed as (
 select e.*,case
  when booking_count<>1 or booking_status not in ('confirmed','paid','completed','pending_payment')
   or coalesce(total_cents,0)<0 or coalesce(amount_paid_cents,0)<0
   or coalesce(refunded_cents,0)<0 or coalesce(refunded_cents,0)>coalesce(amount_paid_cents,0)
   or ledger_net_cents<>coalesce(amount_paid_cents,0)-coalesce(refunded_cents,0)
   or coalesce(balance_due_cents,0)<>greatest(0,coalesce(total_cents,0)-coalesce(amount_paid_cents,0)+coalesce(refunded_cents,0))
   or current_job_payment_status='void' then null
  when coalesce(refunded_cents,0)>0 and amount_paid_cents=refunded_cents then 'refunded'
  when coalesce(balance_due_cents,0)=0 then 'paid'
  when coalesce(amount_paid_cents,0)-coalesce(refunded_cents,0)>0 then 'partially_paid'
  else 'unpaid' end proposed_status
 from evidence e
)
select business_id,booking_id,job_id,current_job_payment_status,proposed_status,
 total_cents,amount_paid_cents,refunded_cents,balance_due_cents,ledger_net_cents,
 case when proposed_status is null then 'review_required' else 'candidate' end review_state
from proposed where proposed_status is null or current_job_payment_status is distinct from proposed_status
order by job_id,booking_id;
rollback;
