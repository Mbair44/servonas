-- Replay the offer before its real expiry in this disposable transaction.
-- The production function retains its real clock and expiry.
begin;
do $fixture_clock$
declare original text; simulated text;
begin
 select pg_get_functiondef('public.is_christmas_rental_line(jsonb,uuid,uuid,text,text,date,date)'::regprocedure) into original;
 simulated:=replace(original,'now()',$clock$timestamptz '2026-12-21 12:00:00+00'$clock$);
 if simulated=original then raise exception 'Christmas clock fixture could not be applied'; end if;
 execute simulated;
end $fixture_clock$;
insert into inventory_items(id,business_id,name,category,daily_price_cents,stock_quantity) values
 ('72000000-0000-0000-0000-000000000002','cb25acc0-3623-4c06-9041-89a88f4ad6ed','White Castle','Inflatable',18500,1);
insert into rental_listing_inventory_requirements values
 ('72000000-0000-0000-0000-000000000002','72000000-0000-0000-0000-000000000002',1);
insert into rental_item_pricing_rules(business_id,rental_item_id,rule_type,start_date,end_date,fixed_price_cents) values
 ('cb25acc0-3623-4c06-9041-89a88f4ad6ed','72000000-0000-0000-0000-000000000002','specific_date','2026-12-23','2026-12-23',18500),
 ('cb25acc0-3623-4c06-9041-89a88f4ad6ed','72000000-0000-0000-0000-000000000002','specific_date','2026-12-25','2026-12-25',28000);

select * from create_public_booking_quantities_timed(
 '[{"inventoryItemId":"72000000-0000-0000-0000-000000000002","quantity":1,"rentalOffer":"christmas"}]',
 '2026-12-23','2026-12-26','Test','Christmas','fixed-christmas@example.test','5550100','09:00','17:00','Test address','Gilbert','85234',''
);
-- The allocator uses ON COMMIT DROP tables. Clear only its temporary
-- scratch tables before the second call in this test transaction.
drop table if exists pg_temp.requested_rental_items,pg_temp.requested_rental_resource_mappings,pg_temp.requested_inventory_resources;
do $$
begin
 if not exists (
  select 1 from booking_items bi join bookings b on b.id=bi.booking_id
  join booking_inventory_reservations r on r.booking_item_id=bi.id
  where bi.inventory_item_id='72000000-0000-0000-0000-000000000002'
   and bi.rental_days=4 and bi.unit_price_cents=18500 and b.subtotal_cents=18500
   and bi.date_pricing_snapshot->>'rentalDate'='2026-12-23'
   and bi.date_pricing_snapshot->>'christmasExtraDays'='0'
   and (r.rental_starts_at at time zone 'America/Phoenix')::date='2026-12-23'
   and (r.rental_ends_at at time zone 'America/Phoenix')::date='2026-12-26'
 ) then raise exception 'Fixed Christmas price or full inventory window failed'; end if;
 begin
  perform create_public_booking_quantities_timed(
   '[{"inventoryItemId":"72000000-0000-0000-0000-000000000002","quantity":1}]',
   '2026-12-25','2026-12-25','Test','Conflict','fixed-conflict@example.test','5550100','09:00','17:00','Test address','Gilbert','85234',''
  );
  raise exception 'Expected conflict during Christmas occupancy';
 exception when raise_exception then
  if sqlerrm not like '%already reserved%' then raise; end if;
 end;
end $$;

rollback;
