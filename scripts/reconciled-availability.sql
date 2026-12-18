\set ON_ERROR_STOP on
-- Disposable CI only. Roll back all fixture records.
begin;
do $$ begin
 if current_database()<>'postgres' or current_user<>'postgres'
    then
  raise exception 'Disposable loopback PostgreSQL required';
 end if;
 if has_function_privilege('anon','public.public_rental_availability_windows(uuid,uuid[],timestamptz,timestamptz)','execute')
 or has_function_privilege('authenticated','public.public_rental_availability_windows(uuid,uuid[],timestamptz,timestamptz)','execute')
 or not has_function_privilege('service_role','public.public_rental_availability_windows(uuid,uuid[],timestamptz,timestamptz)','execute') then
  raise exception 'Availability RPC privileges incorrect';
 end if;
end $$;
select id as business from public.businesses where slug='secure-test-one' \gset
select set_config('reconciled.business', :'business', true);
insert into public.inventory_items(id,business_id,name,daily_price_cents,quantity_available,stock_quantity,active)
values ('c1800000-0000-4000-8000-000000000001',:'business','Availability fixture',100,2,2,true);
insert into public.bookings(id,business_id,status,rental_date,first_name,last_name,email,phone,address,city,zip_code,event_start_time,event_end_time,rental_starts_at,rental_ends_at)
values ('c1800000-0000-4000-8000-000000000002',:'business','pending_payment','2099-12-30','Test','Fixture','fixture@example.test','5550123456','Test Way','Mesa','85201','08:00','12:00','2099-12-30 08:00+00','2099-12-30 12:00+00');
insert into public.booking_items(id,booking_id,inventory_item_id,rental_date,quantity,unit_price_cents,status,item_name_snapshot)
values ('c1800000-0000-4000-8000-000000000003','c1800000-0000-4000-8000-000000000002','c1800000-0000-4000-8000-000000000001','2099-12-30',1,100,'confirmed','Availability fixture');
insert into public.booking_inventory_reservations(business_id,booking_id,booking_item_id,listing_inventory_item_id,resource_inventory_item_id,quantity,revenue_allocation_weight,rental_starts_at,rental_ends_at)
values (:'business','c1800000-0000-4000-8000-000000000002','c1800000-0000-4000-8000-000000000003','c1800000-0000-4000-8000-000000000001','c1800000-0000-4000-8000-000000000001',1,100,'2099-12-30 08:00+00','2099-12-30 12:00+00');
do $$
declare b uuid:=current_setting('reconciled.business')::uuid;
 r uuid:='c1800000-0000-4000-8000-000000000001';
begin
 if (select count(*) from public.public_rental_availability_windows(b,array[r],'2099-12-30 09:00+00','2099-12-30 10:00+00'))<>1 then raise exception 'Scheduled reservation missing'; end if;
 if exists(select 1 from public.public_rental_availability_windows(b,array[r],'2099-12-31 08:00+00','2099-12-31 12:00+00')) then raise exception 'Unheld reservation extended'; end if;
 if exists(select 1 from public.public_rental_availability_windows('00000000-0000-4000-8000-000000000000',array[r],'2099-12-30 09:00+00','2099-12-30 10:00+00')) then raise exception 'Cross-tenant reservation exposed'; end if;
end $$;
insert into public.rental_return_holds(business_id,booking_id) values (:'business','c1800000-0000-4000-8000-000000000002');
do $$
declare b uuid:=current_setting('reconciled.business')::uuid;
 r uuid:='c1800000-0000-4000-8000-000000000001';
begin
 if not exists(select 1 from public.public_rental_availability_windows(b,array[r],'2099-12-31 08:00+00','2099-12-31 12:00+00') where rental_ends_at='2099-12-31 12:00+00') then raise exception 'Explicit custody hold not extended'; end if;
 begin
  perform public.assert_rental_resource_available_except(b,r,2,'2099-12-31 08:00+00','2099-12-31 12:00+00',0,null);
  raise exception 'Held stock was released';
 exception when raise_exception then
  if sqlerrm<>'Resource is already reserved for this rental period.' then raise; end if;
 end;
end $$;
delete from public.rental_return_holds where booking_id='c1800000-0000-4000-8000-000000000002';
do $$
declare b uuid:=current_setting('reconciled.business')::uuid;
 r uuid:='c1800000-0000-4000-8000-000000000001';
begin
 if exists(select 1 from public.public_rental_availability_windows(b,array[r],'2099-12-31 08:00+00','2099-12-31 12:00+00')) then raise exception 'Removed hold still active'; end if;
 perform public.assert_rental_resource_available_except(b,r,2,'2099-12-31 08:00+00','2099-12-31 12:00+00',0,null);
end $$;
rollback;
\echo 'PASS: availability ACL, tenant scope, scheduled windows, custody hold and release'
