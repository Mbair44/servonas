alter table public.inventory_items add column if not exists category text;
insert into businesses values ('cb25acc0-3623-4c06-9041-89a88f4ad6ed');
insert into booking_settings(business_id) values ('cb25acc0-3623-4c06-9041-89a88f4ad6ed');
insert into inventory_items(id,business_id,name,daily_price_cents,stock_quantity) values
 ('72000000-0000-0000-0000-000000000001','cb25acc0-3623-4c06-9041-89a88f4ad6ed','Christmas bounce',11000,2);
insert into rental_listing_inventory_requirements values
 ('72000000-0000-0000-0000-000000000001','72000000-0000-0000-0000-000000000001',1);
insert into rental_item_pricing_rules(business_id,rental_item_id,rule_type,start_date,end_date,fixed_price_cents) values
 ('cb25acc0-3623-4c06-9041-89a88f4ad6ed','72000000-0000-0000-0000-000000000001','specific_date','2026-12-25','2026-12-25',28000);

select * from create_public_booking_quantities_timed(
 '[{"inventoryItemId":"72000000-0000-0000-0000-000000000001","quantity":2,"rentalOffer":"christmas"}]',
 '2026-12-22','2026-12-27','Test','Christmas','christmas@example.test','5550100','09:00','17:00','Test address','Mesa','85201',''
);
do $$
begin
 if not exists (
  select 1 from booking_items bi join bookings b on b.id=bi.booking_id
  join booking_inventory_reservations r on r.booking_item_id=bi.id
  where bi.inventory_item_id='72000000-0000-0000-0000-000000000001'
   and bi.rental_days=6 and bi.quantity=2 and bi.unit_price_cents=70000
   and b.subtotal_cents=140000 and bi.date_pricing_snapshot->>'rentalDate'='2026-12-25'
   and bi.date_pricing_snapshot->>'christmasExtraDays'='2'
   and (r.rental_starts_at at time zone 'America/Phoenix')::date='2026-12-22'
   and (r.rental_ends_at at time zone 'America/Phoenix')::date='2026-12-27'
 ) then raise exception 'Christmas price, quantity, snapshot or full reservation window failed'; end if;
 begin
  perform create_public_booking_quantities_timed(
   '[{"inventoryItemId":"72000000-0000-0000-0000-000000000001","quantity":1}]',
   '2026-12-27','2026-12-27','Test','Conflict','conflict@example.test','5550100','09:00','17:00','Test address','Mesa','85201',''
  );
  raise exception 'Expected a conflict on the extra pickup day';
 exception when raise_exception then
  if sqlerrm not like '%already reserved%' then raise; end if;
 end;
end $$;
