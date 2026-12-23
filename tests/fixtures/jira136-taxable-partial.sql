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
create temporary table partial_tax_quote as
select jsonb_build_object(
 'baseRevision',b.updated_at,
 'original',jsonb_build_object('subtotalCents',7500,'discountCents',2250,'taxCents',436,'totalCents',5686,'paidCents',0,'refundedCents',0),
 'plan',jsonb_build_object('grossCents',500,'discountCents',150,'removedTaxCents',29,'lines',jsonb_build_array(
  jsonb_build_object('inventoryItemId',pg_temp.f('chair'),'bookingItemId',bi.id,'sourceAmendmentId',x.amendment_id,
   'taxLineId','rental_amendment:fixture:'||pg_temp.f('chair')::text,'beforeQuantity',4,'quantity',2,
   'unitPriceCents',250,'grossCents',500,'discountCents',150,'netCents',350,'removedTaxCents',29))),
 'revised',jsonb_build_object('subtotalCents',7000,'discountCents',2100,'taxCents',407,'totalCents',5307,'balanceDueCents',5307),
 'taxSnapshot',jsonb_set(b.tax_snapshot,'{lines}',t.lines),'revisedTaxLines',t.lines,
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
insert into booking_amendment_acceptances(business_id,amendment_id,revision_id,booking_id,actor_user_id,customer_id,
 acceptance_method,acceptance_reason,agreement_fingerprint,displayed_summary_hash,expires_at,method_details)
 select pg_temp.f('business'),x.amendment_id,x.revision_id,pg_temp.f('booking'),pg_temp.f('actor'),pg_temp.f('customer'),
 'staff_recorded','Synthetic consent',encode(digest(convert_to(r.proposal_fingerprint||':'||repeat('a',64),'utf8'),'sha256'),'hex'),
 repeat('a',64),now()+interval '10 minutes','{"customerAcceptanceRecorded":true}'::jsonb
 from partial_tax_ids x join booking_amendment_revisions r on r.id=x.revision_id;
do $$declare x record; begin
 select * into strict x from partial_tax_ids;
 perform commit_preserved_package_removal(pg_temp.f('business'),pg_temp.f('booking'),x.amendment_id,x.revision_id);
 if not exists(select 1 from bookings where id=pg_temp.f('booking') and total_cents=5307 and tax_cents=407)
  or not exists(select 1 from invoices where id=pg_temp.f('invoice') and grand_total_cents=5307 and tax_total_cents=407)
  or not exists(select 1 from invoice_line_items where invoice_id=pg_temp.f('invoice') and name_snapshot='Chair' and quantity=2 and tax_amount_cents=29)
 then raise exception 'Partial taxable invoice reconciliation failed'; end if;
end $$;
rollback;
