-- Disposable PostgreSQL behavior: canonical inventory locks and snapshots,
-- unpaid balance, replay, mode isolation, and absence of payment side effects.
\set ON_ERROR_STOP on
set request.jwt.claim.role='service_role';
create procedure ticket39_test_unpaid_booking() language plpgsql as $test$
declare
  v_first record;
  v_replay record;
  v_direct record;
  v_details jsonb := jsonb_build_object(
    'rentalDate','2027-01-22','schedule',jsonb_build_object('eventDate','2027-01-22','pickupDate','2027-01-22','eventStartTime','09:00','pickupTime','17:00'),
    'firstName','CI','lastName','Unpaid','email','ticket39-unpaid@example.test','phone','6025550197',
    'address','100 Test Way','city','Phoenix','zip','85001','subtotal',11400,'discount',0,'delivery',0,'tax',0,'deposit',4500,
    'quoteFingerprint',repeat('a',64),'taxSnapshot',jsonb_build_object('lines',jsonb_build_array()),
    'setupService',jsonb_build_object('selected',true,'feeCents',2400,'minimumChargeAdjustmentCents',0),
    'staffAddons',jsonb_build_array());
  v_items jsonb := '[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","quantity":4,"unitPriceCents":1500},{"inventoryItemId":"39e00000-0000-4000-8000-000000000002","quantity":24,"unitPriceCents":125}]'::jsonb;
  v_allocations jsonb := '[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","lineTotalCents":6000},{"inventoryItemId":"39e00000-0000-4000-8000-000000000002","lineTotalCents":3000}]'::jsonb;
  v_bundle jsonb := '{"id":"39f00000-0000-4000-8000-000000000001","name":"Seating for 24","weekdayPriceCents":9000,"weekendPriceCents":9000}'::jsonb;
  v_selection jsonb := '{"source":"ci_unpaid","items":[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","quantity":4},{"inventoryItemId":"39e00000-0000-4000-8000-000000000002","quantity":24}]}'::jsonb;
begin
  if has_function_privilege('anon','public.create_assisted_unpaid_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,text,jsonb)','EXECUTE')
     or has_function_privilege('authenticated','public.create_assisted_unpaid_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,text,jsonb)','EXECUTE') then
    raise exception 'unpaid booking RPC exposed to an untrusted role';
  end if;
  select * into v_first from public.create_assisted_unpaid_booking_v1(
    '39a00000-0000-4000-8000-000000000001','39000000-0000-4000-8000-000000000020',v_items,v_details,
    '39f00000-0000-4000-8000-000000000001',v_allocations,v_bundle,v_selection,9000,'create_only',null);
  if v_first.booking_id is null then raise exception 'create-only RPC returned no booking'; end if;
  commit; -- allocator temp state belongs to this simulated request.
  select * into v_replay from public.create_assisted_unpaid_booking_v1(
    '39a00000-0000-4000-8000-000000000001','39000000-0000-4000-8000-000000000020',v_items,v_details,
    '39f00000-0000-4000-8000-000000000001',v_allocations,v_bundle,v_selection,9000,'create_only',null);
  if v_replay.booking_id is distinct from v_first.booking_id then raise exception 'replay duplicated booking'; end if;
  if not exists(select 1 from public.bookings b where b.id=v_first.booking_id and b.business_id='39a00000-0000-4000-8000-000000000001'
    and b.total_cents=11400 and b.deposit_cents=4500 and b.balance_due_cents=11400 and coalesce(b.amount_paid_cents,0)=0
    and b.payment_request_expires_at is null and b.payment_request_never_expires
    and b.final_payment_authorized_at is null and b.balance_charge_scheduled_for is null
    and b.stripe_checkout_session_id is null and b.assisted_pricing_snapshot->>'creationMode'='create_only'
    and b.assisted_pricing_snapshot->'setupService'->>'feeCents'='2400') then
    raise exception 'unpaid booking financial state or setup snapshot is incorrect';
  end if;
  if (select count(*) from public.bookings where assisted_request_key='39000000-0000-4000-8000-000000000020')<>1
    or (select count(*) from public.booking_inventory_reservations where booking_id=v_first.booking_id)<>2
    or exists(select 1 from public.payments where booking_id=v_first.booking_id) then
    raise exception 'create-only booking duplicated reservation or created payment';
  end if;
  commit;
  begin
    perform * from public.create_assisted_unpaid_booking_v1(
      '39a00000-0000-4000-8000-000000000001','39000000-0000-4000-8000-000000000020',v_items,v_details,
      '39f00000-0000-4000-8000-000000000001',v_allocations,v_bundle,v_selection,9000,'payment_link',null);
    raise exception 'payment mode switch reused an unpaid request key';
  exception when unique_violation then null; end;
  commit;
  select * into v_direct from public.create_assisted_unpaid_booking_v1(
    '39a00000-0000-4000-8000-000000000001','39000000-0000-4000-8000-000000000021',
    '[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","quantity":1,"unitPriceCents":1500}]'::jsonb,
    jsonb_build_object('rentalDate','2027-01-23','firstName','CI','lastName','Direct','email','ticket39-direct@example.test','phone','6025550196',
      'address','100 Test Way','city','Phoenix','zip','85001','subtotal',1500,'discount',0,'delivery',0,'tax',0,'deposit',750,
      'quoteFingerprint',repeat('b',64),'taxSnapshot',jsonb_build_object('lines',jsonb_build_array(
        jsonb_build_object('id','39e00000-0000-4000-8000-000000000001','amountCents',1500,'discountCents',0,'taxCents',0))),
      'staffAddons',jsonb_build_array()),
    null,null,null,null,null,'create_only',null);
  if v_direct.booking_id is null or not exists(select 1 from public.bookings b where b.id=v_direct.booking_id
    and b.total_cents=1500 and b.deposit_cents=750 and b.balance_due_cents=1500
    and coalesce(b.amount_paid_cents,0)=0 and b.assisted_pricing_snapshot->>'creationMode'='create_only') then
    raise exception 'direct create-only booking did not preserve the unpaid financial state';
  end if;
end $test$;
set role service_role;
call ticket39_test_unpaid_booking();
reset role;
drop procedure ticket39_test_unpaid_booking();
