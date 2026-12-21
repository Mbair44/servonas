-- Read-only verification for the proposed single-booking repair.
begin read only;
select b.booking_number,b.status,b.total_cents,b.deposit_cents,b.amount_paid_cents,b.balance_due_cents,
 b.payment_reconciliation_status,j.job_number,j.status as job_status,j.payment_status,
 (select count(*) from public.payments p where p.business_id=b.business_id and p.booking_id=b.id and p.status='succeeded') succeeded_payments,
 (select count(*) from public.rental_operations r where r.business_id=b.business_id and r.booking_id=b.id) operations
from public.bookings b left join public.jobs j on j.id=b.job_id and j.business_id=b.business_id
where b.id='177e60a6-8af3-4269-a853-2d311ca4309b' and b.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed';
select p.amount_cents,p.processing_fee_cents,p.platform_fee_cents,p.net_amount_cents,p.status,p.payment_purpose
from public.payments p where p.booking_id='177e60a6-8af3-4269-a853-2d311ca4309b'
 and p.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed';
select operation_type,status,schedule_confirmed,starts_at,ends_at from public.rental_operations
where booking_id='177e60a6-8af3-4269-a853-2d311ca4309b' and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed';
rollback;
