-- Local disposable Supabase database only. Supply tenant, other_tenant,
-- owner_id, admin_id, manager_id and employee_id as psql variables.
-- The tenant must have booking settings and no generator catalog entry.
\set ON_ERROR_STOP on
begin;
select set_config('fixture.tenant', :'tenant', true),set_config('fixture.other', :'other_tenant', true),
 set_config('fixture.owner', :'owner_id', true),set_config('fixture.admin', :'admin_id', true),
 set_config('fixture.manager', :'manager_id', true),set_config('fixture.employee', :'employee_id', true);
select gen_random_uuid() as equipment,gen_random_uuid() as generator,gen_random_uuid() as catalog,
 gen_random_uuid() as banner_catalog,gen_random_uuid() as banner,gen_random_uuid() as bundle,
 gen_random_uuid() as bundle_group,gen_random_uuid() as request,gen_random_uuid() as other_equipment \gset
insert into inventory_items(id,business_id,name,category,daily_price_cents,stock_quantity,active,allow_quantity)
 values(:'equipment',:'tenant','Fixture blower','Inflatable',9000,10,true,true),
 (:'generator',:'tenant','Fixture generator','Equipment',2000,1,true,true);
insert into rental_listing_inventory_requirements(business_id,listing_inventory_item_id,resource_inventory_item_id,quantity_required)
 values(:'tenant',:'equipment',:'equipment',1),(:'tenant',:'generator',:'generator',1)
 on conflict(listing_inventory_item_id,resource_inventory_item_id) do nothing;
insert into job_addon_catalog(id,business_id,name,default_unit_price_cents,is_taxable,is_active,customer_visible,visibility,is_power_generator,max_customer_quantity)
 values(:'catalog',:'tenant','Fixture generator',2000,true,true,true,'public_future',true,1),
 (:'banner_catalog',:'tenant','Fixture banner',500,true,true,true,'public_future',false,1);
insert into rental_generator_profiles(business_id,catalog_id,inventory_item_id,running_watts,surge_watts,voltage,circuits)
 values(:'tenant',:'catalog',:'generator',5000,8000,120,'[{"voltage":120,"amps":30,"surgeAmps":40,"outlets":4}]');
insert into rental_themed_banners(id,business_id,catalog_id,physical_quantity) values(:'banner',:'tenant',:'banner_catalog',2);
insert into rental_themed_banner_compatible_inventory(business_id,banner_id,inventory_item_id) values(:'tenant',:'banner',:'equipment');
insert into rental_bundles(id,business_id,name,slug,status,customer_visible,weekday_price_cents,weekend_price_cents)
 values(:'bundle',:'tenant','Fixture package','fixture-package','published',true,9000,9000);
insert into rental_bundle_groups(id,bundle_id,business_id,name,selection_mode,min_selections,max_selections)
 values(:'bundle_group',:'bundle',:'tenant','Included','fixed',1,1);
insert into rental_bundle_group_items(group_id,business_id,inventory_item_id) values(:'bundle_group',:'tenant',:'equipment');
insert into rental_power_profiles(business_id,inventory_item_id,state,devices,internal_instructions,customer_instructions)
 values(:'tenant',:'equipment','powered','[{"kind":"blower","count":1,"voltage":120,"amps":5,"startingAmps":10,"runningWatts":600,"startingWatts":1200}]','Internal setup','Customer instructions');
-- The owner must have no membership in the other fixture tenant.
insert into inventory_items(id,business_id,name,category,daily_price_cents,stock_quantity,active)
 values(:'other_equipment',:'other_tenant','Other fixture','Equipment',100,1,true);
insert into rental_power_profiles(business_id,inventory_item_id,state)
 values(:'other_tenant',:'other_equipment','nonpowered');
select set_config('fixture.other_equipment', :'other_equipment', true);
-- Exercise RLS with real seeded memberships.
set local role authenticated;
select set_config('request.jwt.claim.sub', :'owner_id', true);
select set_config('fixture.equipment', :'equipment', true);
do $$ declare n integer; begin
 update rental_power_profiles set internal_instructions='Owner setup' where business_id=current_setting('fixture.tenant')::uuid
  and inventory_item_id=current_setting('fixture.equipment')::uuid;
 get diagnostics n=row_count; if n<>1 then raise exception 'Owner configuration denied'; end if;
end $$;
do $$ declare n integer; begin
 update rental_power_profiles set internal_instructions='Cross tenant'
 where business_id=current_setting('fixture.other')::uuid and inventory_item_id=current_setting('fixture.other_equipment')::uuid;
 get diagnostics n=row_count; if n<>0 then raise exception 'Cross tenant modification allowed'; end if;
end $$;
select set_config('request.jwt.claim.sub', :'admin_id', true);
do $$ declare n integer; begin
 update rental_power_profiles set internal_instructions='Admin setup' where business_id=current_setting('fixture.tenant')::uuid
  and inventory_item_id=current_setting('fixture.equipment')::uuid;
 get diagnostics n=row_count; if n<>1 then raise exception 'Admin configuration denied'; end if;
end $$;
select set_config('request.jwt.claim.sub', :'manager_id', true);
do $$ declare n integer; begin
 update rental_power_profiles set internal_instructions='Manager setup' where business_id=current_setting('fixture.tenant')::uuid
  and inventory_item_id=current_setting('fixture.equipment')::uuid;
 get diagnostics n=row_count; if n<>1 then raise exception 'Manager configuration denied'; end if;
end $$;
select set_config('request.jwt.claim.sub', :'employee_id', true);
select set_config('fixture.equipment', :'equipment', true);
do $$ declare n integer; begin
 update public.rental_power_profiles set internal_instructions='Unauthorized'
 where business_id=current_setting('fixture.tenant')::uuid and inventory_item_id=current_setting('fixture.equipment')::uuid;
 get diagnostics n=row_count;
 if n<>0 then raise exception 'Employee changed electrical configuration'; end if;
end $$;
do $$ begin
 begin
  perform public.approve_booking_generator_coverage(current_setting('fixture.tenant')::uuid,gen_random_uuid());
  raise exception 'Employee approval allowed';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
-- Invoice-later quote exercises the actual mixed acceptance and finalization.
update booking_settings set rental_deposit_percent=0 where business_id=:'tenant';
select updated_at as revision from rental_bundles where id=:'bundle' \gset
select public.accept_mixed_checkout_quote(:'tenant',:'request',
 jsonb_build_object('rentalDate','2099-06-01','rentalEndDate','2099-06-03','startTime','09:00','endTime','17:00',
 'firstName','Fixture','lastName','Customer','email','fixture@example.test','phone','5550100','address','Test address','city','Mesa','zipCode','85201'),
 jsonb_build_object('businessId',:'tenant','currency','USD',
 'schedule',jsonb_build_object('eventDate','2099-06-01','pickupDate','2099-06-03','eventStartTime','09:00','pickupTime','17:00'),
 'lines',jsonb_build_array(jsonb_build_object('kind','package','id',:'bundle','quantity',1,'unitPriceCents',9000,'revision',:'revision'),
 jsonb_build_object('kind','addon','id',:'catalog','quantity',1,'unitPriceCents',2000),
 jsonb_build_object('kind','banner','id',:'banner','inventoryItemId',:'equipment','quantity',1,'unitPriceCents',500,'isTaxable',true)),
 'electrical',jsonb_build_object('state','powered','items','[]'::jsonb,'generatorSelected',true),
 'discount',null,'subtotalCents',11500,'taxCents',200,'discountCents',0,'deliveryFeeCents',0,
 'totalCents',11700,'depositCents',0,'remainingBalanceCents',11700,
 'snapshot',jsonb_build_object('settings',jsonb_build_object('displayMode','exclusive'),
 'lines',jsonb_build_array(jsonb_build_object('id','addon:'||:'catalog','taxCents',160),
 jsonb_build_object('id','banner:'||:'banner'||':'||:'equipment','taxCents',40)))),
 null) as accepted \gset
select booking_id as booking,quote_fingerprint as fingerprint from mixed_checkout_payment_state
 where business_id=:'tenant' and request_id=:'request' \gset
select set_config('fixture.booking', :'booking', true),set_config('fixture.generator', :'generator', true);
do $$ begin
 if not exists(select 1 from booking_inventory_reservations where booking_id=current_setting('fixture.booking')::uuid and job_addon_id is not null)
 then raise exception 'Missing generator ledger reservation'; end if;
 if not exists(select 1 from booking_charge_lines where booking_id=current_setting('fixture.booking')::uuid and total_cents=2160)
 then raise exception 'Generator charge or tax missing'; end if;
 begin
  perform public.assert_rental_resource_available(current_setting('fixture.tenant')::uuid,current_setting('fixture.generator')::uuid,1,
   '2099-06-02 09:00 America/Phoenix','2099-06-04 17:00 America/Phoenix',60);
  raise exception 'Expected overlapping reservation rejection';
 exception when raise_exception then
  if sqlerrm not like '%already reserved%' then raise; end if;
 end;
 perform public.assert_rental_resource_available(current_setting('fixture.tenant')::uuid,current_setting('fixture.generator')::uuid,1,
  '2099-06-05 09:00 America/Phoenix','2099-06-06 17:00 America/Phoenix',60);
end $$;
select public.finalize_mixed_checkout(:'tenant',:'booking',:'fingerprint',null);
-- A separate ordinary booking exercises the accepted amendment hook.
select booking_id as amended_booking from public.create_public_booking_quantities_timed(
 jsonb_build_array(jsonb_build_object('inventoryItemId',:'equipment','quantity',1)),
 '2099-07-01','2099-07-01','Fixture','Amendment','amendment@example.test','5550100','09:00','17:00','Test address','Mesa','85201','') \gset
select set_config('fixture.amended_booking', :'amended_booking', true);
select public.refresh_booking_electrical_snapshot(:'tenant',:'amended_booking','fixture-initial');
update booking_items set quantity=2 where booking_id=:'amended_booking' and inventory_item_id=:'equipment';
insert into booking_amendments(business_id,booking_id,amendment_type,requested_items,idempotency_key,expires_at,status)
 values(:'tenant',:'amended_booking','add_items','[{"quantity":1}]','fixture-amendment',now()+interval '1 hour','pending_payment')
 returning id as amendment \gset
update booking_amendments set status='applied',applied_at=now() where id=:'amendment';
update booking_amendments set status='applied',applied_at=now() where id=:'amendment';
do $$ begin
 if not exists(select 1 from bookings where id=current_setting('fixture.amended_booking')::uuid
  and (electrical_snapshot->>'deviceCount')::int=2 and electrical_snapshot->>'officeReview'='true')
 then raise exception 'Accepted snapshot was not refreshed'; end if;
 if (select count(*) from booking_electrical_snapshot_history where booking_id=current_setting('fixture.amended_booking')::uuid
  and source like 'booking_amendments:%')<>1 then raise exception 'Snapshot replay duplicated'; end if;
end $$;
-- Optional seeded, unlinked job exercises queued and sent reminders without
-- dispatching communications. Supply fixture_job for this scenario.
\if :{?fixture_job}
update bookings set job_id=:'fixture_job' where id=:'amended_booking' and business_id=:'tenant';
insert into job_communication_events(job_id,channel,template_key,event_key,status,message_body)
 values(:'fixture_job','email','reminder','fixture-queued','queued','Old queued'),
 (:'fixture_job','sms','reminder','fixture-sent','sent','Sent history');
update rental_power_profiles set customer_instructions='Updated fixture instructions'
 where business_id=:'tenant' and inventory_item_id=:'equipment';
select public.refresh_booking_electrical_snapshot(:'tenant',:'amended_booking','fixture-reminder');
select public.refresh_booking_electrical_snapshot(:'tenant',:'amended_booking','fixture-reminder');
select set_config('fixture.job', :'fixture_job', true);
do $$ begin
 if not exists(select 1 from job_communication_events where job_id=current_setting('fixture.job')::uuid
  and event_key='fixture-queued' and status='queued' and message_body like '%Updated fixture instructions%')
 then raise exception 'Queued reminder not refreshed'; end if;
 if not exists(select 1 from job_communication_events where job_id=current_setting('fixture.job')::uuid
  and event_key='fixture-sent' and status='sent' and message_body='Sent history')
 then raise exception 'Sent reminder changed'; end if;
 if (select count(*) from job_communication_events where job_id=current_setting('fixture.job')::uuid
  and event_key in ('fixture-queued','fixture-sent'))<>2 then raise exception 'Duplicate reminder'; end if;
end $$;
\endif
rollback;
