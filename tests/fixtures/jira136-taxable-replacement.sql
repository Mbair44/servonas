-- Disposable database only. The seed commits to this disposable clone.
\set prepare_only true
\set draft_invoice true
\set standalone true
\ir jira136-full-schema.sql
set search_path=public,extensions;
set request.jwt.claim.role='service_role';
select commit_preserved_package_amendment((md5('jira136-full:business')::uuid),(md5('jira136-full:booking')::uuid),amendment_id,revision_id) from fixture_ids;
begin;
create or replace function pg_temp.f(text) returns uuid language sql immutable as $$select md5('jira136-full:'||$1)::uuid$$;
create temporary table mixed_quote as
select jsonb_build_object(
 'baseRevision',b.updated_at,
 'original',jsonb_build_object('subtotalCents',7500,'discountCents',2250,'taxCents',436,'totalCents',5686,'paidCents',0,'refundedCents',0),
 'plan',jsonb_build_object('grossCents',1000,'discountCents',300,'removedTaxCents',58,'lines',jsonb_build_array(
  jsonb_build_object('inventoryItemId',pg_temp.f('table'),'bookingItemId',bi.id,'sourceAmendmentId',x.amendment_id,
   'taxLineId','rental_amendment:fixture:'||pg_temp.f('table')::text,'beforeQuantity',1,'quantity',1,
   'unitPriceCents',1000,'grossCents',1000,'discountCents',300,'netCents',700,'removedTaxCents',58))),
 'revised',jsonb_build_object('subtotalCents',6750,'discountCents',2025,'taxCents',393,'totalCents',5118,'balanceDueCents',5118),
 'addition',jsonb_build_object(
  'original',jsonb_build_object('subtotalCents',7500,'taxCents',436,'totalCents',5686,'paidCents',0),
  'plan',jsonb_build_object('grossCents',250,'discountCents',75,'netCents',175,'lines',jsonb_build_array(
   jsonb_build_object('inventoryItemId',pg_temp.f('chair'),'quantity',1,'unitPriceCents',250,'grossCents',250,'discountCents',75,'netCents',175))),
  'revised',jsonb_build_object('additionalTaxCents',15),
  'deltaTaxLines',jsonb_build_array(jsonb_build_object('id','rental_amendment:replacement:'||pg_temp.f('chair')::text,
    'amountCents',175,'discountCents',75,'taxCents',15,'taxable',true,'taxableBasisCents',175)),
  'taxEvidence',jsonb_build_object('defaultCode',null,'connectedAccountId',null,'categories','[]'::jsonb),
  'priceEvidence',jsonb_build_object('settings','{}'::jsonb,'items',jsonb_build_array(
   jsonb_build_object('id',pg_temp.f('chair'),'datePrice',resolve_rental_date_price(pg_temp.f('business'),pg_temp.f('chair'),'2035-12-25'),'configuration','{}'::jsonb))),
  'inventoryDemand',jsonb_build_array(jsonb_build_object('resourceInventoryItemId',pg_temp.f('table'),'quantity',3),
   jsonb_build_object('resourceInventoryItemId',pg_temp.f('chair'),'quantity',7))),
 'taxSnapshot',jsonb_set(b.tax_snapshot,'{lines}',t.lines||jsonb_build_array(jsonb_build_object(
    'id','rental_amendment:replacement:'||pg_temp.f('chair')::text,'amountCents',175,'discountCents',75,'taxCents',15,'taxable',true,'taxableBasisCents',175))),
 'revisedTaxLines',t.lines||jsonb_build_array(jsonb_build_object(
    'id','rental_amendment:replacement:'||pg_temp.f('chair')::text,'amountCents',175,'discountCents',75,'taxCents',15,'taxable',true,'taxableBasisCents',175)),
 'authorizationReason','Synthetic replacement','discountBasisPoints',3000,'displayedSummaryHash',repeat('c',64)
 ) q from bookings b join booking_items bi on bi.booking_id=b.id and bi.inventory_item_id=pg_temp.f('table') and bi.unit_price_cents=1000
 cross join fixture_ids x cross join lateral (
  select jsonb_agg(z) lines from jsonb_array_elements(b.tax_snapshot->'lines') z
  where z->>'id'<>('rental_amendment:fixture:'||pg_temp.f('table')::text)
 ) t where b.id=pg_temp.f('booking');
create temporary table mixed_ids as select * from create_preserved_package_removal_proposal(
 pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('actor'),'jira136-mixed-replacement',
 (select q->>'baseRevision' from mixed_quote),(select q from mixed_quote),repeat('c',64));
insert into booking_amendment_acceptances(business_id,amendment_id,revision_id,booking_id,actor_user_id,customer_id,
 acceptance_method,acceptance_reason,agreement_fingerprint,displayed_summary_hash,expires_at,method_details)
 select pg_temp.f('business'),x.amendment_id,x.revision_id,pg_temp.f('booking'),pg_temp.f('actor'),pg_temp.f('customer'),
 'staff_recorded','Synthetic consent',encode(digest(convert_to(r.proposal_fingerprint||':'||repeat('c',64),'utf8'),'sha256'),'hex'),
 repeat('c',64),now()+interval '10 minutes','{"customerAcceptanceRecorded":true}'::jsonb
 from mixed_ids x join booking_amendment_revisions r on r.id=x.revision_id;
do $$declare x record; begin
 select * into strict x from mixed_ids;
 begin
  perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
  raise exception using errcode='ZX001',message='rollback injection';
 exception when sqlstate 'ZX001' then null; end;
 if (select total_cents from bookings where id=pg_temp.f('booking'))<>5686 then raise exception 'Rollback failed'; end if;
 perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
 perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
 if not exists(select 1 from bookings where id=pg_temp.f('booking') and total_cents=5118 and tax_cents=393 and balance_due_cents=5118)
  or not exists(select 1 from invoices where id=pg_temp.f('invoice') and grand_total_cents=5118 and tax_total_cents=393)
  or (select sum(quantity) from booking_inventory_reservations where booking_id=pg_temp.f('booking') and resource_inventory_item_id=pg_temp.f('chair'))<>7
  or (select sum(quantity) from booking_inventory_reservations where booking_id=pg_temp.f('booking') and resource_inventory_item_id=pg_temp.f('table'))<>2
 then raise exception 'Taxable replacement reconciliation failed'; end if;
end $$;
rollback;
