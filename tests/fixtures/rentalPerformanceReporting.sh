# Authorization, date scope and immutable categories in the existing fixture DB.
sql <<'SQL'
alter table bookings add column is_test_booking boolean not null default false,
 add column operator_total_cents integer not null default 0, add column created_at timestamptz not null default now();
alter table booking_items add column if not exists option_adjustment_cents integer default 0;
alter table booking_items add column if not exists duration_adjustment_cents integer default 0;
alter table booking_items add column if not exists operator_charge_cents integer default 0;
alter table inventory_items add column category text, add column category_id uuid;
alter table booking_amendments add column applied_at timestamptz;
create table rental_inventory_categories(id uuid primary key,business_id uuid,name text);
create table if not exists booking_bundle_item_allocations(business_id uuid,booking_item_id uuid,allocated_rental_revenue_cents bigint);
create table if not exists smart_upsell_offers(id uuid primary key,business_id uuid,booking_id uuid,status text,
 viewed_at timestamptz,checkout_started_at timestamptz,discounted_price_cents integer);
create or replace function public.has_business_role(uuid,text[]) returns boolean language sql as $$
 select $1::text=current_setting('test.report_tenant',true) and 'manager'=any($2)
$$;
grant usage on schema auth to authenticated,service_role;
create or replace function auth.role() returns text language sql stable as $$select current_user::text$$;
grant select on bookings,jobs,booking_bundle_selections,booking_charge_lines,booking_items,inventory_items,
 rental_inventory_categories,booking_bundle_item_allocations,booking_inventory_reservations,smart_upsell_offers,booking_amendments
 to authenticated,service_role;
SQL
sql -f supabase/migrations/20260921000500_fix_rental_item_final_net_revenue.sql
sql -f supabase/migrations/20261204000300_rental_performance_reporting.sql
sql -qc "update inventory_items set category='Furniture' where id in ('$table_id','$chair_id');
 update inventory_items set category='Inflatable' where id='$house_id'"
report_booking_attempt="$(q "$(setup_request 101 2034-05-10 true 2400 0)")"
report_booking="${report_booking_attempt%:*}"
eq "$(q "$(finalize "$report_booking" report 0)")" finalized 'attributed report booking confirmed'
report_job=85000000-0000-4000-8000-000000000101
report_other=00000000-0000-0000-0000-000000000002
report_offer=85000000-0000-4000-8000-000000000102
sql -qc "insert into jobs(id,business_id,status,customer_id,title)
 select '$report_job',business_id,'completed',customer_id,'Rental report fixture' from bookings where id='$report_booking';
 update bookings set job_id='$report_job',created_at='2034-01-05T12:00:00Z' where id='$report_booking';
 update inventory_items set category='Renamed category' where id='$table_id';
 insert into smart_upsell_offers values('$report_offer','$tenant','$report_booking','accepted','2034-01-07','2034-01-07',2000),
 ('85000000-0000-4000-8000-000000000103','$tenant','$report_booking','checkout_pending','2034-01-07','2034-01-07',1000);
 insert into booking_amendments(id,business_id,booking_id,status,applied_at,pricing_snapshot) values
 (gen_random_uuid(),'$tenant','$report_booking','applied','2034-01-08',jsonb_build_object('smart_upsell_offer_id','$report_offer')),
 (gen_random_uuid(),'$tenant','$report_booking','applied','2034-01-09',jsonb_build_object('smart_upsell_offer_id','$report_offer'));
 insert into bookings(business_id,status,created_at,is_test_booking) values
 ('$tenant','confirmed','2034-01-04',true),('$report_other','confirmed','2034-01-04',false),
 ('$tenant','pending_payment','2034-01-04',false);"
report_query="select payload from rental_performance_booking_rows('$tenant','2034-01-01','2034-01-06')"
eq "$(q "set role authenticated; select count(*) from rental_inventory_performance('$tenant')")" 0 'legacy RPC denies nonfinancial users'
eq "$(q "set role authenticated; select count(*) from ($report_query) r")" 0 'staff outside financial roles cannot read report'
eq "$(q "set role authenticated; set test.report_tenant='$report_other'; select count(*) from ($report_query) r")" 0 'another tenant cannot read report'
eq "$(q "set role authenticated; set test.report_tenant='$tenant'; select count(*) from ($report_query) r")" 1 'manager receives only qualifying tenant bookings'
eq "$(q "set role service_role; select (payload->>'total')||':'||(payload#>>'{snapshot,setupService,feeCents}') from ($report_query) r")" 35400:2400 'report retains accepted total and setup charge'
eq "$(q "set role service_role; select array_agg(distinct item->>'category' order by item->>'category') from ($report_query) r cross join lateral jsonb_array_elements(payload->'items') item")" '{Furniture,Inflatable}' 'category changes preserve accepted booking category'
upsell_query="select * from rental_performance_upsell_rows('$tenant','2034-01-06','2034-01-10')"
eq "$(q "set role service_role; select count(*) filter(where viewed)||':'||count(*) filter(where selected)||':'||count(distinct booking) filter(where completed)||':'||sum(revenue) from ($upsell_query) r")" 2:2:1:2000 'durable offers count once even when amendments replay'
eq "$(q "set role authenticated; set test.report_tenant='$report_other'; select count(*) from ($upsell_query) r")" 0 'other tenant gets no attributed offers'
echo 'Rental performance reporting PostgreSQL fixture passed.'
