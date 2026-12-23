-- Disposable database only. The seed commits to this disposable clone.
\set prepare_only true
\set draft_invoice false
\set standalone true
\ir jira136-full-schema.sql
set search_path=public,extensions;
set request.jwt.claim.role='service_role';
select commit_preserved_package_amendment((md5('jira136-full:business')::uuid),(md5('jira136-full:booking')::uuid),amendment_id,revision_id) from fixture_ids;

begin;
create or replace function pg_temp.f(text) returns uuid language sql immutable as $$select md5('jira136-full:'||$1)::uuid$$;
-- Reproduce the CSB shape. A package component and a separately added line
-- share product, quantity and unit price, but have different allocations.
update booking_items set quantity=4,unit_price_cents=250 where id=pg_temp.f('oldchair');
update booking_inventory_reservations set quantity=4 where booking_item_id=pg_temp.f('oldchair');
insert into booking_bundle_selections(business_id,booking_id,bundle_snapshot,selection_snapshot,weekday_price_cents,rental_subtotal_cents,addon_cents)
 values(pg_temp.f('business'),pg_temp.f('booking'),'{"name":"Historical package"}',
 jsonb_build_object('direct',jsonb_build_array(
  jsonb_build_object('inventoryItemId',pg_temp.f('table'),'quantity',1,'unitPriceCents',1000),
  jsonb_build_object('inventoryItemId',pg_temp.f('chair'),'quantity',4,'unitPriceCents',250)),
 'items',jsonb_build_array(jsonb_build_object('inventoryItemId',pg_temp.f('table'),'quantity',3),
  jsonb_build_object('inventoryItemId',pg_temp.f('chair'),'quantity',8))),5500,7500,2000);
insert into booking_bundle_item_allocations(business_id,booking_id,booking_item_id,inventory_item_id,quantity,
 allocated_rental_revenue_cents,list_price_cents)
 select pg_temp.f('business'),pg_temp.f('booking'),id,inventory_item_id,quantity,
  case when id=pg_temp.f('oldchair') then 900 else quantity*unit_price_cents end,quantity*unit_price_cents
 from booking_items where booking_id=pg_temp.f('booking');
-- Simulate an enabled final-payment policy with a prior unrecognized amendment.
insert into business_payment_accounts(business_id,provider_account_id,charges_enabled,onboarding_status)
 values(pg_temp.f('business'),'acct_fixture',true,'complete');
update tax_lifecycle_global_control set paused=false where singleton;
insert into tax_lifecycle_tenant_controls(business_id,activation_id,start_at,connected_account_id,enabled)
 values(pg_temp.f('business'),pg_temp.f('activation'),now()-interval '2 days','acct_fixture',true);
alter table bookings disable trigger user;
update bookings set created_at=now()-interval '1 day',
 tax_snapshot=tax_snapshot||jsonb_build_object('taxLifecycle',jsonb_build_object(
  'version',1,'recognition','final_payment','businessId',pg_temp.f('business'),
  'activationId',pg_temp.f('activation'),'startAt',now()-interval '2 days',
  'connectedAccountId','acct_fixture','calculationId','taxcalc_original','displayMode','exclusive','taxCents',320,
  'lines',(select jsonb_agg(jsonb_build_object('reference',z->>'id','amountCents',z->'amountCents','taxCents',z->'taxCents'))
   from jsonb_array_elements(tax_snapshot->'lines') z where z->>'id' in (pg_temp.f('table')::text,pg_temp.f('chair')::text))))
 where id=pg_temp.f('booking');
alter table bookings enable trigger user;
insert into booking_payment_authorizations(business_id,booking_id,customer_id,request_key,status,booking_revision,
 total_cents,paid_cents,amount_cents,currency,charge_at,expires_at,terms_version,stripe_customer_id,actor_user_id)
 select business_id,id,customer_id,'fixture-consent','requested',updated_at,total_cents,0,total_cents,'USD',
 now()+interval '1 day',now()+interval '1 day','jira136_v1','cus_fixture',pg_temp.f('actor')
 from bookings where id=pg_temp.f('booking');
create temporary table partial_tax_quote as
select jsonb_build_object(
 'baseRevision',b.updated_at,
 'original',jsonb_build_object('subtotalCents',7500,'discountCents',2250,'taxCents',436,'totalCents',5686,'paidCents',2085,'refundedCents',0),
 'plan',jsonb_build_object('grossCents',500,'discountCents',150,'removedTaxCents',29,'lines',jsonb_build_array(
  jsonb_build_object('inventoryItemId',pg_temp.f('chair'),'bookingItemId',bi.id,'sourceAmendmentId',x.amendment_id,
   'taxLineId','rental_amendment:fixture:'||pg_temp.f('chair')::text,'beforeQuantity',4,'quantity',2,
   'unitPriceCents',250,'grossCents',500,'discountCents',150,'netCents',350,'removedTaxCents',29))),
 'revised',jsonb_build_object('subtotalCents',7000,'discountCents',2100,'taxCents',407,'totalCents',5307,'balanceDueCents',3222),
 'taxSnapshot',jsonb_set(b.tax_snapshot,'{lines}',t.lines)||jsonb_build_object(
  'calculationId','taxcalc_rebased','providerMetadata',jsonb_build_object('connectedAccountId','acct_fixture','expires_at',extract(epoch from now()+interval '1 hour')::bigint),
  'taxLifecycleRebase',jsonb_build_object('version',1,'key','fixture-rebase','incorporatedRevisionIds',
   (select coalesce(jsonb_agg(id order by id),'[]'::jsonb) from booking_amendment_revisions where booking_id=pg_temp.f('booking') and status='committed')),
  'taxLifecycle',jsonb_build_object('version',1,'recognition','final_payment','businessId',pg_temp.f('business'),
   'activationId',pg_temp.f('activation'),'startAt',now()-interval '2 days','connectedAccountId','acct_fixture',
   'calculationId','taxcalc_rebased','displayMode','exclusive','taxCents',407,
   'lines',(select jsonb_agg(jsonb_build_object('reference',z->>'id','amountCents',z->'amountCents','taxCents',z->'taxCents'))
    from jsonb_array_elements(t.lines) z where z->>'taxable'='true' and (z->>'amountCents')::bigint>0))), 'revisedTaxLines',t.lines,
 'authorizationReason','Synthetic partial taxable removal','displayedSummaryHash',repeat('a',64)
 ) q from bookings b join booking_items bi on bi.booking_id=b.id and bi.inventory_item_id=pg_temp.f('chair') and bi.unit_price_cents=250 and bi.id<>pg_temp.f('oldchair')
 cross join fixture_ids x cross join lateral (
  select jsonb_agg(case when z->>'id'='rental_amendment:fixture:'||pg_temp.f('chair')::text
   then z||jsonb_build_object('amountCents',350,'discountCents',150,'taxCents',29,'taxableBasisCents',350)
   else z end) lines from jsonb_array_elements(b.tax_snapshot->'lines') z
 ) t where b.id=pg_temp.f('booking');
create temporary table partial_tax_ids as select * from create_preserved_package_removal_proposal(
 pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('actor'),'jira136-tax-partial',
 (select q->>'baseRevision' from partial_tax_quote),(select q from partial_tax_quote),repeat('a',64));
-- A second abandoned proposal may expire without affecting the booking.
create temporary table abandoned_ids as select * from create_preserved_package_removal_proposal(
 pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('actor'),'jira136-abandoned',
 (select q->>'baseRevision' from partial_tax_quote),(select q from partial_tax_quote),repeat('a',64));
alter table booking_amendment_revisions disable trigger user;
update booking_amendment_revisions set preview_expires_at=now()-interval '1 minute'
 where id in (select revision_id from abandoned_ids);
alter table booking_amendment_revisions enable trigger user;
do $$declare first_count integer; second_count integer; begin
 first_count:=expire_jira136_removal_proposals(pg_temp.f('business'),pg_temp.f('booking'));
 second_count:=expire_jira136_removal_proposals(pg_temp.f('business'),pg_temp.f('booking'));
 if first_count<>1 or second_count<>0
  or not exists(select 1 from booking_amendment_revisions where id in (select revision_id from abandoned_ids) and status='expired')
  then raise exception 'Abandoned proposal expiry failed: %, %',first_count,second_count; end if;
end $$;
create temporary table competing_ids as select * from create_preserved_package_removal_proposal(
 pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('actor'),'jira136-competing',
 (select q->>'baseRevision' from partial_tax_quote),(select q from partial_tax_quote),repeat('a',64));
insert into booking_amendment_acceptances(business_id,amendment_id,revision_id,booking_id,actor_user_id,customer_id,
 acceptance_method,acceptance_reason,agreement_fingerprint,displayed_summary_hash,expires_at,method_details)
 select pg_temp.f('business'),x.amendment_id,x.revision_id,pg_temp.f('booking'),pg_temp.f('actor'),pg_temp.f('customer'),
 'staff_recorded','Synthetic consent',encode(digest(convert_to(r.proposal_fingerprint||':'||repeat('a',64),'utf8'),'sha256'),'hex'),
 repeat('a',64),now()+interval '10 minutes','{"customerAcceptanceRecorded":true}'::jsonb
 from partial_tax_ids x join booking_amendment_revisions r on r.id=x.revision_id;
do $$declare x record; y record; q2 jsonb; lines2 jsonb; b public.bookings; begin
 select * into strict x from partial_tax_ids;
 -- Even a pending job is treated as potentially submitted to the provider.
 begin
  insert into stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,calculation_id,reference,payload,status)
   select business_id,id,'acct_fixture','booking',id,'taxcalc_original','servonas:booking:'||id,
    tax_snapshot->'taxLifecycle'||jsonb_build_object('recognizedAt',now()),'pending' from bookings where id=pg_temp.f('booking');
  begin
   perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
   raise exception 'Tax job was not blocked';
  exception when object_not_in_prerequisite_state then null; end;
  raise exception using errcode='ZX001',message='Remove simulated tax job';
 exception when sqlstate 'ZX001' then null; end;
 begin
  perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
  raise exception using errcode='ZX002',message='Rollback injection';
 exception when sqlstate 'ZX002' then null; end;
 if (select total_cents from bookings where id=pg_temp.f('booking'))<>5686 then raise exception 'Rollback failed'; end if;
 perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
 if not exists(select 1 from bookings where id=pg_temp.f('booking') and total_cents=5307 and tax_cents=407)
  or (select quantity from booking_items where id=pg_temp.f('oldchair'))<>4
 then raise exception 'Partial taxable invoice reconciliation failed'; end if;
 perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
 if exists(select 1 from stripe_tax_lifecycle_jobs where booking_id=pg_temp.f('booking')) then raise exception 'Premature recognition'; end if;
 if (select quantity from booking_items where id=pg_temp.f('oldchair'))<>4
  or (select allocated_rental_revenue_cents from booking_bundle_item_allocations where booking_item_id=pg_temp.f('oldchair'))<>900
  or (select sum(quantity) from booking_inventory_reservations where booking_id=pg_temp.f('booking') and resource_inventory_item_id=pg_temp.f('chair'))<>6
  then raise exception 'Original package or reservation changed'; end if;
 if not exists(select 1 from booking_payment_authorizations where booking_id=pg_temp.f('booking') and status='revoked')
  then raise exception 'Stale authorization was not revoked'; end if;
 -- A competing proposal based on the old revision cannot remove again.
 begin
  perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),
   (select amendment_id from competing_ids),(select revision_id from competing_ids));
  raise exception 'Stale competing proposal was accepted';
 exception when sqlstate 'PT409' then null; end;
 if (select quantity from booking_items where booking_id=pg_temp.f('booking') and inventory_item_id=pg_temp.f('chair')
   and id<>pg_temp.f('oldchair'))<>2 then raise exception 'Duplicate reduction occurred'; end if;
 -- A second partial reduction must still trace to the original standalone addition.
 select * into strict b from bookings where id=pg_temp.f('booking');
 select jsonb_agg(case when z->>'id'='rental_amendment:fixture:'||pg_temp.f('chair')::text
  then z||jsonb_build_object('amountCents',175,'discountCents',75,'taxCents',15,'taxableBasisCents',175)
  else z end order by ord) into lines2 from jsonb_array_elements(b.tax_snapshot->'lines') with ordinality a(z,ord);
 select jsonb_build_object('baseRevision',b.updated_at,
  'original',jsonb_build_object('subtotalCents',7000,'discountCents',2100,'taxCents',407,'totalCents',5307,'paidCents',2085,'refundedCents',0),
  'plan',jsonb_build_object('grossCents',250,'discountCents',75,'removedTaxCents',14,'lines',jsonb_build_array(
   jsonb_build_object('inventoryItemId',pg_temp.f('chair'),'bookingItemId',bi.id,'sourceAmendmentId',f.amendment_id,
    'taxLineId','rental_amendment:fixture:'||pg_temp.f('chair')::text,'beforeQuantity',2,'quantity',1,
    'unitPriceCents',250,'grossCents',250,'discountCents',75,'netCents',175,'removedTaxCents',14))),
  'revised',jsonb_build_object('subtotalCents',6750,'discountCents',2025,'taxCents',393,'totalCents',5118,'balanceDueCents',3033),
  'taxSnapshot',b.tax_snapshot||jsonb_build_object('lines',lines2,'calculationId','taxcalc_rebasedtwo',
   'taxLifecycleRebase',jsonb_build_object('version',1,'key','fixture-rebase-two','incorporatedRevisionIds',
     (select jsonb_agg(id order by id) from booking_amendment_revisions where booking_id=b.id and status='committed')),
   'taxLifecycle', (b.tax_snapshot->'taxLifecycle')||jsonb_build_object('calculationId','taxcalc_rebasedtwo','taxCents',393,
    'lines',(select jsonb_agg(jsonb_build_object('reference',z->>'id','amountCents',z->'amountCents','taxCents',z->'taxCents'))
      from jsonb_array_elements(lines2) z where z->>'taxable'='true' and (z->>'amountCents')::bigint>0))),
  'revisedTaxLines',lines2,'authorizationReason','Synthetic repeated reduction','displayedSummaryHash',repeat('b',64))
 into q2 from booking_items bi cross join fixture_ids f where bi.booking_id=b.id
  and bi.inventory_item_id=pg_temp.f('chair') and bi.unit_price_cents=250 and bi.quantity=2 and bi.id<>pg_temp.f('oldchair');
 select * into strict y from create_preserved_package_removal_proposal(pg_temp.f('business'),b.id,pg_temp.f('actor'),
  'jira136-tax-repeat',q2->>'baseRevision',q2,repeat('b',64));
 insert into booking_amendment_acceptances(business_id,amendment_id,revision_id,booking_id,actor_user_id,customer_id,
  acceptance_method,acceptance_reason,agreement_fingerprint,displayed_summary_hash,expires_at,method_details)
 select pg_temp.f('business'),y.amendment_id,y.revision_id,b.id,pg_temp.f('actor'),pg_temp.f('customer'),
  'staff_recorded','Synthetic consent',encode(digest(convert_to(r.proposal_fingerprint||':'||repeat('b',64),'utf8'),'sha256'),'hex'),
  repeat('b',64),now()+interval '10 minutes','{"customerAcceptanceRecorded":true}'::jsonb
 from booking_amendment_revisions r where r.id=y.revision_id;
 perform commit_preserved_package_removal(pg_temp.f('business'),b.id,y.amendment_id,y.revision_id);

 -- Settle through the local ledger and verify only the rebased calculation is queued.
 insert into payments(business_id,booking_id,job_id,provider,provider_account_id,provider_payment_intent_id,status,
  amount_cents,refunded_amount_cents,currency,idempotency_key,net_amount_cents,paid_at)
 values(pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('job'),'stripe','acct_fixture','pi_fixture_final','succeeded',
  3033,0,'USD','fixture:136:final',3033,now());
 update bookings set amount_paid_cents=5118,balance_due_cents=0 where id=pg_temp.f('booking');
 perform enqueue_final_booking_tax(pg_temp.f('business'),pg_temp.f('booking'));
 perform enqueue_final_amendment_tax(pg_temp.f('business'),pg_temp.f('booking'));
 if (select count(*) from stripe_tax_lifecycle_jobs where booking_id=pg_temp.f('booking'))<>1
  or not exists(select 1 from stripe_tax_lifecycle_jobs where booking_id=pg_temp.f('booking') and kind='booking'
   and calculation_id='taxcalc_rebasedtwo' and status='pending' and payload->>'taxCents'='393')
  then raise exception 'Final tax recognition did not use the single revised calculation'; end if;
end $$;
rollback;
