-- Read-only preview. Supply the independently authorized tenant UUID.
-- psql -v business_id=<tenant UUID> -f historical-failure-audit.sql
-- Job 139 is a known regression reference. Confirm the tenant and identity
-- before interpreting any matching row as Copper State Bounce.
begin transaction read only;
with ledger as (
 select b.id booking_id,b.business_id,
  coalesce(sum(case when p.status in ('succeeded','partially_refunded','refunded')
   then greatest(p.amount_cents-coalesce(p.refunded_amount_cents,0),0) else 0 end),0) net_cents,
  count(p.id) filter(where p.status in ('pending','processing','requires_action')) unsettled_records,
  count(p.id) filter(where p.status in ('failed','canceled')) failed_records
 from public.bookings b left join public.payments p on p.business_id=b.business_id
  and (p.booking_id=b.id or (p.booking_id is null and p.job_id=b.job_id))
 where b.business_id=:'business_id'::uuid group by b.id,b.business_id
)
select b.business_id,b.id booking_id,j.id job_id,j.job_number,
 j.status job_lifecycle,j.payment_status job_payment_status,b.total_cents,b.amount_paid_cents,
 b.refunded_cents,b.balance_due_cents,l.net_cents,l.unsettled_records,l.failed_records,
 case when l.unsettled_records>0 or l.net_cents<>coalesce(b.amount_paid_cents,0)-coalesce(b.refunded_cents,0)
  then 'manual financial review'
  when b.balance_due_cents=0 and j.payment_status<>'paid' and l.net_cents=coalesce(b.total_cents,0)
  then 'review paid projection'
  else 'inspect evidence' end review_recommendation
from public.bookings b join public.jobs j on j.business_id=b.business_id and j.id=b.job_id
join ledger l on l.business_id=b.business_id and l.booking_id=b.id
where b.business_id=:'business_id'::uuid and not j.is_deleted
 and (j.job_number::text='139' or (b.balance_due_cents=0 and j.payment_status<>'paid'))
order by j.job_number,b.id;
rollback;
