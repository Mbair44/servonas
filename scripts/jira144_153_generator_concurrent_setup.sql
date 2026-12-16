-- Empty, disposable migrated database only. Destroy it after the concurrency gate.
\set ON_ERROR_STOP on
begin;
\ir jira144_153_generator_seed.sql
insert into public.inventory_items(id,business_id,name,daily_price_cents,quantity_available,stock_quantity,active)
values ('14400000-0000-0000-0000-000000000061','12600000-0000-0000-0000-000000000001','Concurrency generator',10000,1,1,true);
insert into public.job_addon_catalog(id,business_id,name,default_unit_price_cents,is_power_generator)
values ('14400000-0000-0000-0000-000000000031','12600000-0000-0000-0000-000000000001','Concurrency generator',5000,true);
insert into public.rental_generator_profiles(business_id,catalog_id,inventory_item_id)
values ('12600000-0000-0000-0000-000000000001','14400000-0000-0000-0000-000000000031','14400000-0000-0000-0000-000000000061');
insert into public.bookings(id,business_id,customer_id,status,rental_date,first_name,last_name,email,phone,
 address,city,zip_code,event_start_time,event_end_time,agreement_accepted_at,rental_starts_at,rental_ends_at,
 delivery_address,delivery_city,delivery_state,delivery_zip,subtotal_cents,tax_cents,total_cents,amount_paid_cents,balance_due_cents)
select '14400000-0000-0000-0000-000000000072',business_id,customer_id,'confirmed',rental_date,first_name,last_name,email,phone,
 address,city,zip_code,event_start_time,event_end_time,agreement_accepted_at,rental_starts_at,rental_ends_at,
 delivery_address,delivery_city,delivery_state,delivery_zip,5000,0,5000,0,5000
from public.bookings where id='12600000-0000-0000-0000-000000000071';
commit;
