-- Synthetic target initialization; repair body is shared with production.
create temporary table repair_targets (
  booking_number integer, business_id uuid, booking_id uuid, customer_id uuid,
  job_id uuid, total_cents bigint, paid_cents bigint, due_cents bigint,
  scheduled_for timestamptz, authorized_at timestamptz, booking_status text,
  paid_at timestamptz, reconciliation_status text, stripe_customer_id text,
  stripe_payment_method_id text, job_status text, webhook_id uuid,
  provider_account_id text, payment_intent_id text, checkout_session_id text,
  charge_id text, gross_cents bigint, processing_fee_cents bigint,
  platform_fee_cents bigint, net_cents bigint, provider_paid_at timestamptz
);
insert into repair_targets
select row_number() over(order by b.id)::integer,b.business_id,b.id,b.customer_id,b.job_id,
 v.total_cents,b.amount_paid_cents,b.balance_due_cents,b.balance_charge_scheduled_for,
 b.final_payment_authorized_at,b.status,b.paid_at,b.payment_reconciliation_status,
 b.stripe_customer_id,b.stripe_payment_method_id,j.status,
 ('40000000-0000-0000-0000-'||lpad((100+row_number() over(order by b.id))::text,12,'0'))::uuid,
 'acct_fixture_csb',v.payment_intent_id,v.checkout_session_id,v.charge_id,
 v.gross_cents,v.processing_fee_cents,0,v.net_cents,'2035-11-30 12:00:01+00'::timestamptz
from public.bookings b join public.jobs j on j.business_id=b.business_id and j.id=b.job_id
cross join lateral (values
 (case row_number() over(order by b.id) when 1 then 3000 when 2 then 24500 when 3 then 18500 when 4 then 45000 when 5 then 37500 when 6 then 18500 when 7 then 9250 else 22500 end::bigint,
  case row_number() over(order by b.id) when 1 then 1500 when 2 then 12250 when 3 then 9250 when 4 then 22500 when 5 then 18750 when 6 then 9250 when 7 then 4625 else 11250 end::bigint,
  case row_number() over(order by b.id) when 1 then 74 when 2 then 385 when 3 then 298 when 4 then 683 when 5 then 574 when 6 then 298 when 7 then 164 else 356 end::bigint,
  case row_number() over(order by b.id) when 1 then 1426 when 2 then 11865 when 3 then 8952 when 4 then 21817 when 5 then 18176 when 6 then 8952 when 7 then 4461 else 10894 end::bigint,
  'pi_issue99_batch_'||row_number() over(order by b.id),'cs_issue99_batch_'||row_number() over(order by b.id),'ch_issue99_batch_'||row_number() over(order by b.id))
 ) as v(total_cents,gross_cents,processing_fee_cents,net_cents,payment_intent_id,checkout_session_id,charge_id)
where b.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed' and b.id::text like '30000000-0000-0000-0000-%';
