-- Disposable migrated PostgreSQL/Supabase database only. Never run in production.
-- psql -X -v ON_ERROR_STOP=1 -f scripts/jira144_153_generator_behavioral.sql
\set ON_ERROR_STOP on
begin;
\ir jira144_153_generator_seed.sql
create temporary table validation_results(name text primary key);

insert into public.inventory_items(id,business_id,name,daily_price_cents,quantity_available,stock_quantity,active)
values ('14400000-0000-0000-0000-000000000061','12600000-0000-0000-0000-000000000001','Disposable generator',10000,1,1,true),
 ('14400000-0000-0000-0000-000000000062','12600000-0000-0000-0000-000000000002','Other tenant generator',10000,1,1,true);
insert into public.job_addon_catalog(id,business_id,name,default_unit_price_cents,is_power_generator)
values ('14400000-0000-0000-0000-000000000031','12600000-0000-0000-0000-000000000001','Disposable generator add-on',5000,true),
 ('14400000-0000-0000-0000-000000000032','12600000-0000-0000-0000-000000000002','Other generator add-on',5000,true);
insert into public.rental_generator_profiles(business_id,catalog_id,inventory_item_id)
values ('12600000-0000-0000-0000-000000000001','14400000-0000-0000-0000-000000000031','14400000-0000-0000-0000-000000000061'),
 ('12600000-0000-0000-0000-000000000002','14400000-0000-0000-0000-000000000032','14400000-0000-0000-0000-000000000062');
-- Clone the disposable booking, without its job or financial commitments.
insert into public.bookings(id,business_id,customer_id,status,rental_date,first_name,last_name,email,phone,
 address,city,zip_code,event_start_time,event_end_time,agreement_accepted_at,rental_starts_at,rental_ends_at,
 delivery_address,delivery_city,delivery_state,delivery_zip,subtotal_cents,tax_cents,total_cents,amount_paid_cents,balance_due_cents)
select v.id,b.business_id,b.customer_id,'confirmed',b.rental_date,b.first_name,b.last_name,b.email,b.phone,
 b.address,b.city,b.zip_code,b.event_start_time,b.event_end_time,b.agreement_accepted_at,v.start_at,v.end_at,
 b.delivery_address,b.delivery_city,b.delivery_state,b.delivery_zip,5000,0,5000,0,5000
from public.bookings b cross join (values
 ('14400000-0000-0000-0000-000000000071'::uuid,'2099-12-30 08:00+00'::timestamptz,'2099-12-30 12:00+00'::timestamptz),
 ('14400000-0000-0000-0000-000000000072'::uuid,'2100-01-02 08:00+00'::timestamptz,'2100-01-03 12:00+00'::timestamptz)
) v(id,start_at,end_at) where b.id='12600000-0000-0000-0000-000000000071';

-- Standalone reservation blocks both origins through the shared allocator check.
select public.assert_rental_resource_available('12600000-0000-0000-0000-000000000001',
 '14400000-0000-0000-0000-000000000061',1,'2099-12-30 08:00+00','2099-12-30 12:00+00',60);
insert into public.booking_items(id,booking_id,inventory_item_id,rental_date,quantity,unit_price_cents,status,item_name_snapshot)
values ('14400000-0000-0000-0000-000000000081','14400000-0000-0000-0000-000000000071',
 '14400000-0000-0000-0000-000000000061','2099-12-30',1,10000,'confirmed','Disposable generator');
insert into public.booking_inventory_reservations(business_id,booking_id,booking_item_id,listing_inventory_item_id,
 resource_inventory_item_id,quantity,revenue_allocation_weight,rental_starts_at,rental_ends_at)
values ('12600000-0000-0000-0000-000000000001','14400000-0000-0000-0000-000000000071',
 '14400000-0000-0000-0000-000000000081','14400000-0000-0000-0000-000000000061',
 '14400000-0000-0000-0000-000000000061',1,1,'2099-12-30 08:00+00','2099-12-30 12:00+00');
do $$
declare origin_name text;
begin
 foreach origin_name in array array['admin','customer_checkout'] loop
  begin
   insert into public.job_addons(business_id,booking_id,catalog_id,origin,name_snapshot,quantity,
    unit_price_cents,subtotal_cents,tax_cents,total_cents)
   values ('12600000-0000-0000-0000-000000000001','14400000-0000-0000-0000-000000000071',
    '14400000-0000-0000-0000-000000000031',origin_name,'Generator',1,5000,5000,0,5000);
   raise exception 'Expected overlapping % add-on to fail',origin_name using errcode='P0004';
  exception when raise_exception then
   if sqlerrm not like '%already reserved%' then raise; end if;
  end;
 end loop;
 insert into validation_results values('standalone_blocks_admin'),('standalone_blocks_customer');
end $$;
insert into public.job_addons(id,business_id,booking_id,catalog_id,origin,name_snapshot,quantity,
 unit_price_cents,subtotal_cents,tax_cents,total_cents)
values ('14400000-0000-0000-0000-000000000091','12600000-0000-0000-0000-000000000001',
 '14400000-0000-0000-0000-000000000072','14400000-0000-0000-0000-000000000031','admin','Generator',1,5000,5000,0,5000);
do $$
begin
 if not exists(select 1 from public.booking_inventory_reservations where job_addon_id='14400000-0000-0000-0000-000000000091'
  and resource_inventory_item_id='14400000-0000-0000-0000-000000000061') then raise exception 'Admin resource mismatch'; end if;
 insert into validation_results values('admin_resource');
 begin
  perform public.assert_rental_resource_available('12600000-0000-0000-0000-000000000001',
   '14400000-0000-0000-0000-000000000061',1,'2100-01-02 09:00+00','2100-01-02 10:00+00',60);
  raise exception 'Expected admin add-on to block standalone' using errcode='P0004';
 exception when raise_exception then if sqlerrm not like '%already reserved%' then raise; end if; end;
 insert into validation_results values('admin_blocks_standalone');
 perform public.assert_rental_resource_available('12600000-0000-0000-0000-000000000002',
  '14400000-0000-0000-0000-000000000062',1,'2100-01-02 09:00+00','2100-01-02 10:00+00',60);
 insert into validation_results values('other_tenant_available');
 if public.reconcile_generator_inventory()<>0 then raise exception 'Reconciliation must be idempotent'; end if;
 insert into validation_results values('already_reconciled');
end $$;
-- Accepted reschedule moves the add-on reservation.
do $$ begin
 begin
  update public.bookings set rental_starts_at='2099-12-30 08:00+00',rental_ends_at='2099-12-30 12:00+00'
   where id='14400000-0000-0000-0000-000000000072';
  raise exception 'Conflicting reschedule should fail' using errcode='P0004';
 exception when raise_exception then if sqlerrm not like '%already reserved%' then raise; end if; end;
 if not exists(select 1 from public.bookings b join public.booking_inventory_reservations r on r.booking_id=b.id
  where b.id='14400000-0000-0000-0000-000000000072' and r.job_addon_id='14400000-0000-0000-0000-000000000091'
   and b.rental_starts_at='2100-01-02 08:00+00' and r.rental_starts_at=b.rental_starts_at)
 then raise exception 'Failed reschedule changed the booking or reservation'; end if;
 insert into validation_results values('reschedule_conflict_atomicity');
end $$;
update public.bookings set rental_starts_at='2100-01-05 08:00+00',rental_ends_at='2100-01-06 12:00+00'
 where id='14400000-0000-0000-0000-000000000072';
do $$
begin
 if not exists(select 1 from public.booking_inventory_reservations where job_addon_id='14400000-0000-0000-0000-000000000091'
  and rental_starts_at='2100-01-05 08:00+00' and rental_ends_at='2100-01-06 12:00+00')
 then raise exception 'Reservation did not move'; end if;
 perform public.assert_rental_resource_available('12600000-0000-0000-0000-000000000001',
  '14400000-0000-0000-0000-000000000061',1,'2100-01-02 08:00+00','2100-01-03 12:00+00',60);
 insert into validation_results values('reschedule_and_nonoverlap');
end $$;
update public.bookings set status='cancelled' where id='14400000-0000-0000-0000-000000000072';
do $$ begin
 if exists(select 1 from public.booking_inventory_reservations where job_addon_id='14400000-0000-0000-0000-000000000091')
 then raise exception 'Cancellation did not release generator'; end if;
 insert into validation_results values('cancellation');
end $$;
update public.bookings set status='confirmed' where id='14400000-0000-0000-0000-000000000072';
delete from public.job_addons where id='14400000-0000-0000-0000-000000000091';
do $$ begin
 if exists(select 1 from public.booking_inventory_reservations where job_addon_id='14400000-0000-0000-0000-000000000091')
 then raise exception 'Removal did not release generator'; end if;
 insert into validation_results values('removal');
end $$;
-- Customer add-ons consume the same resource; quantity changes cannot overbook.
insert into public.job_addons(id,business_id,booking_id,catalog_id,origin,name_snapshot,quantity,
 unit_price_cents,subtotal_cents,tax_cents,total_cents)
values ('14400000-0000-0000-0000-000000000092','12600000-0000-0000-0000-000000000001',
 '14400000-0000-0000-0000-000000000072','14400000-0000-0000-0000-000000000031','customer_checkout','Generator',1,5000,5000,0,5000);
do $$
begin
 if not exists(select 1 from public.booking_inventory_reservations where job_addon_id='14400000-0000-0000-0000-000000000092'
  and resource_inventory_item_id='14400000-0000-0000-0000-000000000061') then raise exception 'Customer resource mismatch'; end if;
 insert into validation_results values('customer_resource');
 begin
  perform public.assert_rental_resource_available('12600000-0000-0000-0000-000000000001',
   '14400000-0000-0000-0000-000000000061',1,'2100-01-05 09:00+00','2100-01-05 10:00+00',60);
  raise exception 'Customer add-on should block standalone' using errcode='P0004';
 exception when raise_exception then if sqlerrm not like '%already reserved%' then raise; end if; end;
 insert into validation_results values('customer_blocks_standalone');
 begin
  update public.job_addons set quantity=2 where id='14400000-0000-0000-0000-000000000092';
  raise exception 'Quantity should exceed stock' using errcode='P0004';
 exception when raise_exception then if sqlerrm not like '%already reserved%' then raise; end if; end;
 insert into validation_results values('quantity_overstock');
 if not exists(select 1 from public.bookings where id='14400000-0000-0000-0000-000000000072'
  and total_cents=5000 and tax_cents=0) then raise exception 'Reservation changed financial totals'; end if;
 insert into validation_results values('financial_totals');
end $$;
update public.inventory_items set stock_quantity=2 where id='14400000-0000-0000-0000-000000000061';
update public.job_addons set quantity=2 where id='14400000-0000-0000-0000-000000000092';
do $$ begin
 if not exists(select 1 from public.booking_inventory_reservations where job_addon_id='14400000-0000-0000-0000-000000000092' and quantity=2)
 then raise exception 'Quantity increase did not update ledger'; end if;
 insert into validation_results values('quantity_increase');
end $$;
update public.job_addons set quantity=1 where id='14400000-0000-0000-0000-000000000092';
do $$ begin
 if not exists(select 1 from public.booking_inventory_reservations where job_addon_id='14400000-0000-0000-0000-000000000092' and quantity=1)
 then raise exception 'Quantity decrease did not update ledger'; end if;
 insert into validation_results values('quantity_decrease');
end $$;
update public.bookings set status='expired' where id='14400000-0000-0000-0000-000000000072';
do $$ begin
 if exists(select 1 from public.booking_inventory_reservations where job_addon_id='14400000-0000-0000-0000-000000000092')
 then raise exception 'Expiration did not release generator'; end if;
 perform public.assert_rental_resource_available('12600000-0000-0000-0000-000000000001',
  '14400000-0000-0000-0000-000000000061',1,'2100-01-05 09:00+00','2100-01-05 10:00+00',60);
 insert into validation_results values('expiration');
end $$;
select count(*) as passed_cases,array_agg(name order by name) as cases from validation_results;
rollback;
