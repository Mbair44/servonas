-- Disposable fixture for the existing sales drilldown contract.
alter table bookings add column subtotal_cents bigint, add column discount_cents bigint,
 add column delivery_fee_cents bigint, add column tax_cents bigint;
alter table invoices add column fee_total_cents bigint, add column tax_total_cents bigint, add column customer_id uuid;
create table customers(id uuid,business_id uuid,email text);
create table booking_items(booking_id uuid,inventory_item_id uuid,item_name_snapshot text,
 unit_price_cents bigint,quantity numeric,operator_charge_cents bigint);
create table inventory_items(id uuid,business_id uuid,category_id uuid,name text,category text);
create table rental_inventory_categories(id uuid,business_id uuid,name text);
create table invoice_line_items(invoice_id uuid,business_id uuid,price_book_item_id uuid,
 service_id uuid,name_snapshot text,line_total_cents bigint,tax_amount_cents bigint);
create table price_book_items(id uuid,business_id uuid,category_id uuid,service_id uuid);
create table price_book_categories(id uuid,business_id uuid,name text);
create table services(id uuid,business_id uuid,name text);
insert into booking_items values ('30000000-0000-4000-8000-000000000002',null,'Folding chair',5000,1,0);
set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
select test_assert(exists(select 1 from jsonb_array_elements(
 sales_performance_details('10000000-0000-4000-8000-000000000001',
 (now() at time zone 'America/Phoenix')::date,(now() at time zone 'America/Phoenix')::date)
 ) r cross join lateral jsonb_array_elements(r->'itemWeights') w where w->>'item'='Folding chair'),
 'legacy item drilldown preserved');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
select test_assert(sales_performance_details('10000000-0000-4000-8000-000000000001',(now() at time zone 'America/Phoenix')::date,(now() at time zone 'America/Phoenix')::date) is not null,'legacy manager drilldown preserved');
reset role;
