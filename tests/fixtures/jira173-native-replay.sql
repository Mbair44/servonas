begin;
select record_rental_stripe_payment('cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-4000-8000-000000000011',
 'ce0569d8-dde3-4ce4-bde1-350ec5ce9c0e','00000000-0000-4000-8000-000000000012',null,
 'acct_fixture','pi_concurrent','cs_concurrent','ch_concurrent',10560,336,0,10224,'usd','card',now(),'deposit','rental:acct_fixture:pi_concurrent');
select pg_sleep(0.3);
select confirm_legacy_rental_booking('cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-4000-8000-000000000011',
 '{"stripe_checkout_session_id":"cs_concurrent","stripe_payment_intent_id":"pi_concurrent","deposit_cents":10560,"amount_paid_cents":10560,"balance_due_cents":10559}');
update jobs set payment_status='partially_paid' where id='00000000-0000-4000-8000-000000000012' and business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed';
commit;
