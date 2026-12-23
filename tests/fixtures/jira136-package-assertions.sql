insert into auth.users(id) values(md5('actor')::uuid);
insert into business_members values(md5('business')::uuid,md5('actor')::uuid,'owner');
insert into bookings values(md5('booking')::uuid,md5('business')::uuid,md5('job')::uuid,'confirmed',
 '2026-12-19 21:15Z','2026-12-25 07:00Z','2026-12-26 06:59Z',5500,0,320,4170,0,2085,0,2085,
 '{"settings":{"displayMode":"exclusive"}}','{"subtotalCents":5500,"discountCents":1650,"totalCents":4170}',
 now(),now(),null,null,null,null,md5('customer')::uuid);
insert into payments(business_id,booking_id,job_id,status,amount_cents)
 values(md5('business')::uuid,md5('booking')::uuid,md5('job')::uuid,'succeeded',2085);
insert into jobs(id,business_id,status,is_deleted,subtotal,tax_amount,discount_amount,updated_at) values(md5('job')::uuid,md5('business')::uuid,'scheduled',false,55,3.2,16.5,now());
insert into booking_settings values(md5('business')::uuid,0,'America/Phoenix');
insert into inventory_items values(md5('table')::uuid,md5('business')::uuid,'Table',true,true,0,31),
 (md5('chair')::uuid,md5('business')::uuid,'Chair',true,true,0,210);
insert into rental_listing_inventory_requirements values
 (md5('business')::uuid,md5('table')::uuid,md5('table')::uuid,1),
 (md5('business')::uuid,md5('chair')::uuid,md5('chair')::uuid,1);
insert into booking_bundle_selections values(md5('bundle')::uuid,md5('business')::uuid,md5('booking')::uuid,
 '{"name":"Seating for 12","price":4500}','{"direct":[{"inventoryItemId":"chair","quantity":4}],"items":[]}',5500,1000);
insert into booking_amendments(id,business_id,booking_id,amendment_type,pricing_snapshot,proposal_payload,proposal_fingerprint,actor_user_id)
select md5('amendment')::uuid,md5('business')::uuid,md5('booking')::uuid,'add_items',
 jsonb_build_object('original',jsonb_build_object('subtotalCents',5500,'discountCents',1650,'taxCents',320,'totalCents',4170,'paidCents',2085,'refundedCents',0),
 'plan',jsonb_build_object('grossCents',2000,'discountCents',600,'lines',jsonb_build_array(
  jsonb_build_object('inventoryItemId',md5('table')::uuid,'quantity',1,'unitPriceCents',1000),
  jsonb_build_object('inventoryItemId',md5('chair')::uuid,'quantity',4,'unitPriceCents',250))),
 'revised',jsonb_build_object('subtotalCents',7500,'discountCents',2250,'taxCents',436,'totalCents',5686,'balanceDueCents',3601,'additionalTaxCents',116),
 'taxSnapshot','{"settings":{"displayMode":"exclusive"},"calculationId":"taxcalc_delta","taxLifecycleAmendment":{"version":1,"recognition":"final_payment","connectedAccountId":"acct_test","calculationId":"taxcalc_delta","taxCents":116}}'::jsonb,
 'inventoryDemand',jsonb_build_array(jsonb_build_object('resourceInventoryItemId',md5('table')::uuid,'quantity',3),
  jsonb_build_object('resourceInventoryItemId',md5('chair')::uuid,'quantity',20)),
 'priceEvidence',jsonb_build_object('settings','{}'::jsonb,'items',jsonb_build_array(
  jsonb_build_object('id',md5('table')::uuid,'datePrice','{"version":1}'::jsonb,'configuration','{}'::jsonb),
  jsonb_build_object('id',md5('chair')::uuid,'datePrice','{"version":1}'::jsonb,'configuration','{}'::jsonb))),
 'taxEvidence',jsonb_build_object('defaultCode',null,'connectedAccountId',null,'categories','[]'::jsonb),
 'discountBasisPoints',3000,'authorizationReason','Synthetic owner approval'),
 jsonb_build_object('kind','preserved_package_add','displayedSummaryHash',repeat('c',64)),repeat('a',64),md5('actor')::uuid;
insert into booking_amendment_revisions values(md5('revision')::uuid,md5('business')::uuid,md5('booking')::uuid,
 md5('amendment')::uuid,'ready_to_commit',now()+interval '1 hour','2026-12-19 21:15:00+00',repeat('b',64));
insert into booking_amendment_acceptances values(md5('business')::uuid,md5('revision')::uuid,now()+interval '1 hour',null,
 encode(digest(convert_to(repeat('b',64)||':'||repeat('c',64),'utf8'),'sha256'),'hex'),repeat('c',64),
 'staff_recorded',md5('customer')::uuid,'Synthetic consent','{"customerAcceptanceRecorded":true}',md5('actor')::uuid);
insert into booking_amendment_financial_snapshots
 select md5('business')::uuid,md5('revision')::uuid,repeat('a',64),pricing_snapshot->'taxSnapshot' from booking_amendments;
insert into booking_inventory_reservations(business_id,booking_id,resource_inventory_item_id,quantity,rental_starts_at,rental_ends_at)
 values(md5('business')::uuid,md5('booking')::uuid,md5('table')::uuid,2,'2026-12-25 07:00Z','2026-12-26 06:59Z'),
 (md5('business')::uuid,md5('booking')::uuid,md5('chair')::uuid,16,'2026-12-25 07:00Z','2026-12-26 06:59Z');
create function test_commit() returns jsonb language sql as $$
 select commit_preserved_package_amendment(md5('business')::uuid,md5('booking')::uuid,md5('amendment')::uuid,md5('revision')::uuid)
$$;
do $$ begin
 if has_function_privilege('authenticated','public.commit_preserved_package_amendment(uuid,uuid,uuid,uuid)','execute')
  or has_function_privilege('anon','public.create_preserved_package_amendment_proposal(uuid,uuid,uuid,text,text,jsonb,text)','execute')
 then raise exception 'Public amendment execution is exposed'; end if;
 update bookings set updated_at=now() where id=md5('booking')::uuid;
 begin perform test_commit(); raise exception 'stale revision accepted'; exception when serialization_failure then null; end;
 update bookings set updated_at='2026-12-19 21:15Z' where id=md5('booking')::uuid;
 insert into payments(business_id,booking_id,job_id,status) values(md5('business')::uuid,md5('booking')::uuid,md5('job')::uuid,'processing');
 begin perform test_commit(); raise exception 'pending payment accepted'; exception when object_not_in_prerequisite_state then null; end;
 delete from payments where status='processing';
 update booking_amendments set pricing_snapshot=jsonb_set(pricing_snapshot,'{priceEvidence,items,0,datePrice}','{"version":2}');
 begin perform test_commit(); raise exception 'stale price accepted'; exception when serialization_failure then null; end;
 update booking_amendments set pricing_snapshot=jsonb_set(pricing_snapshot,'{priceEvidence,items,0,datePrice}','{"version":1}');
 update booking_amendments set pricing_snapshot=jsonb_set(pricing_snapshot,'{inventoryDemand,0,quantity}','2');
 begin perform test_commit(); raise exception 'stale inventory demand accepted'; exception when serialization_failure then null; end;
 update booking_amendments set pricing_snapshot=jsonb_set(pricing_snapshot,'{inventoryDemand,0,quantity}','3');
 update inventory_items set stock_quantity=19 where id=md5('chair')::uuid;
 begin perform test_commit(); raise exception 'capacity conflict accepted'; exception when raise_exception then
  if sqlerrm<>'Resource is already reserved for this rental period.' then raise; end if; end;
 update inventory_items set stock_quantity=210 where id=md5('chair')::uuid;
 if (select total_cents from bookings)<>4170 or (select count(*) from booking_items)<>0 then raise exception 'failed transaction changed booking'; end if;
end $$;
-- Force a failure after item insertion to verify transaction rollback.
create function fail_audit() returns trigger language plpgsql as $$ begin raise exception 'injected failure'; end $$;
create trigger fail_audit before insert on booking_change_audit for each row execute function fail_audit();
do $$ begin
 begin perform test_commit(); raise exception 'injected failure missing'; exception when raise_exception then
  if sqlerrm<>'injected failure' then raise; end if; end;
 if (select count(*) from booking_items)<>0 or (select total_cents from bookings)<>4170
  or (select count(*) from booking_amendment_financial_adjustments)<>0 then raise exception 'rollback failed'; end if;
end $$;
drop trigger fail_audit on booking_change_audit;
select test_commit();
select test_commit();
do $$ begin
 if (select total_cents from bookings)<>5686 or (select balance_due_cents from bookings)<>3601
  or (select amount_paid_cents from bookings)<>2085 or (select discount_cents from bookings)<>2250
  or (select final_payment_authorized_at from bookings) is not null
  or (select count(*) from booking_items)<>2 or (select count(*) from booking_amendment_financial_adjustments)<>1
  or (select count(*) from booking_change_audit)<>1
  or (select sum(quantity) from booking_inventory_reservations where resource_inventory_item_id=md5('chair')::uuid)<>20
  or (select sum(quantity) from booking_inventory_reservations where resource_inventory_item_id=md5('table')::uuid)<>3
 then raise exception 'commit or replay assertions failed'; end if;
end $$;

-- The additive tax is not recognized until the revised ledger is fully paid.
insert into stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,reference)
 values(md5('business')::uuid,md5('booking')::uuid,'acct_test','booking',md5('booking')::uuid,'original');
select enqueue_final_amendment_tax(md5('business')::uuid,md5('booking')::uuid);
do $$ begin
 if exists(select 1 from stripe_tax_lifecycle_jobs where kind='amendment') then raise exception 'premature tax recognition'; end if;
end $$;
update bookings set amount_paid_cents=5686,balance_due_cents=0;
insert into payments(business_id,booking_id,job_id,status,provider,provider_account_id,provider_payment_intent_id)
 values(md5('business')::uuid,md5('booking')::uuid,md5('job')::uuid,'succeeded','stripe','acct_test','pi_test');
select enqueue_final_amendment_tax(md5('business')::uuid,md5('booking')::uuid);
select enqueue_final_amendment_tax(md5('business')::uuid,md5('booking')::uuid);
do $$ begin
 if (select count(*) from stripe_tax_lifecycle_jobs where kind='amendment' and status='pending' and calculation_id='taxcalc_delta')<>1
 then raise exception 'final tax recognition or replay failed'; end if;
end $$;
