-- Read-only. Run before release and again after an authorized amendment.
-- No token hashes, customer addresses or payment credentials are selected.
with scope as (
  select id, business_id, job_id from public.bookings
  where id='39501b97-b4ab-44be-a1ea-db94c51b0a9d'
    and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'
)
select
  now() as observed_at,
  b.booking_number, b.status, b.rental_starts_at, b.rental_ends_at,
  b.updated_at as booking_revision, b.subtotal_cents, b.discount_cents,
  b.tax_cents, b.total_cents, b.amount_paid_cents, b.balance_due_cents,
  b.payment_reconciliation_status, b.final_payment_authorized_at,
  b.final_payment_authorization_source, b.final_payment_authorization_version,
  b.balance_charge_scheduled_for,
  j.job_number, j.status as job_status, j.payment_status as job_payment_status,
  (select jsonb_agg(jsonb_build_object('item',i.inventory_item_id,'quantity',i.quantity,
     'unitPriceCents',i.unit_price_cents) order by i.inventory_item_id)
   from public.booking_items i where i.booking_id=b.id) as items,
  (select jsonb_agg(jsonb_build_object('resource',r.resource_inventory_item_id,
     'listing',r.listing_inventory_item_id,'quantity',r.quantity) order by r.resource_inventory_item_id)
   from public.booking_inventory_reservations r where r.business_id=b.business_id and r.booking_id=b.id) as reservations,
  (select jsonb_agg(jsonb_build_object('type',o.operation_type,'status',o.status,
     'equipment',o.equipment_summary) order by o.operation_type)
   from public.rental_operations o where o.business_id=b.business_id and o.booking_id=b.id) as operations,
  (select jsonb_agg(jsonb_build_object('status',p.status,'amount',p.amount_cents,
     'refunded',p.refunded_amount_cents,'provider',p.provider) order by p.created_at)
   from public.payments p where p.business_id=b.business_id and p.booking_id=b.id) as payments,
  (select jsonb_agg(jsonb_build_object('status',i.status,'total',i.grand_total_cents,
     'paid',i.amount_paid_cents,'balance',i.balance_due_cents))
   from public.invoices i where i.business_id=b.business_id and i.job_id=b.job_id and not i.is_deleted) as invoices,
  (select count(*) from public.p0_booking_checkout_claims c where c.business_id=b.business_id
     and c.booking_id=b.id and c.status='active') as active_checkout_claims,
  (select count(*) from public.rental_deposit_checkout_attempts a where a.business_id=b.business_id
     and a.booking_id=b.id and a.retired_at is null) as unretired_deposit_attempts,
  (select jsonb_agg(c.status) from public.completed_job_payment_operations c
   where c.business_id=b.business_id and c.job_id=b.job_id) as collection_operations,
  (select count(*) from public.booking_manage_tokens t where t.business_id=b.business_id
     and t.booking_id=b.id and t.revoked_at is null and (t.expires_at is null or t.expires_at>now())) as valid_manage_links,
  (select jsonb_agg(jsonb_build_object('type',a.change_type,'at',a.created_at) order by a.created_at)
   from public.booking_change_audit a where a.business_id=b.business_id and a.booking_id=b.id) as audit_events,
  (select jsonb_agg(jsonb_build_object('revision',a.revision_id,'tax',a.tax_adjustment_cents,
    'additionalDue',a.additional_amount_due_cents,'overpayment',a.collected_overpayment_cents))
   from public.booking_amendment_financial_adjustments a where a.business_id=b.business_id and a.booking_id=b.id) as adjustments
from scope s join public.bookings b on b.id=s.id and b.business_id=s.business_id
join public.jobs j on j.id=s.job_id and j.business_id=s.business_id;
