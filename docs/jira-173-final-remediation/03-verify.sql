-- Read-only after separately approved work. No provider calls.
begin read only;
select b.booking_number,b.status,b.total_cents,b.deposit_cents,b.amount_paid_cents,b.balance_due_cents,
 b.balance_charge_scheduled_for,j.job_number,j.status job_status,j.payment_status,
 p.id payment_id,p.status payment_status,p.amount_cents,p.processing_fee_cents,p.platform_fee_cents,p.net_amount_cents,
 p.provider_payment_intent_id,p.provider_charge_id
from public.bookings b join public.jobs j on j.id=b.job_id and j.business_id=b.business_id
join public.payments p on p.booking_id=b.id and p.business_id=b.business_id
where b.id='177e60a6-8af3-4269-a853-2d311ca4309b' and b.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed';
select operation_type,status,starts_at,ends_at,schedule_confirmed from public.rental_operations
where booking_id='177e60a6-8af3-4269-a853-2d311ca4309b' and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed';
select event_type,state,count(*) from public.booking_confirmation_events
where booking_id='177e60a6-8af3-4269-a853-2d311ca4309b' and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed' group by event_type,state;
select event_type,metadata,created_at from public.billing_audit_events
where payment_id='16f83ef7-7b57-4cf9-b7aa-d205c4325807' and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'
 and event_type in ('stripe_processing_fee_corrected','rental_booking_reconciled');
select type,status from public.business_notifications where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'
 and dedupe_key='paid-booking-job-failure:177e60a6-8af3-4269-a853-2d311ca4309b';
select count(*) payment_count,count(*) filter(where status='succeeded') succeeded_count
from public.payments where booking_id='177e60a6-8af3-4269-a853-2d311ca4309b'
 and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed';
select channel,template_key,status,count(*) from public.job_communication_events
where job_id='6079d99d-1f7e-429f-b4eb-635c9a04fbe4' group by channel,template_key,status;
rollback;
