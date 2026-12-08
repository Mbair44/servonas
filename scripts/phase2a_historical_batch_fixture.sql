-- Disposable eight-booking fixture. Run after phase2a_fixture.sql on the
-- migrated PostgreSQL rehearsal database. No production identifiers are used.
begin;
\set tenant 'cb25acc0-3623-4c06-9041-89a88f4ad6ed'
insert into public.customers(id,business_id,first_name,last_name,email,phone)
select ('10000000-0000-0000-0000-'||lpad((100+i)::text,12,'0'))::uuid, :'tenant', 'Batch', 'Customer '||i,
       'issue99-batch-'||i||'@example.test', '+14805550'||lpad(i::text,4,'0')
from generate_series(1,8) i
on conflict (id) do nothing;

insert into public.jobs(id,business_id,customer_id,title,status,starts_at,ends_at,subtotal,tax_amount,booking_source,payment_status)
select ('20000000-0000-0000-0000-'||lpad((100+i)::text,12,'0'))::uuid, :'tenant',
       ('10000000-0000-0000-0000-'||lpad((100+i)::text,12,'0'))::uuid,
       'Issue 99 historical batch '||i, 'scheduled',
       ('2035-12-'||lpad((10+i)::text,2,'0')||' 17:00:00+00')::timestamptz,
       ('2035-12-'||lpad((10+i)::text,2,'0')||' 23:00:00+00')::timestamptz, 100, 0, 'website', 'partially_paid'
from generate_series(1,8) i
on conflict (id) do nothing;

insert into public.bookings(
 id,business_id,customer_id,job_id,rental_date,first_name,last_name,email,phone,
 address,city,zip_code,event_start_time,event_end_time,status,total_cents,
 subtotal_cents,tax_cents,discount_cents,amount_paid_cents,balance_due_cents,
 deposit_cents,refunded_cents,balance_charge_scheduled_for,conversion_method,
 stripe_customer_id,stripe_payment_method_id,final_payment_authorized_at,paid_at
)
select
 ('30000000-0000-0000-0000-'||lpad((100+i)::text,12,'0'))::uuid, :'tenant',
 ('10000000-0000-0000-0000-'||lpad((100+i)::text,12,'0'))::uuid,
 ('20000000-0000-0000-0000-'||lpad((100+i)::text,12,'0'))::uuid,
 ('2035-12-'||lpad((10+i)::text,2,'0'))::date, 'Batch', 'Customer '||i,
 'issue99-batch-'||i||'@example.test', '+14805550'||lpad(i::text,4,'0'),
 'Batch Address','Mesa','85201','09:00','17:00','confirmed',
 (case i when 1 then 3000 when 2 then 24500 when 3 then 18500 when 4 then 45000 when 5 then 37500 when 6 then 18500 when 7 then 9250 else 22500 end),
 (case i when 1 then 3000 when 2 then 24500 when 3 then 18500 when 4 then 45000 when 5 then 37500 when 6 then 18500 when 7 then 9250 else 22500 end),0,0,
 (case i when 1 then 1500 when 2 then 12250 when 3 then 9250 when 4 then 22500 when 5 then 18750 when 6 then 9250 when 7 then 4625 else 11250 end),
 (case i when 1 then 1500 when 2 then 12250 when 3 then 9250 when 4 then 22500 when 5 then 18750 when 6 then 9250 when 7 then 4625 else 11250 end),
 (case i when 1 then 1500 when 2 then 12250 when 3 then 9250 when 4 then 22500 when 5 then 18750 when 6 then 9250 when 7 then 4625 else 11250 end),0,
 '2035-12-01 12:00:00+00'::timestamptz,'online',
 'cus_issue99_batch_'||i,'pm_issue99_batch_'||i,
 '2035-11-30 12:00:00+00'::timestamptz,'2035-11-30 12:00:01+00'::timestamptz
from generate_series(1,8) i
on conflict (id) do nothing;

insert into public.payment_webhook_events(
 id,provider,provider_event_id,provider_account_id,event_type,processing_status,
 payload_hash,safe_metadata,processed_at
)
select
 ('40000000-0000-0000-0000-'||lpad((100+i)::text,12,'0'))::uuid,
 'stripe','evt_issue99_batch_'||i,'acct_fixture_csb','checkout.session.completed','processed',
 'hash_issue99_batch_'||i,
 jsonb_build_object(
   'business_id',:'tenant',
   'booking_id',('30000000-0000-0000-0000-'||lpad((100+i)::text,12,'0')),
   'job_id',('20000000-0000-0000-0000-'||lpad((100+i)::text,12,'0')),
   'payment_intent_id','pi_issue99_batch_'||i,
   'checkout_session_id','cs_issue99_batch_'||i,
   'provider_account_id','acct_fixture_csb',
   'payment_status','succeeded',
   'event_type','checkout.session.completed'
 ), now()
from generate_series(1,8) i
on conflict (id) do nothing;
commit;
