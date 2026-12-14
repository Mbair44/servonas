-- Executes the two additive Jira #39 RPCs against the disposable Supabase DB.
-- The caller must run as postgres; these tests use the service_role JWT claim.
\set ON_ERROR_STOP on

insert into auth.users(id) values ('39000000-0000-4000-8000-000000000099') on conflict(id) do nothing;
insert into public.job_addon_catalog(id,business_id,name,description,default_unit_price_cents,is_taxable,visibility,is_active,customer_visible)
values ('39000000-0000-4000-8000-000000000098','39a00000-0000-4000-8000-000000000001','CI setup accessory','Disposable RPC fixture',500,true,'admin_only',true,false)
on conflict(id) do update set default_unit_price_cents=excluded.default_unit_price_cents,is_active=true;

set request.jwt.claim.role='service_role';
create procedure ticket39_test_assisted_booking() language plpgsql as $test$
declare
  b record; replay record; booking_count integer; reservation_count integer; selection_count integer; allocation_count integer;
  addon_id uuid:='39000000-0000-4000-8000-000000000098';
  request_id uuid:='39000000-0000-4000-8000-000000000001';
  details jsonb:=jsonb_build_object(
    'rentalDate','2027-01-10','schedule',jsonb_build_object('eventDate','2027-01-10','pickupDate','2027-01-10','eventStartTime','09:00','pickupTime','17:00'),
    'firstName','CI','lastName','Assisted','email','ticket39-assisted@example.test','phone','6025550199',
    'address','100 Test Way','city','Phoenix','zip','85001','subtotal',11900,'discount',500,'delivery',1000,'tax',1000,
    'deposit',6700,'taxSnapshot',jsonb_build_object('lines',jsonb_build_array(jsonb_build_object('id','addon:39000000-0000-4000-8000-000000000098','taxCents',100))),
    'setupService',jsonb_build_object('selected',true,'feeCents',2400,'minimumChargeAdjustmentCents',0,'selectedProducts',jsonb_build_array(jsonb_build_object('inventoryItemId','39e00000-0000-4000-8000-000000000001','quantity',4,'unitRateCents',300),jsonb_build_object('inventoryItemId','39e00000-0000-4000-8000-000000000002','quantity',24,'unitRateCents',50))),
    'staffAddons',jsonb_build_array(jsonb_build_object('catalogId',addon_id,'quantity',1))
  );
  items jsonb:='[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","quantity":4,"unitPriceCents":1500},{"inventoryItemId":"39e00000-0000-4000-8000-000000000002","quantity":24,"unitPriceCents":125}]'::jsonb;
  allocations jsonb:='[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","lineTotalCents":6000},{"inventoryItemId":"39e00000-0000-4000-8000-000000000002","lineTotalCents":3000}]'::jsonb;
  bundle_snapshot jsonb:='{"id":"39f00000-0000-4000-8000-000000000001","name":"Seating for 24","weekdayPriceCents":9000,"weekendPriceCents":9000}'::jsonb;
  selection_snapshot jsonb:='{"source":"ci_behavioral","items":[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","quantity":4},{"inventoryItemId":"39e00000-0000-4000-8000-000000000002","quantity":24}]}'::jsonb;
  bad_details jsonb;
  proposal record; proposal_replay record; acceptance record; acceptance_replay record; before_booking jsonb; before_primary_booking jsonb; after_booking jsonb; before_payments bigint; before_reservations bigint; before_primary_payments bigint; before_primary_reservations bigint; before_addons bigint; before_charge_lines bigint; primary_booking_id uuid; proposal_booking_id uuid;
  orig_setup jsonb; proposed_setup jsonb; orig_financial jsonb; proposed_financial jsonb; tax jsonb;
  current_revision text; amendment_before bigint; revision_before bigint; snapshot_before bigint; proposal_key text;
  invalid_request uuid:='39000000-0000-4000-8000-000000000004';
  expected_failure boolean; failure_message text;
begin
  if auth.role()<>'service_role' then raise exception 'test did not run with service_role claim'; end if;
  if has_function_privilege('authenticated','public.create_assisted_bundle_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,integer,integer,integer)','EXECUTE')
     or has_function_privilege('anon','public.create_assisted_bundle_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,integer,integer,integer)','EXECUTE') then raise exception 'assisted bundle RPC exposed to untrusted role'; end if;
  if has_function_privilege('authenticated','public.create_ticket39_setup_amendment_proposal(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text)','EXECUTE')
     or has_function_privilege('anon','public.create_ticket39_setup_amendment_proposal(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text)','EXECUTE') then raise exception 'setup proposal RPC exposed to untrusted role'; end if;

  select * into b from public.create_assisted_bundle_booking_v1(
    '39a00000-0000-4000-8000-000000000001',request_id,items,details,'39f00000-0000-4000-8000-000000000001',allocations,bundle_snapshot,selection_snapshot,9000,0,0,9000
  );
  if b.booking_id is null then raise exception 'bundle RPC did not return booking'; end if;
  perform set_config('ticket39.primary_booking_id',b.booking_id::text,false);
  commit; -- ON COMMIT DROP clears allocator temp state between simulated requests.
  select * into replay from public.create_assisted_bundle_booking_v1(
    '39a00000-0000-4000-8000-000000000001',request_id,items,details,'39f00000-0000-4000-8000-000000000001',allocations,bundle_snapshot,selection_snapshot,9000,0,0,9000
  );
  if replay.booking_id<>b.booking_id then raise exception 'identical request replay returned a different booking'; end if;
  commit;
  select count(*) into booking_count from public.bookings where business_id='39a00000-0000-4000-8000-000000000001' and assisted_request_key=request_id;
  select count(*) into reservation_count from public.booking_inventory_reservations where booking_id=b.booking_id;
  select count(*) into selection_count from public.booking_bundle_selections as selection where selection.booking_id=b.booking_id and selection.bundle_snapshot->>'name'='Seating for 24';
  select count(*) into allocation_count from public.booking_bundle_item_allocations where booking_id=b.booking_id;
  if booking_count<>1 or reservation_count<>2 or selection_count<>1 or allocation_count<>2 then raise exception 'bundle booking did not persist exactly one booking, two resource reservations, one package snapshot, and two allocations'; end if;
  if (select sum(allocated_rental_revenue_cents) from public.booking_bundle_item_allocations where booking_id=b.booking_id)<>9000 then raise exception 'package allocation does not reconcile to the package amount'; end if;
  if not exists(select 1 from public.bookings where id=b.booking_id and subtotal_cents=11900 and discount_cents=500 and delivery_fee_cents=1000 and tax_cents=1000 and total_cents=13400 and deposit_cents=6700 and balance_due_cents=6700 and assisted_pricing_snapshot->>'source'='staff_assisted_package' and assisted_pricing_snapshot->>'requestHash' is not null and assisted_pricing_snapshot->'setupService'->>'feeCents'='2400' and jsonb_array_length(assisted_pricing_snapshot->'staffAddons')=1 and stripe_checkout_session_id is null) then raise exception 'assisted financial/setup/add-on snapshot or authoritative totals are incorrect'; end if;
  if not exists(select 1 from public.job_addons where booking_id=b.booking_id and catalog_id=addon_id and subtotal_cents=500 and tax_cents=100 and total_cents=600)
     or not exists(select 1 from public.booking_charge_lines where booking_id=b.booking_id and job_addon_id in(select id from public.job_addons where booking_id=b.booking_id and catalog_id=addon_id) and total_cents=600) then raise exception 'setup add-on database persistence failed'; end if;
  if exists(select 1 from public.payments where booking_id=b.booking_id) then raise exception 'database booking RPC initialized or inserted a payment'; end if;

  begin
    perform * from public.create_assisted_bundle_booking_v1(
      '39a00000-0000-4000-8000-000000000001',request_id,items,details||jsonb_build_object('subtotal',11901),'39f00000-0000-4000-8000-000000000001',allocations,bundle_snapshot,selection_snapshot,9000,0,0,9000
    );
    raise exception 'conflicting request-key payload was accepted';
  exception when unique_violation then null; end;
  commit;

  begin
    perform * from public.create_assisted_bundle_booking_v1(
      '39b00000-0000-4000-8000-000000000002','39000000-0000-4000-8000-000000000002',items,details,'39f00000-0000-4000-8000-000000000001',allocations,bundle_snapshot,selection_snapshot,9000,0,0,9000
    );
    raise exception 'cross-tenant bundle was accepted';
  exception when sqlstate '22023' then null; end;
  commit;

  select count(*) into before_reservations from public.booking_inventory_reservations;
  select count(*) into before_addons from public.job_addons;
  select count(*) into before_charge_lines from public.booking_charge_lines;
  bad_details:=details||jsonb_build_object('staffAddons',jsonb_build_array(jsonb_build_object('catalogId','39d00000-0000-4000-8000-000000000099','quantity',1)));
  expected_failure:=false;
  begin
    perform * from public.create_assisted_bundle_booking_v1(
      '39a00000-0000-4000-8000-000000000001',invalid_request,items,bad_details,'39f00000-0000-4000-8000-000000000001',allocations,bundle_snapshot,selection_snapshot,9000,0,0,9000
    );
  exception when others then
    get stacked diagnostics failure_message=message_text;
    if failure_message<>'One or more selected add-ons are unavailable.' then raise; end if;
    expected_failure:=true;
  end;
  if not expected_failure then raise exception 'invalid downstream add-on persistence unexpectedly succeeded'; end if;
  commit;
  if exists(select 1 from public.bookings where assisted_request_key=invalid_request)
     or exists(select 1 from public.booking_inventory_reservations r join public.bookings x on x.id=r.booking_id where x.assisted_request_key=invalid_request)
     or exists(select 1 from public.booking_bundle_selections s join public.bookings x on x.id=s.booking_id where x.assisted_request_key=invalid_request)
     or (select count(*) from public.booking_inventory_reservations)<>before_reservations
     or (select count(*) from public.job_addons)<>before_addons
     or (select count(*) from public.booking_charge_lines)<>before_charge_lines then raise exception 'failed bundle request left an orphan booking, reservation, package snapshot, add-on, charge line, or financial record'; end if;
end $test$;
set role service_role;
call ticket39_test_assisted_booking();
reset role;
drop procedure ticket39_test_assisted_booking();

-- The proposal test is a separate procedure call/transaction, matching another production request.
create procedure ticket39_test_setup_proposals() language plpgsql as $proposal_test$
declare
  b record; replay record; booking_count integer; reservation_count integer; selection_count integer; allocation_count integer;
  addon_id uuid:='39000000-0000-4000-8000-000000000098';
  request_id uuid:='39000000-0000-4000-8000-000000000001';
  details jsonb;
  items jsonb:='[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","quantity":4,"unitPriceCents":1500},{"inventoryItemId":"39e00000-0000-4000-8000-000000000002","quantity":24,"unitPriceCents":125}]'::jsonb;
  allocations jsonb:='[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","lineTotalCents":6000},{"inventoryItemId":"39e00000-0000-4000-8000-000000000002","lineTotalCents":3000}]'::jsonb;
  bundle_snapshot jsonb:='{"id":"39f00000-0000-4000-8000-000000000001","name":"Seating for 24","weekdayPriceCents":9000,"weekendPriceCents":9000}'::jsonb;
  selection_snapshot jsonb:='{"source":"ci_behavioral","items":[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","quantity":4},{"inventoryItemId":"39e00000-0000-4000-8000-000000000002","quantity":24}]}'::jsonb;
  proposal record; proposal_replay record; acceptance record; acceptance_replay record; before_booking jsonb; before_primary_booking jsonb; after_booking jsonb; before_payments bigint; before_reservations bigint; before_primary_payments bigint; before_primary_reservations bigint; before_addons bigint; before_charge_lines bigint; primary_booking_id uuid; proposal_booking_id uuid;
  orig_setup jsonb; proposed_setup jsonb; orig_financial jsonb; proposed_financial jsonb; tax jsonb;
  current_revision text; amendment_before bigint; revision_before bigint; snapshot_before bigint; proposal_key text;
  invalid_request uuid:='39000000-0000-4000-8000-000000000004';
  expected_failure boolean; failure_message text;
begin
  if auth.role()<>'service_role' then raise exception 'proposal test did not run with service_role claim'; end if;
  if auth.uid() is distinct from '39000000-0000-4000-8000-000000000099'::uuid then raise exception 'proposal test did not run with seeded staff actor'; end if;
  primary_booking_id:=current_setting('ticket39.primary_booking_id')::uuid;
  -- A second booking without setup evidence is the base for a setup-addition proposal.
  details:=jsonb_build_object('rentalDate','2027-01-11','schedule',jsonb_build_object('eventDate','2027-01-11','pickupDate','2027-01-11','eventStartTime','09:00','pickupTime','17:00'),'firstName','CI','lastName','Proposal','email','ticket39-proposal@example.test','phone','6025550198','address','101 Test Way','city','Phoenix','zip','85001','subtotal',9000,'discount',0,'delivery',0,'tax',0,'deposit',4500,'taxSnapshot',jsonb_build_object('lines',jsonb_build_array()),'setupService',jsonb_build_object('selected',false,'feeCents',0,'selectedProducts',jsonb_build_array()),'staffAddons',jsonb_build_array());
  select * into b from public.create_assisted_bundle_booking_v1('39a00000-0000-4000-8000-000000000001','39000000-0000-4000-8000-000000000003',items,details,'39f00000-0000-4000-8000-000000000001',allocations,bundle_snapshot,selection_snapshot,9000,0,0,9000);
  proposal_booking_id:=b.booking_id;
  commit; -- End the allocator request before any later request in this session.
  select updated_at::text into current_revision from public.bookings where id=proposal_booking_id;
  select to_jsonb(x) into before_booking from public.bookings x where x.id=proposal_booking_id;
  select count(*) into before_payments from public.payments where booking_id=proposal_booking_id;
  select count(*) into before_reservations from public.booking_inventory_reservations where booking_id=proposal_booking_id;
  select to_jsonb(x) into before_primary_booking from public.bookings x where x.id=primary_booking_id;
  select count(*) into before_primary_payments from public.payments where booking_id=primary_booking_id;
  select count(*) into before_primary_reservations from public.booking_inventory_reservations where booking_id=primary_booking_id;
  orig_setup:='{"selected":false,"feeCents":0,"selectedProducts":[]}'::jsonb;
  orig_financial:=jsonb_build_object('subtotal_cents',9000,'discount_cents',0,'delivery_fee_cents',0,'tax_cents',0,'total_cents',9000,'deposit_cents',4500,'amount_paid_cents',0,'balance_due_cents',4500,'setup_principal_cents',0,'minimum_adjustment_cents',0);
  proposed_setup:='{"selected":true,"feeCents":1500,"minimumChargeAdjustmentCents":300,"selectedProducts":[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","quantity":4,"unitRateCents":300}]}'::jsonb;
  proposed_financial:='{"subtotal_cents":10500,"discount_cents":0,"delivery_fee_cents":0,"tax_cents":0,"total_cents":10500,"deposit_cents":4500,"balance_due_cents":6000,"setup_principal_cents":1500,"minimum_adjustment_cents":300,"additional_amount_due_cents":1500,"collected_overpayment_cents":0,"refund_cents":0}'::jsonb;
  tax:='{"lines":[],"calculationMethod":"manual"}'::jsonb;
  select * into proposal from public.create_ticket39_setup_amendment_proposal('39a00000-0000-4000-8000-000000000001',proposal_booking_id,'39000000-0000-4000-8000-000000000099','ticket39-setup-add-0001',current_revision,jsonb_build_object('kind','setup_change','selectedSetupProductIds',jsonb_build_array('39e00000-0000-4000-8000-000000000001')),orig_setup,proposed_setup,orig_financial,proposed_financial,tax,repeat('1',64));
  if not exists(select 1 from public.booking_amendments where id=proposal.amendment_id and amendment_type='setup_change' and requested_items='[]'::jsonb and status='proposal_only' and required_payment_cents=0)
     or not exists(select 1 from public.booking_amendment_revisions where id=proposal.revision_id and amendment_id=proposal.amendment_id and status='awaiting_acceptance')
     or not exists(select 1 from public.booking_amendment_financial_snapshots where revision_id=proposal.revision_id and original_financial_snapshot=orig_financial and proposed_setup_snapshot=proposed_setup and proposed_financial_snapshot=proposed_financial and financial_fingerprint=repeat('1',64)) then raise exception 'setup addition proposal lifecycle or immutable evidence missing'; end if;
  select * into acceptance from public.record_booking_amendment_acceptance_evidence('39a00000-0000-4000-8000-000000000001',proposal.amendment_id,proposal.revision_id,'staff_recorded',null,jsonb_build_object('totalCents',10500,'setupFeeCents',1500),null,'CI verified customer acceptance','{"channel":"ci"}'::jsonb);
  select * into acceptance_replay from public.record_booking_amendment_acceptance_evidence('39a00000-0000-4000-8000-000000000001',proposal.amendment_id,proposal.revision_id,'staff_recorded',null,jsonb_build_object('totalCents',10500,'setupFeeCents',1500),null,'CI verified customer acceptance','{"channel":"ci"}'::jsonb);
  if acceptance.id<>acceptance_replay.id or not exists(select 1 from public.booking_amendment_acceptances where id=acceptance.id and revision_id=proposal.revision_id)
     or not exists(select 1 from public.booking_amendment_revisions where id=proposal.revision_id and status='awaiting_acceptance')
     or not exists(select 1 from public.booking_amendments where id=proposal.amendment_id and status='proposal_only' and required_payment_cents=0) then raise exception 'proposal acceptance evidence/replay or non-committing lifecycle failed'; end if;
  select * into proposal_replay from public.create_ticket39_setup_amendment_proposal('39a00000-0000-4000-8000-000000000001',proposal_booking_id,'39000000-0000-4000-8000-000000000099','ticket39-setup-add-0001',current_revision,jsonb_build_object('kind','setup_change','selectedSetupProductIds',jsonb_build_array('39e00000-0000-4000-8000-000000000001')),orig_setup,proposed_setup,orig_financial,proposed_financial,tax,repeat('1',64));
  if proposal_replay.amendment_id<>proposal.amendment_id or proposal_replay.revision_id<>proposal.revision_id then raise exception 'setup proposal retry was not idempotent'; end if;

  -- Partial and full removal proposals carry explicit minimum-adjustment/refund eligibility evidence, without committing it.
  orig_setup:='{"selected":true,"feeCents":2400,"selectedProducts":[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","quantity":4,"unitRateCents":300},{"inventoryItemId":"39e00000-0000-4000-8000-000000000002","quantity":24,"unitRateCents":50}]}'::jsonb;
  orig_financial:=jsonb_build_object('subtotal_cents',11900,'discount_cents',500,'delivery_fee_cents',1000,'tax_cents',1000,'total_cents',13400,'deposit_cents',6700,'amount_paid_cents',0,'balance_due_cents',6700,'setup_principal_cents',2400,'minimum_adjustment_cents',0);
  proposed_setup:='{"selected":true,"feeCents":1500,"minimumChargeAdjustmentCents":300,"selectedProducts":[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","quantity":4,"unitRateCents":300}]}'::jsonb;
  proposed_financial:='{"subtotal_cents":11000,"discount_cents":500,"delivery_fee_cents":1000,"tax_cents":924,"total_cents":12424,"deposit_cents":6700,"balance_due_cents":5724,"setup_principal_cents":1500,"minimum_adjustment_cents":300,"additional_amount_due_cents":0,"collected_overpayment_cents":0,"refund_cents":0}'::jsonb;
  select * into proposal from public.create_ticket39_setup_amendment_proposal('39a00000-0000-4000-8000-000000000001',primary_booking_id,'39000000-0000-4000-8000-000000000099','ticket39-setup-partial-0001',(select updated_at::text from public.bookings where id=primary_booking_id),jsonb_build_object('kind','setup_change','selectedSetupProductIds',jsonb_build_array('39e00000-0000-4000-8000-000000000001')),orig_setup,proposed_setup,orig_financial,proposed_financial,tax,repeat('2',64));
  if not exists(select 1 from public.booking_amendment_financial_snapshots where revision_id=proposal.revision_id and original_financial_snapshot=orig_financial and proposed_setup_snapshot->>'minimumChargeAdjustmentCents'='300' and proposed_financial_snapshot->>'balance_due_cents'='5724' and proposed_financial_snapshot->>'refund_cents'='0') then raise exception 'partial setup removal minimum evidence missing'; end if;
  proposed_setup:='{"selected":false,"feeCents":0,"minimumChargeAdjustmentCents":0,"selectedProducts":[]}'::jsonb;
  proposed_financial:='{"subtotal_cents":9500,"discount_cents":500,"delivery_fee_cents":1000,"tax_cents":800,"total_cents":10800,"deposit_cents":6700,"balance_due_cents":4100,"setup_principal_cents":0,"minimum_adjustment_cents":0,"additional_amount_due_cents":0,"collected_overpayment_cents":0,"refund_cents":0}'::jsonb;
  select * into proposal from public.create_ticket39_setup_amendment_proposal('39a00000-0000-4000-8000-000000000001',primary_booking_id,'39000000-0000-4000-8000-000000000099','ticket39-setup-full-0001',(select updated_at::text from public.bookings where id=primary_booking_id),jsonb_build_object('kind','setup_change','selectedSetupProductIds','[]'::jsonb),orig_setup,proposed_setup,orig_financial,proposed_financial,tax,repeat('3',64));
  if not exists(select 1 from public.booking_amendment_financial_snapshots where revision_id=proposal.revision_id and original_financial_snapshot=orig_financial and proposed_setup_snapshot->>'feeCents'='0' and proposed_financial_snapshot->>'balance_due_cents'='4100' and proposed_financial_snapshot->>'refund_cents'='0') then raise exception 'full setup removal evidence missing'; end if;

  -- Stale original totals and cross-tenant booking identities fail closed.
  orig_financial:=jsonb_build_object('subtotal_cents',9000,'discount_cents',0,'delivery_fee_cents',0,'tax_cents',0,'total_cents',9000,'deposit_cents',4500,'amount_paid_cents',0,'balance_due_cents',4500,'setup_principal_cents',0,'minimum_adjustment_cents',0);
  orig_setup:='{"selected":false,"feeCents":0,"selectedProducts":[]}'::jsonb;
  begin
    perform * from public.create_ticket39_setup_amendment_proposal('39a00000-0000-4000-8000-000000000001',proposal_booking_id,'39000000-0000-4000-8000-000000000099','ticket39-stale-0001',current_revision,jsonb_build_object('kind','setup_change','selectedSetupProductIds','[]'::jsonb),orig_setup,proposed_setup,jsonb_set(orig_financial,'{total_cents}','1'::jsonb),proposed_financial,tax,repeat('4',64));
    raise exception 'stale financial evidence was accepted';
  exception when serialization_failure then null; end;
  begin
    perform * from public.create_ticket39_setup_amendment_proposal('39b00000-0000-4000-8000-000000000002',proposal_booking_id,'39000000-0000-4000-8000-000000000099','ticket39-foreign-0001',current_revision,jsonb_build_object('kind','setup_change','selectedSetupProductIds','[]'::jsonb),orig_setup,proposed_setup,orig_financial,proposed_financial,tax,repeat('5',64));
    raise exception 'cross-tenant proposal was accepted';
  exception when serialization_failure then null; end;

  -- Invalid snapshot fingerprint fails after parent/revision creation and must roll the whole call back.
  begin
    perform * from public.create_ticket39_setup_amendment_proposal('39a00000-0000-4000-8000-000000000001',proposal_booking_id,'39000000-0000-4000-8000-000000000099','ticket39-rollback-0001',current_revision,jsonb_build_object('kind','setup_change','selectedSetupProductIds','[]'::jsonb),orig_setup,proposed_setup,orig_financial,proposed_financial,tax,'bad-fingerprint');
    raise exception 'invalid evidence fingerprint was accepted';
  exception when invalid_parameter_value then null; end;
  if exists(select 1 from public.booking_amendments where idempotency_key='ticket39-rollback-0001') then raise exception 'failed proposal left a parent amendment'; end if;

  select count(*) into amendment_before from public.booking_amendments where booking_id=proposal_booking_id;
  select count(*) into revision_before from public.booking_amendment_revisions where booking_id=proposal_booking_id;
  select count(*) into snapshot_before from public.booking_amendment_financial_snapshots where booking_id=proposal_booking_id;
  select to_jsonb(x) into after_booking from public.bookings x where x.id=proposal_booking_id;
  if after_booking is distinct from before_booking or (select count(*) from public.payments where booking_id=proposal_booking_id)<>before_payments
     or (select count(*) from public.booking_inventory_reservations where booking_id=proposal_booking_id)<>before_reservations
     or (select count(*) from public.booking_amendment_financial_adjustments where booking_id=proposal_booking_id)<>0
     or (select count(*) from public.booking_amendment_refund_intents where booking_id=proposal_booking_id)<>0 then raise exception 'proposal changed booking, payment, inventory, adjustment, or refund state'; end if;
  if amendment_before<>1 or revision_before<>1 or snapshot_before<>1 then raise exception 'setup addition proposal rows are not exactly one'; end if;
  if (select count(*) from public.booking_amendments where booking_id=primary_booking_id)<>2
     or (select count(*) from public.booking_amendment_revisions r join public.booking_amendments a on a.id=r.amendment_id where a.booking_id=primary_booking_id)<>2
     or (select count(*) from public.booking_amendment_financial_snapshots where booking_id=primary_booking_id)<>2 then raise exception 'partial/full removal proposal evidence rows are incorrect'; end if;
  if (select to_jsonb(x) from public.bookings x where x.id=primary_booking_id) is distinct from before_primary_booking then raise exception 'setup removal proposal changed source booking'; end if;
  if (select count(*) from public.payments where booking_id=primary_booking_id)<>before_primary_payments
     or (select count(*) from public.booking_inventory_reservations where booking_id=primary_booking_id)<>before_primary_reservations
     or (select count(*) from public.booking_amendment_financial_adjustments where booking_id=primary_booking_id)<>0
     or (select count(*) from public.booking_amendment_refund_intents where booking_id=primary_booking_id)<>0 then raise exception 'setup removal proposal changed payment, inventory, committed adjustment, or refund state'; end if;
  if has_table_privilege('service_role','public.booking_amendment_financial_snapshots','UPDATE') then raise exception 'service_role has direct snapshot update permission'; end if;
  begin
    update public.booking_amendment_financial_snapshots set proposed_financial_snapshot='{}'::jsonb where revision_id=proposal.revision_id;
    raise exception 'service_role directly mutated immutable financial evidence';
  exception when insufficient_privilege then null; end;
end $proposal_test$;
set role service_role;
-- Staff-recorded acceptance must carry the seeded staff actor. The production
-- evidence constraint correctly rejects a service-role call with no identity.
set request.jwt.claim.sub='39000000-0000-4000-8000-000000000099';
call ticket39_test_setup_proposals();
reset request.jwt.claim.sub;
reset role;
drop procedure ticket39_test_setup_proposals();
reset role;

-- Verify the RPC ACL by attempting calls under authenticated (not just inspecting source).
set request.jwt.claim.role='authenticated';
set role authenticated;
do $auth$
begin
  begin
    perform * from public.create_assisted_bundle_booking_v1('39a00000-0000-4000-8000-000000000001','39000000-0000-4000-8000-000000000001','[]'::jsonb,'{}'::jsonb,'39f00000-0000-4000-8000-000000000001','[]'::jsonb,'{}'::jsonb,'{}'::jsonb,0,0,0,0);
    raise exception 'authenticated role executed assisted booking RPC';
  exception when insufficient_privilege then null; end;
  begin
    perform * from public.create_ticket39_setup_amendment_proposal('39a00000-0000-4000-8000-000000000001','39000000-0000-4000-8000-000000000003','39000000-0000-4000-8000-000000000099','unauthorized-test','x','{}','{}','{}','{}','{}','{}','0000000000000000000000000000000000000000000000000000000000000000');
    raise exception 'authenticated role executed setup proposal RPC';
  exception when insufficient_privilege then null; end;
end $auth$;
reset role;
