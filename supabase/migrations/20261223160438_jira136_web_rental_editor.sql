-- Service-only removal of independently priced, non-taxable amendment lines.
begin;
create or replace function public.create_preserved_package_removal_proposal(
 p_business uuid,p_booking uuid,p_actor uuid,p_key text,p_base text,p_quote jsonb,p_fingerprint text
) returns table(amendment_id uuid,revision_id uuid)
language plpgsql security definer set search_path=public,extensions as $$
declare b public.bookings; a public.booking_amendments; r public.booking_amendment_revisions;
begin
 if auth.role() is distinct from 'service_role' or p_actor is null then
  raise exception 'Trusted administrator backend required' using errcode='42501'; end if;
 if not exists(select 1 from public.business_members m join auth.users u on u.id=m.user_id
  where m.business_id=p_business and m.user_id=p_actor and m.role in ('owner','admin')
   and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())) then
  raise exception 'Authorized administrator required' using errcode='42501'; end if;
 if p_key is null or length(p_key) not between 8 and 160 or p_fingerprint !~ '^[0-9a-f]{64}$'
  or jsonb_typeof(p_quote->'plan'->'lines') is distinct from 'array'
  or jsonb_array_length(p_quote->'plan'->'lines')=0 then
  raise exception 'Invalid server quote' using errcode='22023'; end if;
 perform public.lock_booking_financial_operations(p_business,p_booking);
 select * into strict b from public.bookings where business_id=p_business and id=p_booking;
 if b.updated_at is distinct from p_base::timestamptz or b.status<>'confirmed' then
  raise exception 'Booking changed; refresh preview' using errcode='40001'; end if;
 select * into a from public.booking_amendments where business_id=p_business and booking_id=p_booking and idempotency_key=p_key for update;
 if found then
  if a.amendment_type<>'proposal' or a.proposal_fingerprint is distinct from p_fingerprint then
   raise exception 'Request key reused with different quote' using errcode='23505'; end if;
 else
  insert into public.booking_amendments(business_id,booking_id,amendment_type,requested_items,pricing_snapshot,
   old_totals,new_totals,required_payment_cents,status,idempotency_key,expires_at,base_booking_revision,
   pricing_mode,actor_user_id,proposal_payload,proposal_fingerprint,fingerprint_version,preview_expires_at,acceptance_expires_at)
  values(p_business,p_booking,'proposal',p_quote#>'{plan,lines}',p_quote,
   p_quote->'original',p_quote->'revised',0,'proposal_only',p_key,now()+interval '15 minutes',p_base,
   'custom',p_actor,jsonb_build_object('kind','preserved_package_remove','fingerprint',p_fingerprint,'displayedSummaryHash',p_quote->>'displayedSummaryHash'),
   p_fingerprint,'proposal-v1',now()+interval '15 minutes',now()+interval '15 minutes') returning * into a;
 end if;
 r:=public.create_booking_amendment_revision(p_business,a.id,p_booking,p_base,'custom',
   jsonb_build_object('kind','preserved_package_remove','fingerprint',p_fingerprint,
     'displayedSummaryHash',p_quote->>'displayedSummaryHash'),p_key);
 if r.status='draft' then r:=public.transition_booking_amendment_revision(p_business,r.id,'draft','previewed'); end if;
 if r.status='previewed' then r:=public.transition_booking_amendment_revision(p_business,r.id,'previewed','awaiting_acceptance'); end if;
 perform public.persist_booking_amendment_financial_snapshot(p_business,a.id,r.id,p_booking,
  '{}'::jsonb,p_quote->'plan',
  (p_quote->'original')||jsonb_build_object('total_cents',p_quote#>'{original,totalCents}'),
  p_quote->'revised',p_quote->'taxSnapshot',p_fingerprint);
 return query select a.id,r.id;
end $$;

create or replace function public.commit_preserved_package_removal(
 p_business uuid,p_booking uuid,p_amendment uuid,p_revision uuid
) returns jsonb language plpgsql security definer set search_path=public,extensions as $$
declare b public.bookings; a public.booking_amendments; r public.booking_amendment_revisions;
 s public.booking_amendment_financial_snapshots; bundle public.booking_bundle_selections;
 q jsonb; line jsonb; resource record; item public.inventory_items; item_id uuid;
 buf integer; adjustment_id uuid; old_paid bigint; new_total bigint; new_balance bigint;
 new_subtotal bigint; new_discount bigint; new_tax bigint; old_tax bigint; old_discount bigint;
 old_items jsonb; direct_lines jsonb; all_lines jsonb; entry jsonb; equipment text;
 cfg jsonb; price_row jsonb; key_value record; price_date date;
 gross_paid bigint; refunded bigint; inv public.invoices; invoice_count integer;
 tax_line jsonb; tax_cfg jsonb; category_row jsonb; line_tax bigint; line_net bigint; line_discount bigint;
 invoice_sub bigint; invoice_discount bigint; invoice_tax bigint; invoice_total bigint; invoice_fees bigint;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Trusted backend required' using errcode='42501'; end if;
 perform public.lock_booking_financial_operations(p_business,p_booking);
 select * into strict b from public.bookings where business_id=p_business and id=p_booking;
 select * into strict r from public.booking_amendment_revisions where business_id=p_business and booking_id=p_booking
  and amendment_id=p_amendment and id=p_revision for update;
 select * into strict a from public.booking_amendments where business_id=p_business and booking_id=p_booking and id=p_amendment for update;
 if a.actor_user_id is null or not exists(select 1 from public.business_members m
  join auth.users u on u.id=m.user_id and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
  where m.business_id=p_business and m.user_id=a.actor_user_id and m.role in ('owner','admin')) then
  raise exception 'Authorized administrator required' using errcode='42501'; end if;
 if r.status='committed' then return jsonb_build_object('committed',true,'revisionId',r.id,'idempotent',true); end if;
 if r.status not in ('awaiting_acceptance','ready_to_commit') or r.preview_expires_at<=now() or a.proposal_payload->>'kind' is distinct from 'preserved_package_remove'
  or b.updated_at is distinct from r.base_booking_revision::timestamptz or b.status<>'confirmed' then
  raise exception 'Booking or amendment changed; refresh preview' using errcode='40001'; end if;
 if not exists(select 1 from public.booking_amendment_acceptances x where x.business_id=p_business and x.revision_id=r.id
  and x.displayed_summary_hash=a.proposal_payload->>'displayedSummaryHash'
  and x.acceptance_method='staff_recorded' and x.customer_id=b.customer_id
  and nullif(trim(x.acceptance_reason),'') is not null and x.method_details->>'customerAcceptanceRecorded'='true'
  and exists(select 1 from public.business_members m where m.business_id=p_business and m.user_id=x.actor_user_id
   and m.role in ('owner','admin'))
  and x.expires_at>now() and x.invalidated_at is null
  and x.agreement_fingerprint=encode(digest(convert_to(r.proposal_fingerprint||':'||x.displayed_summary_hash,'utf8'),'sha256'),'hex')) then
  raise exception 'Valid acceptance required' using errcode='42501'; end if;
 if r.status='awaiting_acceptance' then
  insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status)
   values(txid_current(),r.id,'awaiting_acceptance','ready_to_commit');
  update public.booking_amendment_revisions set status='ready_to_commit' where id=r.id;
  delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id;
  insert into public.booking_amendment_revision_events(business_id,revision_id,amendment_id,booking_id,from_status,to_status,actor_user_id)
   values(p_business,r.id,p_amendment,p_booking,'awaiting_acceptance','ready_to_commit',a.actor_user_id);
 end if;
 select * into strict s from public.booking_amendment_financial_snapshots where business_id=p_business and revision_id=r.id;
 q:=a.pricing_snapshot;
 if s.financial_fingerprint is distinct from a.proposal_fingerprint or s.tax_snapshot is distinct from q->'taxSnapshot'
  or (q#>>'{original,totalCents}')::bigint is distinct from b.total_cents::bigint
  or (q#>>'{original,paidCents}')::bigint is distinct from coalesce(b.amount_paid_cents,0)::bigint
  or (q#>>'{original,refundedCents}')::bigint is distinct from coalesce(b.refunded_cents,0)::bigint
  or (q#>>'{original,subtotalCents}')::bigint is distinct from b.subtotal_cents::bigint
  or (q#>>'{original,taxCents}')::bigint is distinct from b.tax_cents::bigint then
  raise exception 'Financial evidence changed' using errcode='40001'; end if;
 select * into strict bundle from public.booking_bundle_selections where business_id=p_business and booking_id=p_booking for update;
 perform 1 from public.jobs where business_id=p_business and id=b.job_id for update;
 perform 1 from public.rental_operations where business_id=p_business and booking_id=p_booking order by id for update;
 if bundle.bundle_snapshot->>'version'='2' or exists(select 1 from public.mixed_checkout_payment_state where business_id=p_business and booking_id=p_booking)
  or not exists(select 1 from public.jobs where business_id=p_business and id=b.job_id and status='scheduled' and not is_deleted)
  or exists(select 1 from public.rental_operations where business_id=p_business and booking_id=p_booking and status not in ('scheduled','pending'))
  or exists(select 1 from public.rental_return_holds where business_id=p_business and booking_id=p_booking)
  then
  raise exception 'Operational or invoice review required' using errcode='55000'; end if;
 -- Only a single unpaid draft invoice is mutable. Issued invoices require
 -- the established financial adjustment workflow and explicit review.
 select count(*) into invoice_count from public.invoices where business_id=p_business and job_id=b.job_id and not is_deleted;
 if invoice_count>0 then raise exception 'Invoice removal requires review' using errcode='55000'; end if;
 if b.payment_reconciliation_status='reconciliation_required'
  or exists(select 1 from public.p0_booking_checkout_claims where business_id=p_business and booking_id=p_booking and status='active')
  or exists(select 1 from public.rental_deposit_checkout_attempts where business_id=p_business and booking_id=p_booking and retired_at is null)
  or exists(select 1 from public.payments where business_id=p_business and (booking_id=p_booking or job_id=b.job_id)
    and status in ('pending','processing','requires_action'))
  or exists(select 1 from public.payment_attempts t join public.payments p on p.id=t.payment_id and p.business_id=t.business_id
    where p.business_id=p_business and (p.booking_id=p_booking or p.job_id=b.job_id)
     and t.status not in ('succeeded','failed','canceled'))
  or exists(select 1 from public.completed_job_payment_operations where business_id=p_business and job_id=b.job_id
    and status in ('ready','provider_pending','quarantined'))
  or (b.stripe_checkout_session_id is not null and not exists(select 1 from public.payments where business_id=p_business
    and (booking_id=p_booking or job_id=b.job_id) and status='succeeded' and provider_checkout_session_id=b.stripe_checkout_session_id)) then
  raise exception 'Payment reconciliation required' using errcode='55000'; end if;
 perform 1 from public.payments where business_id=p_business and (booking_id=p_booking or job_id=b.job_id) for update;
 select coalesce(sum(amount_cents),0),coalesce(sum(refunded_amount_cents),0) into gross_paid,refunded
  from public.payments where business_id=p_business and (booking_id=p_booking or job_id=b.job_id)
   and status in ('succeeded','partially_refunded','refunded');
 if gross_paid is distinct from coalesce(b.amount_paid_cents,0)::bigint
  or refunded is distinct from coalesce(b.refunded_cents,0)::bigint or refunded<>0
  or coalesce(b.balance_due_cents,0)<>greatest(0,b.total_cents-gross_paid+refunded)
  or exists(select 1 from public.payment_refunds f join public.payments p on p.id=f.payment_id and p.business_id=f.business_id
   where f.business_id=p_business and (p.booking_id=p_booking or p.job_id=b.job_id) and f.status='pending')
  or exists(select 1 from public.booking_amendment_refund_intents where business_id=p_business and booking_id=p_booking
   and status in ('pending','processing','unknown')) then
  raise exception 'Payment ledger requires reconciliation' using errcode='40001'; end if;
 -- Removals are limited to separately priced, non-taxable lines created by
 -- the existing package amendment service. Never remove package contents.
 old_discount:=(q#>>'{original,discountCents}')::bigint;
 new_subtotal:=b.subtotal_cents; new_discount:=old_discount;
 new_tax:=b.tax_cents; new_total:=b.total_cents;
 direct_lines:=coalesce(bundle.selection_snapshot->'direct','[]'::jsonb);
 all_lines:=coalesce(bundle.selection_snapshot->'items','[]'::jsonb);
 old_items:=coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from public.booking_items x where x.booking_id=p_booking),'[]'::jsonb);
 if jsonb_typeof(q#>'{plan,lines}') is distinct from 'array' or jsonb_array_length(q#>'{plan,lines}')=0
  or old_discount is distinct from coalesce(b.assisted_pricing_snapshot#>>'{rentalAmendmentCurrent,discountCents}',b.assisted_pricing_snapshot->>'discountCents')::bigint
  or coalesce(q->>'authorizationReason','')='' then
  raise exception 'Removal evidence required' using errcode='23514'; end if;
 for line in select value from jsonb_array_elements(q#>'{plan,lines}') loop
  if (line->>'quantity')::integer<1 or (line->>'quantity')::integer>(line->>'beforeQuantity')::integer then
   raise exception 'Invalid removal quantity' using errcode='23514'; end if;
  select * into strict item from public.inventory_items where business_id=p_business and id=(line->>'inventoryItemId')::uuid;
  if not exists(select 1 from public.booking_items bi where bi.id=(line->>'bookingItemId')::uuid
    and bi.booking_id=p_booking and bi.inventory_item_id=item.id
    and bi.quantity=(line->>'beforeQuantity')::integer and bi.unit_price_cents=(line->>'unitPriceCents')::integer for update)
   or (select count(*) from public.booking_items bi where bi.booking_id=p_booking and bi.inventory_item_id=item.id
    and bi.quantity=(line->>'beforeQuantity')::integer and bi.unit_price_cents=(line->>'unitPriceCents')::integer)<>1 then
   raise exception 'Standalone item changed or is ambiguous' using errcode='40001'; end if;
  if not exists(select 1 from public.booking_amendments a0 join public.booking_amendment_revisions r0
    on r0.amendment_id=a0.id and r0.business_id=a0.business_id and r0.status='committed'
    where a0.business_id=p_business and a0.booking_id=p_booking and a0.id=(line->>'sourceAmendmentId')::uuid
     and a0.proposal_payload->>'kind'='preserved_package_add'
     and exists(select 1 from jsonb_array_elements(a0.pricing_snapshot#>'{plan,lines}') z
      where z->>'inventoryItemId'=item.id::text and z->>'unitPriceCents'=line->>'unitPriceCents')
     and exists(select 1 from jsonb_array_elements(a0.pricing_snapshot->'deltaTaxLines') z
      where z->>'id'=line->>'taxLineId' and z->>'taxable'='false' and z->>'taxCents'='0')) then
   raise exception 'Only verified non-taxable standalone additions can be removed' using errcode='55000'; end if;
  if (select count(*) from jsonb_array_elements(direct_lines) z where z->>'inventoryItemId'=item.id::text
    and z->>'unitPriceCents'=line->>'unitPriceCents' and z->>'quantity'=line->>'beforeQuantity')<>1
   or (select count(*) from jsonb_array_elements(all_lines) z where z->>'inventoryItemId'=item.id::text)<>1 then
   raise exception 'Package selection requires review' using errcode='55000'; end if;
  select value into strict tax_line from jsonb_array_elements(b.tax_snapshot->'lines')
   where value->>'id'=line->>'taxLineId';
  if tax_line->>'taxable' is distinct from 'false' or tax_line->>'taxCents' is distinct from '0'
   or (tax_line->>'amountCents')::bigint+(tax_line->>'discountCents')::bigint
     <> (line->>'beforeQuantity')::bigint*(line->>'unitPriceCents')::bigint
   or (line->>'grossCents')::bigint<>(line->>'quantity')::bigint*(line->>'unitPriceCents')::bigint
   or (line->>'discountCents')::bigint<>round((tax_line->>'discountCents')::numeric*
      (line->>'quantity')::numeric/(line->>'beforeQuantity')::numeric)
   or (line->>'netCents')::bigint<>(line->>'grossCents')::bigint-(line->>'discountCents')::bigint then
   raise exception 'Historical line amounts do not reconcile' using errcode='23514'; end if;
  if not exists(select 1 from public.booking_bundle_item_allocations where business_id=p_business
    and booking_id=p_booking and booking_item_id=(line->>'bookingItemId')::uuid
    and quantity=(line->>'beforeQuantity')::integer
    and allocated_rental_revenue_cents=(line->>'beforeQuantity')::bigint*(line->>'unitPriceCents')::bigint) then
   raise exception 'Standalone allocation requires review' using errcode='55000'; end if;
  -- Releasing a reservation cannot increase capacity demand. Lock the same
  -- resource keys used by booking and amendment reservations before release.
  for resource in select resource_inventory_item_id resource_id from public.booking_inventory_reservations
   where business_id=p_business and booking_id=p_booking and booking_item_id=(line->>'bookingItemId')::uuid
   order by resource_inventory_item_id loop
   perform pg_advisory_xact_lock(hashtextextended(resource.resource_id::text,0));
  end loop;
  if not exists(select 1 from public.booking_inventory_reservations where business_id=p_business
   and booking_id=p_booking and booking_item_id=(line->>'bookingItemId')::uuid)
   or exists(select 1 from public.booking_inventory_reservations where business_id=p_business
    and booking_id=p_booking and booking_item_id=(line->>'bookingItemId')::uuid
    and mod(quantity,(line->>'beforeQuantity')::integer)<>0) then
   raise exception 'Reservation allocation requires review' using errcode='55000'; end if;
  if (line->>'quantity')::integer=(line->>'beforeQuantity')::integer then
   delete from public.booking_items where id=(line->>'bookingItemId')::uuid and booking_id=p_booking;
  else
   update public.booking_inventory_reservations set quantity=quantity-quantity/(line->>'beforeQuantity')::integer*(line->>'quantity')::integer,
     revenue_allocation_weight=(quantity-quantity/(line->>'beforeQuantity')::integer*(line->>'quantity')::integer)::numeric
    where business_id=p_business and booking_id=p_booking and booking_item_id=(line->>'bookingItemId')::uuid;
   update public.booking_bundle_item_allocations set quantity=quantity-(line->>'quantity')::integer,
    allocated_rental_revenue_cents=allocated_rental_revenue_cents-(line->>'grossCents')::integer,
    list_price_cents=list_price_cents-(line->>'grossCents')::integer
    where business_id=p_business and booking_id=p_booking and booking_item_id=(line->>'bookingItemId')::uuid;
   update public.booking_items set quantity=quantity-(line->>'quantity')::integer
    where id=(line->>'bookingItemId')::uuid and booking_id=p_booking;
  end if;
  select coalesce(jsonb_agg(case when z->>'inventoryItemId'=item.id::text then
    jsonb_set(z,'{quantity}',to_jsonb((z->>'quantity')::integer-(line->>'quantity')::integer)) else z end),'[]'::jsonb)
   into direct_lines from jsonb_array_elements(direct_lines) z
   where not(z->>'inventoryItemId'=item.id::text and (z->>'quantity')::integer=(line->>'quantity')::integer);
  select coalesce(jsonb_agg(case when z->>'inventoryItemId'=item.id::text then
    jsonb_set(z,'{quantity}',to_jsonb((z->>'quantity')::integer-(line->>'quantity')::integer)) else z end),'[]'::jsonb)
   into all_lines from jsonb_array_elements(all_lines) z
   where not(z->>'inventoryItemId'=item.id::text and (z->>'quantity')::integer=(line->>'quantity')::integer);
  new_subtotal:=new_subtotal-(line->>'grossCents')::bigint;
  new_discount:=new_discount-(line->>'discountCents')::bigint;
  new_total:=new_total-(line->>'netCents')::bigint;
 end loop;
 if new_total<coalesce(b.amount_paid_cents,0) or new_subtotal<0 or new_discount<0
  or new_total<>new_subtotal-new_discount+coalesce(b.delivery_fee_cents,0)+new_tax
  or new_subtotal is distinct from (q#>>'{revised,subtotalCents}')::bigint
  or new_discount is distinct from (q#>>'{revised,discountCents}')::bigint
  or new_tax is distinct from (q#>>'{revised,taxCents}')::bigint
  or new_total is distinct from (q#>>'{revised,totalCents}')::bigint
  or new_total-coalesce(b.amount_paid_cents,0) is distinct from (q#>>'{revised,balanceDueCents}')::bigint
  or s.tax_snapshot->'lines' is distinct from q#>'{revisedTaxLines}'
  then raise exception 'Removal financial reconciliation required' using errcode='23514'; end if;
 new_balance:=new_total-coalesce(b.amount_paid_cents,0);
 update public.booking_bundle_selections set selection_snapshot=jsonb_set(jsonb_set(selection_snapshot,'{direct}',direct_lines),'{items}',all_lines),
  rental_subtotal_cents=new_subtotal,addon_cents=addon_cents-(b.subtotal_cents-new_subtotal) where id=bundle.id;
 perform set_config('servonas.amendment_commit_derived','true',true);
 perform set_config('servonas.ticket39_revision_id',p_revision::text,true);
 update public.bookings set subtotal_cents=new_subtotal,discount_cents=new_discount,tax_cents=new_tax,total_cents=new_total,
  balance_due_cents=new_balance,tax_snapshot=s.tax_snapshot,final_payment_authorized_at=null,
  final_payment_authorization_source=null,final_payment_authorization_version=null,balance_charge_scheduled_for=null,
  assisted_pricing_snapshot=coalesce(assisted_pricing_snapshot,'{}'::jsonb)||jsonb_build_object(
   'rentalAmendmentCurrent',jsonb_build_object('subtotalCents',new_subtotal,'discountCents',new_discount,
    'taxCents',new_tax,'totalCents',new_total,'taxSnapshot',s.tax_snapshot,'revisionId',p_revision)),updated_at=now()
  where business_id=p_business and id=p_booking;
 update public.jobs set subtotal=(new_subtotal+coalesce(b.delivery_fee_cents,0))/100.0,tax_amount=new_tax/100.0,
  discount_amount=new_discount/100.0,payment_status=case when new_balance=0 then 'paid' when b.amount_paid_cents>0 then 'partially_paid' else 'unpaid' end,
  updated_at=now() where business_id=p_business and id=b.job_id;
 select string_agg(format('%s × %s',name,quantity),', ' order by name) into equipment from (
  select coalesce(i.name,bi.item_name_snapshot,'Rental item') name,sum(bi.quantity) quantity
  from public.booking_items bi left join public.inventory_items i on i.id=bi.inventory_item_id and i.business_id=p_business
  where bi.booking_id=p_booking group by coalesce(i.name,bi.item_name_snapshot,'Rental item')) x;
 update public.rental_operations set equipment_summary=equipment,updated_at=now()
  where business_id=p_business and booking_id=p_booking and status='scheduled';
 insert into public.booking_amendment_financial_adjustments(business_id,amendment_id,revision_id,booking_id,
  setup_principal_adjustment_cents,minimum_adjustment_cents,discount_adjustment_cents,tax_adjustment_cents,
  outstanding_adjustment_cents,additional_amount_due_cents,collected_overpayment_cents,tax_reconciliation_status,adjustment_snapshot)
 values(p_business,p_amendment,p_revision,p_booking,0,0,new_discount-old_discount,0,new_balance-b.balance_due_cents,0,0,'verified',
  jsonb_build_object('kind','preserved_package_remove','removedItems',q#>'{plan,lines}','collectionAuthorizationCleared',true))
 returning id into adjustment_id;
 insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,old_values,new_values,resulting_total_cents,resulting_balance_due_cents)
 values(p_booking,p_business,'staff','rental_items_amended',jsonb_build_object('items',old_items,'financial',q->'original'),
  jsonb_build_object('revisionId',p_revision,'actorId',a.actor_user_id,'removed',q->'plan','financial',q->'revised',
   'previousCollectionAuthorization',jsonb_build_object('authorizedAt',b.final_payment_authorized_at,
    'scheduledFor',b.balance_charge_scheduled_for,'source',b.final_payment_authorization_source,
    'version',b.final_payment_authorization_version,'balanceCents',b.balance_due_cents)),new_total,new_balance);
 insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status)
 values(txid_current(),r.id,'ready_to_commit','committing');
 update public.booking_amendment_revisions set status='committing' where id=r.id;
 delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id;
 insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status)
 values(txid_current(),r.id,'committing','committed');
 update public.booking_amendment_revisions set status='committed' where id=r.id;
 delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id;
 insert into public.booking_amendment_revision_events(business_id,revision_id,amendment_id,booking_id,from_status,to_status,actor_user_id)
 values(p_business,r.id,p_amendment,p_booking,'ready_to_commit','committed',a.actor_user_id);
 return jsonb_build_object('committed',true,'revisionId',r.id,'adjustmentId',adjustment_id,'idempotent',false);
end $$;


revoke all on function public.create_preserved_package_removal_proposal(uuid,uuid,uuid,text,text,jsonb,text) from public,anon,authenticated;
revoke all on function public.commit_preserved_package_removal(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.create_preserved_package_removal_proposal(uuid,uuid,uuid,text,text,jsonb,text) to service_role;
grant execute on function public.commit_preserved_package_removal(uuid,uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
