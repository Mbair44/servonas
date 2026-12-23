-- Original independently priced taxable standalone removal in a disposable clone.
\set prepare_only true
\set standalone true
\ir jira136-full-schema.sql
set search_path=public,extensions;
set request.jwt.claim.role='service_role';
select commit_preserved_package_amendment((md5('jira136-full:business')::uuid),(md5('jira136-full:booking')::uuid),amendment_id,revision_id) from fixture_ids;
begin;
create or replace function pg_temp.f(text) returns uuid language sql immutable as $$select md5('jira136-full:'||$1)::uuid$$;
create temporary table original_quote as select jsonb_build_object(
 'baseRevision',b.updated_at,
 'original',jsonb_build_object('subtotalCents',7500,'discountCents',2250,'taxCents',436,'totalCents',5686,'paidCents',2085,'refundedCents',0),
 'plan',jsonb_build_object('grossCents',4500,'discountCents',1350,'removedTaxCents',240,'lines',jsonb_build_array(
  jsonb_build_object('inventoryItemId',pg_temp.f('table'),'bookingItemId',pg_temp.f('oldtable'),
   'sourceAmendmentId',null,'taxLineId',pg_temp.f('table'),'beforeQuantity',2,'quantity',2,
   'unitPriceCents',2250,'grossCents',4500,'discountCents',1350,'netCents',3150,'removedTaxCents',240))),
 'revised',jsonb_build_object('subtotalCents',3000,'discountCents',900,'taxCents',196,'totalCents',2296,'balanceDueCents',211),
 'taxSnapshot',jsonb_set(b.tax_snapshot,'{lines}',t.lines),'revisedTaxLines',t.lines,
 'authorizationReason','Synthetic original removal','displayedSummaryHash',repeat('d',64)) q
 from bookings b cross join lateral (
  select jsonb_agg(z) lines from jsonb_array_elements(b.tax_snapshot->'lines') z where z->>'id'<>pg_temp.f('table')::text
 ) t where b.id=pg_temp.f('booking');
create temporary table original_ids as select * from create_preserved_package_removal_proposal(
 pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('actor'),'jira136-original-removal',
 (select q->>'baseRevision' from original_quote),(select q from original_quote),repeat('d',64));
insert into booking_amendment_acceptances(business_id,amendment_id,revision_id,booking_id,actor_user_id,customer_id,
 acceptance_method,acceptance_reason,agreement_fingerprint,displayed_summary_hash,expires_at,method_details)
 select pg_temp.f('business'),x.amendment_id,x.revision_id,pg_temp.f('booking'),pg_temp.f('actor'),pg_temp.f('customer'),
 'staff_recorded','Synthetic consent',encode(digest(convert_to(r.proposal_fingerprint||':'||repeat('d',64),'utf8'),'sha256'),'hex'),
 repeat('d',64),now()+interval '10 minutes','{"customerAcceptanceRecorded":true}'::jsonb
 from original_ids x join booking_amendment_revisions r on r.id=x.revision_id;
do $$declare x record; begin
 select * into strict x from original_ids;
 perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
 if not exists(select 1 from bookings where id=pg_temp.f('booking') and total_cents=2296 and balance_due_cents=211 and amount_paid_cents=2085)
  or exists(select 1 from booking_items where id=pg_temp.f('oldtable'))
  or (select count(*) from payments where booking_id=pg_temp.f('booking') and status='succeeded')<>1
 then raise exception 'Original taxable standalone removal failed'; end if;
end $$;
rollback;
