-- Run only on a disposable, fully migrated database. All records roll back.
\set ON_ERROR_STOP on
\if :{?draft_invoice}
\else
\set draft_invoice false
\endif
\if :{?prepare_only}
\else
\set prepare_only false
\endif
\if :draft_invoice
\set paid 0
\set balance 4170
\set revised_balance 5570
\else
\set paid 2085
\set balance 2085
\set revised_balance 3485
\endif
begin;
select set_config('jira136.fixture_paid', :'paid', true),set_config('jira136.fixture_balance', :'revised_balance', true);
set local search_path=public,extensions;
set local request.jwt.claim.role='service_role';
create function pg_temp.f(text) returns uuid language sql immutable as $$select md5('jira136-full:'||$1)::uuid$$;
insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,email_confirmed_at,created_at,updated_at)
 values(pg_temp.f('actor'),'jira136-fixture@example.test','{}','{}',now(),now(),now());
insert into businesses(id,name,slug,business_model,enabled_modules)
 values(pg_temp.f('business'),'Jira 136 fixture','jira136-full-fixture','rentals','["booking","payments","customers"]');
insert into business_members(business_id,user_id,role) values(pg_temp.f('business'),pg_temp.f('actor'),'owner');
insert into booking_settings(business_id,public_slug,timezone,buffer_minutes)
 values(pg_temp.f('business'),'jira136-full-fixture','America/Phoenix',60);
insert into customers(id,business_id,first_name,last_name,email,phone)
 values(pg_temp.f('customer'),pg_temp.f('business'),'Test','Customer','jira136-fixture@example.test','4805550101');
insert into jobs(id,business_id,customer_id,title,status,starts_at,ends_at,subtotal,tax_amount,booking_source,payment_status)
 values(pg_temp.f('job'),pg_temp.f('business'),pg_temp.f('customer'),'Synthetic rental','scheduled','2035-12-25 07:00Z','2035-12-26 06:59Z',55,3.20,'website','partially_paid');
insert into bookings(id,business_id,customer_id,job_id,rental_date,first_name,last_name,email,phone,address,city,zip_code,
 event_start_time,event_end_time,status,rental_starts_at,rental_ends_at,subtotal_cents,discount_cents,tax_cents,total_cents,
 amount_paid_cents,balance_due_cents,deposit_cents,assisted_pricing_snapshot,tax_snapshot,final_payment_authorized_at,balance_charge_scheduled_for)
 values(pg_temp.f('booking'),pg_temp.f('business'),pg_temp.f('customer'),pg_temp.f('job'),'2035-12-25','Test','Customer',
 'jira136-fixture@example.test','4805550101','1 Test Way','Gilbert','85234','00:00','23:59','confirmed',
 '2035-12-25 07:00Z','2035-12-26 06:59Z',5500,0,320,4170,:paid,:balance,2085,
 '{"subtotalCents":5500,"discountCents":1650,"totalCents":4170}',
 '{"version":1,"settings":{"displayMode":"exclusive"},"lines":[]}',now(),'2035-12-26 06:59Z');
insert into inventory_items(id,business_id,name,daily_price_cents,active,allow_quantity,stock_quantity,power_outlets_required)
 values(pg_temp.f('table'),pg_temp.f('business'),'Table',1000,true,true,31,0),
 (pg_temp.f('chair'),pg_temp.f('business'),'Chair',250,true,true,210,0);
insert into rental_listing_inventory_requirements(business_id,listing_inventory_item_id,resource_inventory_item_id,quantity_required)
 values(pg_temp.f('business'),pg_temp.f('table'),pg_temp.f('table'),1),
 (pg_temp.f('business'),pg_temp.f('chair'),pg_temp.f('chair'),1) on conflict do nothing;
insert into booking_items(id,booking_id,inventory_item_id,rental_date,quantity,unit_price_cents,status)
 values(pg_temp.f('oldtable'),pg_temp.f('booking'),pg_temp.f('table'),'2035-12-25',2,2250,'confirmed'),
 (pg_temp.f('oldchair'),pg_temp.f('booking'),pg_temp.f('chair'),'2035-12-25',4,300,'confirmed');
insert into booking_bundle_selections(business_id,booking_id,bundle_snapshot,selection_snapshot,weekday_price_cents,rental_subtotal_cents,addon_cents)
 values(pg_temp.f('business'),pg_temp.f('booking'),'{"name":"Historical package"}','{"items":[],"direct":[]}',4500,5500,1000);
insert into booking_inventory_reservations(business_id,booking_id,booking_item_id,listing_inventory_item_id,resource_inventory_item_id,
 quantity,revenue_allocation_weight,rental_starts_at,rental_ends_at)
 values(pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('oldtable'),pg_temp.f('table'),pg_temp.f('table'),2,2,'2035-12-25 07:00Z','2035-12-26 06:59Z'),
 (pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('oldchair'),pg_temp.f('chair'),pg_temp.f('chair'),16,16,'2035-12-25 07:00Z','2035-12-26 06:59Z');
\if :draft_invoice
insert into invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,subtotal_cents,
 discount_total_cents,tax_total_cents,grand_total_cents,balance_due_cents)
 values(pg_temp.f('invoice'),pg_temp.f('business'),'J136-FIXTURE',pg_temp.f('customer'),pg_temp.f('job'),
 'draft','Synthetic draft','USD',5500,1650,320,4170,4170);
insert into invoice_line_items(business_id,invoice_id,name_snapshot,quantity,unit_type_snapshot,unit_price_cents,
 discount_type,discount_value,line_discount_cents,line_subtotal_cents,taxable_amount_cents,tax_amount_cents,line_total_cents)
 values(pg_temp.f('business'),pg_temp.f('invoice'),'Historical package',1,'rental',5500,'fixed',1650,1650,5500,3850,320,4170);
\else
insert into payments(business_id,booking_id,job_id,provider,provider_account_id,provider_payment_intent_id,status,amount_cents,
 refunded_amount_cents,currency,idempotency_key,net_amount_cents,paid_at)
 values(pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('job'),'stripe','acct_fixture','pi_fixture_136','succeeded',2085,0,'USD','fixture:136',2085,now());
\endif
-- Restore the agreed historical aggregate after ledger synchronization.
update bookings set subtotal_cents=5500,discount_cents=0,tax_cents=320,total_cents=4170,amount_paid_cents=:paid,
 balance_due_cents=:balance,assisted_pricing_snapshot='{"subtotalCents":5500,"discountCents":1650,"totalCents":4170}',
 final_payment_authorized_at=now(),balance_charge_scheduled_for='2035-12-26 06:59Z'
 where id=pg_temp.f('booking');
update jobs set status='scheduled' where id=pg_temp.f('job');
update rental_operations set status='scheduled' where booking_id=pg_temp.f('booking');
insert into booking_manage_tokens(business_id,booking_id,token_hash,source)
 values(pg_temp.f('business'),pg_temp.f('booking'),'jira136-synthetic-token-hash','system');
create temporary table fixture_quote as
 select jsonb_build_object(
 'baseRevision',b.updated_at,
 'original',jsonb_build_object('subtotalCents',5500,'discountCents',1650,'taxCents',320,'totalCents',4170,'paidCents',:paid,'refundedCents',0),
 'plan',jsonb_build_object('grossCents',2000,'discountCents',600,'lines',jsonb_build_array(
  jsonb_build_object('inventoryItemId',pg_temp.f('table'),'quantity',1,'unitPriceCents',1000,'grossCents',1000,'discountCents',300,'netCents',700),
  jsonb_build_object('inventoryItemId',pg_temp.f('chair'),'quantity',4,'unitPriceCents',250,'grossCents',1000,'discountCents',300,'netCents',700))),
 'revised',jsonb_build_object('subtotalCents',7500,'discountCents',2250,'taxCents',320,'totalCents',5570,'balanceDueCents',:revised_balance,'additionalTaxCents',0),
 'taxSnapshot',jsonb_build_object('version',2,'settings',jsonb_build_object('displayMode','exclusive'),
   'calculationId','tax_fixture','lines',jsonb_build_array(
    jsonb_build_object('id','rental_amendment:fixture:'||pg_temp.f('table')::text,'amountCents',700,'discountCents',300,'taxCents',0,'taxable',false,'taxableBasisCents',0),
    jsonb_build_object('id','rental_amendment:fixture:'||pg_temp.f('chair')::text,'amountCents',700,'discountCents',300,'taxCents',0,'taxable',false,'taxableBasisCents',0))),
  'deltaTaxLines',jsonb_build_array(
 jsonb_build_object('id','rental_amendment:fixture:'||pg_temp.f('table')::text,'amountCents',700,'discountCents',300,'taxCents',0,'taxable',false,'taxableBasisCents',0),
 jsonb_build_object('id','rental_amendment:fixture:'||pg_temp.f('chair')::text,'amountCents',700,'discountCents',300,'taxCents',0,'taxable',false,'taxableBasisCents',0)),
 'taxEvidence',jsonb_build_object('defaultCode',null,'connectedAccountId',null,'categories','[]'::jsonb),'discountBasisPoints',3000,'authorizationReason','Synthetic owner approval',
 'displayedSummaryHash',repeat('a',64),
 'inventoryDemand',jsonb_build_array(jsonb_build_object('resourceInventoryItemId',pg_temp.f('table'),'quantity',3),
 jsonb_build_object('resourceInventoryItemId',pg_temp.f('chair'),'quantity',20)),
 'priceEvidence',jsonb_build_object('settings','{}'::jsonb,'items',(
 select jsonb_agg(jsonb_build_object('id',i.id,'datePrice',resolve_rental_date_price(pg_temp.f('business'),i.id,'2035-12-25'),
 'configuration','{}'::jsonb) order by i.id) from inventory_items i where i.id in (pg_temp.f('table'),pg_temp.f('chair'))))
 ) as q from bookings b where b.id=pg_temp.f('booking');
create temporary table fixture_ids as
 select * from create_preserved_package_amendment_proposal(pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('actor'),
 'jira136-fixture-key',(select q->>'baseRevision' from fixture_quote),(select q from fixture_quote),repeat('a',64));
-- Synthetic staff evidence is never used in production.
insert into booking_amendment_acceptances(business_id,amendment_id,revision_id,booking_id,actor_user_id,customer_id,
 acceptance_method,acceptance_reason,agreement_fingerprint,displayed_summary_hash,expires_at,method_details)
 select pg_temp.f('business'),x.amendment_id,x.revision_id,pg_temp.f('booking'),pg_temp.f('actor'),pg_temp.f('customer'),
 'staff_recorded','Synthetic consent evidence',encode(digest(convert_to(r.proposal_fingerprint||':'||repeat('a',64),'utf8'),'sha256'),'hex'),
 repeat('a',64),now()+interval '10 minutes','{"customerAcceptanceRecorded":true}'::jsonb from fixture_ids x join booking_amendment_revisions r on r.id=x.revision_id;
\if :prepare_only
commit;
\else
do $$
declare x record; result jsonb;
begin
 select * into strict x from fixture_ids;
 begin
  perform commit_preserved_package_amendment(pg_temp.f('other-business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
  raise exception 'Cross-tenant write accepted';
 exception when foreign_key_violation then null; end;
 -- The shared lock protects an active checkout and a changed booking revision.
 begin
  perform claim_p0_booking_checkout(pg_temp.f('business'),pg_temp.f('booking'),
   (select balance_due_cents from bookings where id=pg_temp.f('booking')),'fixture-checkout-key');
  perform commit_preserved_package_amendment(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
  raise exception 'Active checkout accepted';
 exception when object_not_in_prerequisite_state then null; end;
 begin
  update bookings set updated_at=updated_at+interval '1 second' where id=pg_temp.f('booking');
  perform commit_preserved_package_amendment(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
  raise exception 'Stale revision accepted';
 exception when serialization_failure then null; end;
 begin
  update business_members set role='manager' where business_id=pg_temp.f('business') and user_id=pg_temp.f('actor');
  perform commit_preserved_package_amendment(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
  raise exception 'Revoked administrator accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform commit_preserved_package_amendment(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
  raise exception using errcode='ZX001',message='Injected rollback';
 exception when sqlstate 'ZX001' then null; end;
 if (select total_cents from bookings where id=pg_temp.f('booking'))<>4170 then
  raise exception 'Transaction rollback failed'; end if;
 result:=commit_preserved_package_amendment(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
 if not (result->>'committed')::boolean then raise exception 'Commit failed'; end if;
 result:=commit_preserved_package_amendment(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
 if not (result->>'idempotent')::boolean then raise exception 'Replay failed'; end if;
 if not exists(select 1 from bookings where id=pg_temp.f('booking') and total_cents=5570 and balance_due_cents=current_setting('jira136.fixture_balance')::integer
  and amount_paid_cents=current_setting('jira136.fixture_paid')::integer and final_payment_authorized_at is null and balance_charge_scheduled_for is null)
  then raise exception 'Booking financial mismatch'; end if;
 if (select sum(quantity) from booking_inventory_reservations where booking_id=pg_temp.f('booking') and resource_inventory_item_id=pg_temp.f('chair'))<>20
  or (select sum(quantity) from booking_inventory_reservations where booking_id=pg_temp.f('booking') and resource_inventory_item_id=pg_temp.f('table'))<>3
  then raise exception 'Inventory mismatch'; end if;
 if (select count(*) from payments where booking_id=pg_temp.f('booking') and status='succeeded' and amount_cents=2085)<>(case when current_setting('jira136.fixture_paid')::int>0 then 1 else 0 end)
  or (select count(*) from booking_change_audit where booking_id=pg_temp.f('booking') and change_type='rental_items_amended')<>1
  then raise exception 'Ledger or audit mismatch'; end if;
 if exists(select 1 from invoices where id=pg_temp.f('invoice') and
   (grand_total_cents<>5570 or balance_due_cents<>5570 or amount_paid_cents<>0))
  then raise exception 'Invoice reconciliation mismatch'; end if;
 if exists(select 1 from invoices where id=pg_temp.f('invoice')) and
   (select count(*) from invoice_events where invoice_id=pg_temp.f('invoice') and event_type='updated')<>1
  then raise exception 'Invoice audit missing'; end if;
 if not exists(select 1 from booking_manage_tokens where booking_id=pg_temp.f('booking')
  and token_hash='jira136-synthetic-token-hash' and revoked_at is null)
  then raise exception 'Manage Booking link changed'; end if;
 if not exists(select 1 from jobs where id=pg_temp.f('job') and payment_status=
  case when current_setting('jira136.fixture_paid')::int>0 then 'partially_paid' else 'unpaid' end)
  then raise exception 'Job payment status mismatch'; end if;
 if not exists(select 1 from rental_operations where booking_id=pg_temp.f('booking') and equipment_summary is not null)
  then raise exception 'Manifest not synchronized'; end if;
end $$;
-- Exercise the new removal service against an independently priced non-taxable line.
create temporary table removal_quote as
select jsonb_build_object(
 'bookingId',b.id,'baseRevision',b.updated_at,
 'original',jsonb_build_object('subtotalCents',7500,'discountCents',2250,'taxCents',320,'totalCents',5570,'paidCents',2085,'refundedCents',0),
 'plan',jsonb_build_object('grossCents',1000,'discountCents',300,'lines',jsonb_build_array(
  jsonb_build_object('inventoryItemId',pg_temp.f('table'),'bookingItemId',bi.id,
   'sourceAmendmentId',x.amendment_id,'taxLineId','rental_amendment:fixture:'||pg_temp.f('table')::text,
   'removedTaxCents',0,'beforeQuantity',1,'quantity',1,'unitPriceCents',1000,'grossCents',1000,'discountCents',300,'netCents',700))),
 'revised',jsonb_build_object('subtotalCents',6500,'discountCents',1950,'taxCents',320,'totalCents',4870,'balanceDueCents',2785),
 'taxSnapshot',jsonb_set(b.tax_snapshot,'{lines}',t.remaining),
 'revisedTaxLines',t.remaining,'authorizationReason','Synthetic removal','displayedSummaryHash',repeat('e',64)
 ) q
from bookings b join booking_items bi on bi.booking_id=b.id and bi.inventory_item_id=pg_temp.f('table') and bi.unit_price_cents=1000
 cross join fixture_ids x cross join lateral (
  select coalesce(jsonb_agg(z),'[]'::jsonb) remaining from jsonb_array_elements(b.tax_snapshot->'lines') z
  where z->>'id'<>('rental_amendment:fixture:'||pg_temp.f('table')::text)
 ) t where b.id=pg_temp.f('booking');
create temporary table removal_ids as
 select * from create_preserved_package_removal_proposal(pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('actor'),
  'jira136-removal-fixture',(select q->>'baseRevision' from removal_quote),(select q from removal_quote),repeat('d',64));
insert into booking_amendment_acceptances(business_id,amendment_id,revision_id,booking_id,actor_user_id,customer_id,
 acceptance_method,acceptance_reason,agreement_fingerprint,displayed_summary_hash,expires_at,method_details)
 select pg_temp.f('business'),x.amendment_id,x.revision_id,pg_temp.f('booking'),pg_temp.f('actor'),pg_temp.f('customer'),
 'staff_recorded','Synthetic consent evidence',encode(digest(convert_to(r.proposal_fingerprint||':'||repeat('e',64),'utf8'),'sha256'),'hex'),
 repeat('e',64),now()+interval '10 minutes','{"customerAcceptanceRecorded":true}'::jsonb
 from removal_ids x join booking_amendment_revisions r on r.id=x.revision_id;
do $$
declare x record; result jsonb;
begin
 select * into strict x from removal_ids;
 if has_function_privilege('authenticated','public.commit_preserved_package_removal(uuid,uuid,uuid,uuid)','execute')
  or has_function_privilege('anon','public.create_preserved_package_removal_proposal(uuid,uuid,uuid,text,text,jsonb,text)','execute')
 then raise exception 'Removal RPC exposed to public roles'; end if;
 begin
  update business_members set role='manager' where business_id=pg_temp.f('business') and user_id=pg_temp.f('actor');
  perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
  raise exception 'Revoked actor accepted';
 exception when insufficient_privilege then null; end;
 begin
  update bookings set updated_at=updated_at+interval '1 second' where id=pg_temp.f('booking');
  perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
  raise exception 'Stale removal accepted';
 exception when serialization_failure then null; end;
 begin
  perform claim_p0_booking_checkout(pg_temp.f('business'),pg_temp.f('booking'),3485,'removal-race-checkout');
  perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
  raise exception 'Active checkout accepted';
 exception when object_not_in_prerequisite_state then null; end;
 begin
  perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
  raise exception using errcode='ZX001',message='Injected rollback';
 exception when sqlstate 'ZX001' then null; end;
 if (select total_cents from bookings where id=pg_temp.f('booking'))<>5570 then raise exception 'Removal rollback failed'; end if;
 result:=commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
 if not (result->>'committed')::boolean then raise exception 'Removal failed'; end if;
 result:=commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
 if not (result->>'idempotent')::boolean then raise exception 'Removal replay failed'; end if;
 if not exists(select 1 from bookings where id=pg_temp.f('booking') and total_cents=4870 and balance_due_cents=2785 and amount_paid_cents=2085)
  or exists(select 1 from booking_items where booking_id=pg_temp.f('booking') and inventory_item_id=pg_temp.f('table') and unit_price_cents=1000)
  or (select count(*) from booking_change_audit where booking_id=pg_temp.f('booking') and change_type='rental_items_amended')<>2
 then raise exception 'Removal reconciliation failed'; end if;
end $$;
-- Partial quantity reduction retains the remaining historical line allocation.
create temporary table partial_quote as
select jsonb_build_object(
 'baseRevision',b.updated_at,
 'original',jsonb_build_object('subtotalCents',6500,'discountCents',1950,'taxCents',320,'totalCents',4870,'paidCents',2085,'refundedCents',0),
 'plan',jsonb_build_object('grossCents',500,'discountCents',150,'lines',jsonb_build_array(
  jsonb_build_object('inventoryItemId',pg_temp.f('chair'),'bookingItemId',bi.id,'sourceAmendmentId',x.amendment_id,
   'taxLineId','rental_amendment:fixture:'||pg_temp.f('chair')::text,'removedTaxCents',0,'beforeQuantity',4,'quantity',2,
   'unitPriceCents',250,'grossCents',500,'discountCents',150,'netCents',350))),
 'revised',jsonb_build_object('subtotalCents',6000,'discountCents',1800,'taxCents',320,'totalCents',4520,'balanceDueCents',2435),
 'taxSnapshot',jsonb_set(b.tax_snapshot,'{lines}',t.remaining),'revisedTaxLines',t.remaining,
 'authorizationReason','Synthetic partial removal','displayedSummaryHash',repeat('f',64)
 ) q from bookings b join booking_items bi on bi.booking_id=b.id and bi.inventory_item_id=pg_temp.f('chair') and bi.unit_price_cents=250
 cross join fixture_ids x cross join lateral (
  select jsonb_agg(case when z->>'id'='rental_amendment:fixture:'||pg_temp.f('chair')::text
   then z||jsonb_build_object('amountCents',350,'discountCents',150) else z end) remaining
  from jsonb_array_elements(b.tax_snapshot->'lines') z
 ) t where b.id=pg_temp.f('booking');
create temporary table partial_ids as
 select * from create_preserved_package_removal_proposal(pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('actor'),
  'jira136-partial-fixture',(select q->>'baseRevision' from partial_quote),(select q from partial_quote),repeat('b',64));
insert into booking_amendment_acceptances(business_id,amendment_id,revision_id,booking_id,actor_user_id,customer_id,
 acceptance_method,acceptance_reason,agreement_fingerprint,displayed_summary_hash,expires_at,method_details)
 select pg_temp.f('business'),x.amendment_id,x.revision_id,pg_temp.f('booking'),pg_temp.f('actor'),pg_temp.f('customer'),
 'staff_recorded','Synthetic consent evidence',encode(digest(convert_to(r.proposal_fingerprint||':'||repeat('f',64),'utf8'),'sha256'),'hex'),
 repeat('f',64),now()+interval '10 minutes','{"customerAcceptanceRecorded":true}'::jsonb
 from partial_ids x join booking_amendment_revisions r on r.id=x.revision_id;
do $$
declare x record;
begin
 select * into strict x from partial_ids;
 perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
 if not exists(select 1 from bookings where id=pg_temp.f('booking') and total_cents=4520 and balance_due_cents=2435 and amount_paid_cents=2085)
  or not exists(select 1 from booking_items where booking_id=pg_temp.f('booking') and inventory_item_id=pg_temp.f('chair') and unit_price_cents=250 and quantity=2)
  or (select sum(quantity) from booking_inventory_reservations where booking_id=pg_temp.f('booking') and resource_inventory_item_id=pg_temp.f('chair'))<>18
 then raise exception 'Partial removal reconciliation failed'; end if;
end $$;
rollback;
\endif
