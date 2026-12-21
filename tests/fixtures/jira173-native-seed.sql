insert into businesses values('cb25acc0-3623-4c06-9041-89a88f4ad6ed','Fixture','America/Phoenix');
insert into customers values('ce0569d8-dde3-4ce4-bde1-350ec5ce9c0e','cb25acc0-3623-4c06-9041-89a88f4ad6ed','Example','Customer',null);
insert into business_payment_accounts values('cb25acc0-3623-4c06-9041-89a88f4ad6ed','stripe','acct_fixture');
insert into jobs(id,business_id,customer_id,status,payment_status) values
 ('6079d99d-1f7e-429f-b4eb-635c9a04fbe4','cb25acc0-3623-4c06-9041-89a88f4ad6ed','ce0569d8-dde3-4ce4-bde1-350ec5ce9c0e','scheduled','unpaid'),
 ('00000000-0000-4000-8000-000000000012','cb25acc0-3623-4c06-9041-89a88f4ad6ed','ce0569d8-dde3-4ce4-bde1-350ec5ce9c0e','scheduled','unpaid');
insert into bookings(id,business_id,booking_number,customer_id,job_id,status,total_cents,deposit_cents,amount_paid_cents,balance_due_cents,
 stripe_checkout_session_id,agreement_accepted_at,rental_starts_at,rental_ends_at,delivery_address)
values
 ('177e60a6-8af3-4269-a853-2d311ca4309b','cb25acc0-3623-4c06-9041-89a88f4ad6ed',185,'ce0569d8-dde3-4ce4-bde1-350ec5ce9c0e',
  '6079d99d-1f7e-429f-b4eb-635c9a04fbe4','pending_payment',21119,10560,0,21119,'cs_fixture',now(),'2026-12-25 07:00Z','2026-12-26 06:59Z','Example'),
 ('00000000-0000-4000-8000-000000000011','cb25acc0-3623-4c06-9041-89a88f4ad6ed',186,'ce0569d8-dde3-4ce4-bde1-350ec5ce9c0e',
  '00000000-0000-4000-8000-000000000012','pending_payment',21119,10560,0,21119,'cs_concurrent',now(),'2026-12-25 07:00Z','2026-12-26 06:59Z','Example');
insert into booking_items(booking_id,status,rental_date,item_name_snapshot,quantity)
 select id,'pending_payment','2026-12-25','Example rental',1 from bookings;
insert into booking_confirmation_origins(business_id,booking_id,source)
 select business_id,id,'customer' from bookings;
-- Historical successful payment with missing fee evidence, exactly as in the incident.
insert into payments(id,business_id,customer_id,booking_id,job_id,provider,provider_account_id,provider_payment_intent_id,
 provider_checkout_session_id,provider_charge_id,amount_cents,status,idempotency_key,payment_method_type,currency,
 processing_fee_cents,platform_fee_cents,net_amount_cents,paid_at,payment_purpose)
values('16f83ef7-7b57-4cf9-b7aa-d205c4325807','cb25acc0-3623-4c06-9041-89a88f4ad6ed','ce0569d8-dde3-4ce4-bde1-350ec5ce9c0e',
 '177e60a6-8af3-4269-a853-2d311ca4309b','6079d99d-1f7e-429f-b4eb-635c9a04fbe4','stripe','acct_fixture','pi_fixture','cs_fixture',
 'ch_fixture',10560,'succeeded','rental:acct_fixture:pi_fixture','card','USD',0,0,10560,now(),'deposit');
update booking_confirmation_events set state='complete' where event_type='booking_payment_received';

insert into business_notifications(business_id,external_resource_id,dedupe_key,status,metadata)
values('cb25acc0-3623-4c06-9041-89a88f4ad6ed','177e60a6-8af3-4269-a853-2d311ca4309b',
 'paid-booking-job-failure:177e60a6-8af3-4269-a853-2d311ca4309b','unread','{}');
