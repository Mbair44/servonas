-- Extend the existing canonical commit to standalone bookings without creating a bundle.
begin;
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
 inv_line public.invoice_line_items; remaining_tax bigint; removed_tax bigint; remaining_line jsonb;
 aq jsonb;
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
 select * into bundle from public.booking_bundle_selections where business_id=p_business and booking_id=p_booking for update;
 perform 1 from public.jobs where business_id=p_business and id=b.job_id for update;
 perform 1 from public.rental_operations where business_id=p_business and booking_id=p_booking order by id for update;
 if bundle.bundle_snapshot->>'version'='2' or exists(select 1 from public.mixed_checkout_payment_state where business_id=p_business and booking_id=p_booking)
  or not exists(select 1 from public.jobs where business_id=p_business and id=b.job_id and status='scheduled' and not is_deleted)
  or exists(select 1 from public.rental_operations where business_id=p_business and booking_id=p_booking and status not in ('scheduled','pending'))
  or exists(select 1 from public.rental_return_holds where business_id=p_business and booking_id=p_booking)
  then
  raise exception 'Operational or invoice review required' using errcode='55000'; end if;
 -- Issued invoices and paid drafts require separate financial review.
 select count(*) into invoice_count from public.invoices where business_id=p_business and job_id=b.job_id and not is_deleted;
 if invoice_count>1 then raise exception 'Multiple invoices require review' using errcode='55000'; end if;
 if invoice_count=1 then
  select * into strict inv from public.invoices where business_id=p_business and job_id=b.job_id and not is_deleted for update;
  if inv.status<>'draft' or inv.currency<>'USD' or inv.amount_paid_cents<>0 or inv.amount_refunded_cents<>0
   or coalesce(b.amount_paid_cents,0)<>0 or inv.grand_total_cents is distinct from b.total_cents::bigint
   or inv.balance_due_cents is distinct from b.balance_due_cents::bigint
   or coalesce(inv.document_discount_type,'none')<>'none' then
   raise exception 'Issued or unreconciled invoice requires review' using errcode='55000'; end if;
 end if;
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
 aq:=nullif(q->'addition','null'::jsonb);
 if aq is not null then
  if (aq#>>'{original,totalCents}')::bigint is distinct from b.total_cents::bigint
   or (aq#>>'{original,subtotalCents}')::bigint is distinct from b.subtotal_cents::bigint
   or (aq#>>'{original,taxCents}')::bigint is distinct from b.tax_cents::bigint
   or (aq#>>'{original,paidCents}')::bigint is distinct from coalesce(b.amount_paid_cents,0)::bigint
   or coalesce(q->>'authorizationReason','')='' or q->>'discountBasisPoints' is null
   or round((aq#>>'{plan,grossCents}')::numeric*(q->>'discountBasisPoints')::numeric/10000)<>(aq#>>'{plan,discountCents}')::numeric
   or (b.tax_snapshot ? 'taxLifecycle' and b.tax_snapshot->'taxLifecycle'<>'null'::jsonb and
     (aq#>>'{revised,additionalTaxCents}')::bigint>0) then
   raise exception 'Addition financial evidence requires review' using errcode='23514'; end if;
 select coalesce(buffer_minutes,60) into buf from public.booking_settings where business_id=p_business;
 if buf is null then raise exception 'Booking settings unavailable'; end if;
 select to_jsonb(x) into cfg from public.booking_settings x where business_id=p_business for share;
 if jsonb_typeof(aq#>'{priceEvidence,items}') is distinct from 'array'
  or jsonb_array_length(aq#>'{priceEvidence,items}')<>jsonb_array_length(aq#>'{plan,lines}') then
  raise exception 'Price evidence missing' using errcode='40001'; end if;
 for key_value in select key,value from jsonb_each(aq#>'{priceEvidence,settings}') loop
  if coalesce(cfg->key_value.key,'null'::jsonb) is distinct from key_value.value then
   raise exception 'Rental pricing settings changed; refresh preview' using errcode='40001'; end if;
 end loop;
 price_date:=(b.rental_starts_at at time zone coalesce(cfg->>'timezone','America/Phoenix'))::date;
 for price_row in select value from jsonb_array_elements(aq#>'{priceEvidence,items}') loop
  select to_jsonb(i) into cfg from public.inventory_items i where i.business_id=p_business and i.id=(price_row->>'id')::uuid and i.active for share;
  if not found or public.resolve_rental_date_price(p_business,(price_row->>'id')::uuid,price_date)
    is distinct from price_row->'datePrice' then raise exception 'Rental price changed; refresh preview' using errcode='40001'; end if;
  for key_value in select key,value from jsonb_each(price_row->'configuration') loop
   if coalesce(cfg->key_value.key,'null'::jsonb) is distinct from key_value.value then
    raise exception 'Rental pricing configuration changed' using errcode='40001'; end if;
  end loop;
 end loop;
 -- Tax classification and connected account must still match the preview.
 tax_cfg:=aq->'taxEvidence';
 if jsonb_typeof(tax_cfg) is distinct from 'object'
  or jsonb_typeof(tax_cfg->'categories') is distinct from 'array' then
  raise exception 'Tax evidence missing' using errcode='40001'; end if;
 if (select default_stripe_tax_code from public.business_billing_settings where business_id=p_business)
    is distinct from tax_cfg->>'defaultCode' then
  raise exception 'Tax configuration changed; refresh preview' using errcode='40001'; end if;
 if tax_cfg->>'connectedAccountId' is not null and not exists(select 1 from public.business_payment_accounts
   where business_id=p_business and provider='stripe' and provider_account_id=tax_cfg->>'connectedAccountId') then
  raise exception 'Tax account changed; refresh preview' using errcode='40001'; end if;
 for category_row in select value from jsonb_array_elements(tax_cfg->'categories') loop
  if not exists(select 1 from public.rental_inventory_categories where business_id=p_business
   and id=(category_row->>'id')::uuid and tax_code is not distinct from category_row->>'taxCode') then
   raise exception 'Product tax classification changed; refresh preview' using errcode='40001'; end if;
 end loop;
 if nullif(s.tax_snapshot#>>'{providerMetadata,expires_at}','') is not null
  and to_timestamp((s.tax_snapshot#>>'{providerMetadata,expires_at}')::double precision)<=now() then
  raise exception 'Tax calculation expired; refresh preview' using errcode='40001'; end if;
 -- Lock and validate the complete shared physical demand before inserting any line.
 for resource in
  select resource_id,sum(quantity)::bigint quantity from (
   select resource_inventory_item_id resource_id,quantity::bigint from public.booking_inventory_reservations
    where business_id=p_business and booking_id=p_booking
   union all
   select req.resource_inventory_item_id,req.quantity_required::bigint*(reqline.value->>'quantity')::bigint
   from jsonb_array_elements(aq#>'{plan,lines}') as reqline(value) join public.rental_listing_inventory_requirements req
    on req.business_id=p_business and req.listing_inventory_item_id=(reqline.value->>'inventoryItemId')::uuid
  ) demand group by resource_id order by resource_id
 loop
  if not exists(select 1 from jsonb_array_elements(aq->'inventoryDemand') x
    where x->>'resourceInventoryItemId'=resource.resource_id::text and (x->>'quantity')::bigint=resource.quantity) then
   raise exception 'Inventory configuration changed; refresh preview' using errcode='40001'; end if;
  perform public.assert_rental_resource_available_except(p_business,resource.resource_id,resource.quantity,
    b.rental_starts_at,b.rental_ends_at,buf,p_booking);
 end loop;
 end if;
 -- Remove only independently priced lines. Never remove package contents.
 old_discount:=(q#>>'{original,discountCents}')::bigint;
 new_subtotal:=b.subtotal_cents; new_discount:=old_discount;
 old_tax:=b.tax_cents; new_tax:=b.tax_cents; new_total:=b.total_cents;
 direct_lines:=coalesce(bundle.selection_snapshot->'direct','[]'::jsonb);
 all_lines:=coalesce(bundle.selection_snapshot->'items','[]'::jsonb);
 if bundle.id is null then
  select coalesce(jsonb_agg(jsonb_build_object('inventoryItemId',inventory_item_id,'quantity',quantity,'unitPriceCents',unit_price_cents)),'[]'::jsonb)
   into direct_lines from public.booking_items where booking_id=p_booking;
  select coalesce(jsonb_agg(jsonb_build_object('inventoryItemId',inventory_item_id,'quantity',quantity)),'[]'::jsonb)
   into all_lines from (select inventory_item_id,sum(quantity) quantity from public.booking_items
    where booking_id=p_booking group by inventory_item_id) x;
 end if;
 old_items:=coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from public.booking_items x where x.booking_id=p_booking),'[]'::jsonb);
 if jsonb_typeof(q#>'{plan,lines}') is distinct from 'array' or jsonb_array_length(q#>'{plan,lines}')=0
  or old_discount is distinct from coalesce(b.assisted_pricing_snapshot#>>'{rentalAmendmentCurrent,discountCents}',b.assisted_pricing_snapshot->>'discountCents',b.discount_cents::text)::bigint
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
  if exists(select 1 from public.booking_items where id=(line->>'bookingItemId')::uuid
   and (operator_selected or coalesce(option_selections,'[]'::jsonb)<>'[]'::jsonb))
   or coalesce((select state from public.rental_power_profiles where business_id=p_business and inventory_item_id=item.id),
      case when item.power_outlets_required=0 then 'nonpowered' else 'unknown' end)<>'nonpowered' then
   raise exception 'Operator, options or electrical changes require review' using errcode='55000'; end if;
  if line->>'sourceAmendmentId' is not null then
   if not exists(select 1 from public.booking_amendments a0 join public.booking_amendment_revisions r0
     on r0.amendment_id=a0.id and r0.business_id=a0.business_id and r0.status='committed'
     where a0.business_id=p_business and a0.booking_id=p_booking and a0.id=(line->>'sourceAmendmentId')::uuid
      and a0.proposal_payload->>'kind' in ('preserved_package_add','preserved_package_remove')
      and exists(select 1 from jsonb_array_elements(coalesce(a0.pricing_snapshot#>'{addition,plan,lines}',a0.pricing_snapshot#>'{plan,lines}')) z
       where z->>'inventoryItemId'=item.id::text and z->>'unitPriceCents'=line->>'unitPriceCents')
      and exists(select 1 from jsonb_array_elements(coalesce(a0.pricing_snapshot#>'{addition,deltaTaxLines}',a0.pricing_snapshot->'deltaTaxLines')) z
       where z->>'id'=line->>'taxLineId')) then
    raise exception 'Standalone amendment evidence changed' using errcode='55000'; end if;
  elsif line->>'taxLineId' is distinct from item.id::text then
   raise exception 'Original standalone tax evidence required' using errcode='55000'; end if;
  if (select count(*) from jsonb_array_elements(direct_lines) z where z->>'inventoryItemId'=item.id::text
    and z->>'unitPriceCents'=line->>'unitPriceCents' and z->>'quantity'=line->>'beforeQuantity')<>1
   or (select count(*) from jsonb_array_elements(all_lines) z where z->>'inventoryItemId'=item.id::text)<>1 then
   raise exception 'Package selection requires review' using errcode='55000'; end if;
  select value into strict tax_line from jsonb_array_elements(b.tax_snapshot->'lines')
   where value->>'id'=line->>'taxLineId';
  removed_tax:=(line->>'removedTaxCents')::bigint;
  select z,(z->>'taxCents')::bigint into remaining_line,remaining_tax from jsonb_array_elements(q->'revisedTaxLines') z
   where z->>'id'=line->>'taxLineId';
  remaining_tax:=coalesce(remaining_tax,0);
  if exists(select 1 from jsonb_array_elements(q->'revisedTaxLines') z
    where z->>'id'=line->>'taxLineId' and nullif(z->>'calculationEvidence','') is not null
      and (not(z->>'calculationEvidence' like 'taxcalc_%')
       or nullif(z#>>'{providerMetadata,expires_at}','') is null
       or to_timestamp((z#>>'{providerMetadata,expires_at}')::double precision)<=now()
       or not exists(select 1 from public.business_payment_accounts pa where pa.business_id=p_business
        and pa.provider='stripe' and pa.provider_account_id=z#>>'{providerMetadata,connectedAccountId}'))) then
   raise exception 'Tax calculation expired or account changed' using errcode='40001'; end if;
  if removed_tax is null or removed_tax<0 or removed_tax is distinct from (tax_line->>'taxCents')::bigint-remaining_tax
   or (b.tax_snapshot ? 'taxLifecycle' and b.tax_snapshot->'taxLifecycle'<>'null'::jsonb and removed_tax>0)
   or (tax_line->>'amountCents')::bigint+(tax_line->>'discountCents')::bigint
     <> (line->>'beforeQuantity')::bigint*(line->>'unitPriceCents')::bigint
   or (line->>'grossCents')::bigint<>(line->>'quantity')::bigint*(line->>'unitPriceCents')::bigint
   or (line->>'discountCents')::bigint<>round((tax_line->>'discountCents')::numeric*
      (line->>'quantity')::numeric/(line->>'beforeQuantity')::numeric)
   or (line->>'netCents')::bigint<>(line->>'grossCents')::bigint-(line->>'discountCents')::bigint then
   raise exception 'Historical line amounts do not reconcile' using errcode='23514'; end if;
  if bundle.id is not null and not exists(select 1 from public.booking_bundle_item_allocations where business_id=p_business
    and booking_id=p_booking and booking_item_id=(line->>'bookingItemId')::uuid
    and quantity=(line->>'beforeQuantity')::integer
    and allocated_rental_revenue_cents=(line->>'beforeQuantity')::bigint*(line->>'unitPriceCents')::bigint) then
   raise exception 'Standalone allocation requires review' using errcode='55000'; end if;
  if inv.id is not null then
   select count(*) into invoice_count from public.invoice_line_items il where il.business_id=p_business and il.invoice_id=inv.id
    and il.name_snapshot=(select item_name_snapshot from public.booking_items where id=(line->>'bookingItemId')::uuid)
    and il.quantity=(line->>'beforeQuantity')::numeric and il.unit_price_cents=(line->>'unitPriceCents')::bigint
    and il.line_subtotal_cents=(line->>'beforeQuantity')::bigint*(line->>'unitPriceCents')::bigint
    and il.line_discount_cents=(tax_line->>'discountCents')::bigint and il.tax_amount_cents=(tax_line->>'taxCents')::bigint;
   if invoice_count<>1 then raise exception 'Invoice line requires review' using errcode='55000'; end if;
   select * into strict inv_line from public.invoice_line_items il where il.business_id=p_business and il.invoice_id=inv.id
    and il.name_snapshot=(select item_name_snapshot from public.booking_items where id=(line->>'bookingItemId')::uuid)
    and il.quantity=(line->>'beforeQuantity')::numeric and il.unit_price_cents=(line->>'unitPriceCents')::bigint
    and il.line_subtotal_cents=(line->>'beforeQuantity')::bigint*(line->>'unitPriceCents')::bigint
    and il.line_discount_cents=(tax_line->>'discountCents')::bigint and il.tax_amount_cents=(tax_line->>'taxCents')::bigint for update;
   if (line->>'quantity')::integer=(line->>'beforeQuantity')::integer then
    delete from public.invoice_line_items where id=inv_line.id;
   else
    update public.invoice_line_items set quantity=quantity-(line->>'quantity')::integer,
     line_subtotal_cents=line_subtotal_cents-(line->>'grossCents')::bigint,
     line_discount_cents=line_discount_cents-(line->>'discountCents')::bigint,
     discount_value=case when discount_type='fixed' then greatest(0,discount_value-(line->>'discountCents')::bigint) else discount_value end,
     taxable_amount_cents=case when is_taxable then taxable_amount_cents-(line->>'netCents')::bigint else taxable_amount_cents end,
     tax_amount_cents=remaining_tax,
     external_tax_calculation_id=coalesce(remaining_line->>'calculationEvidence',external_tax_calculation_id),
     tax_provider_metadata=case when remaining_line->>'calculationEvidence' is not null then
       jsonb_build_object('revisionId',p_revision,'providerDetails',remaining_line->'providerDetails',
        'providerMetadata',remaining_line->'providerMetadata') else tax_provider_metadata end,
     line_total_cents=line_total_cents-(line->>'netCents')::bigint-removed_tax
     where id=inv_line.id;
   end if;
  end if;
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
  select coalesce(jsonb_agg(case when z->>'inventoryItemId'=item.id::text and z->>'quantity'=line->>'beforeQuantity'
    and z->>'unitPriceCents'=line->>'unitPriceCents' then
    jsonb_set(z,'{quantity}',to_jsonb((z->>'quantity')::integer-(line->>'quantity')::integer)) else z end),'[]'::jsonb)
   into direct_lines from jsonb_array_elements(direct_lines) z
   where not(z->>'inventoryItemId'=item.id::text and z->>'quantity'=line->>'beforeQuantity'
    and z->>'unitPriceCents'=line->>'unitPriceCents' and (line->>'beforeQuantity')::integer=(line->>'quantity')::integer);
  select coalesce(jsonb_agg(case when z->>'inventoryItemId'=item.id::text then
    jsonb_set(z,'{quantity}',to_jsonb((z->>'quantity')::integer-(line->>'quantity')::integer)) else z end),'[]'::jsonb)
   into all_lines from jsonb_array_elements(all_lines) z
   where not(z->>'inventoryItemId'=item.id::text and (z->>'quantity')::integer=(line->>'quantity')::integer);
  new_subtotal:=new_subtotal-(line->>'grossCents')::bigint;
  new_discount:=new_discount-(line->>'discountCents')::bigint;
  new_tax:=new_tax-removed_tax;
  new_total:=new_total-(line->>'netCents')::bigint-removed_tax;
 end loop;
 if aq is not null then
 for line in select value from jsonb_array_elements(aq#>'{plan,lines}') loop
  if (line->>'quantity')::integer not between 1 and 10000 or (line->>'unitPriceCents')::bigint<0 then raise exception 'Invalid line'; end if;
  select * into strict item from public.inventory_items where business_id=p_business and id=(line->>'inventoryItemId')::uuid and active;
  if (not item.allow_quantity and (line->>'quantity')::integer<>1)
   or exists(select 1 from public.inventory_item_booking_options where business_id=p_business and inventory_item_id=item.id and required)
   or not exists(select 1 from public.rental_listing_inventory_requirements where business_id=p_business and listing_inventory_item_id=item.id)
   or coalesce((select state from public.rental_power_profiles where business_id=p_business and inventory_item_id=item.id),
     case when item.power_outlets_required=0 then 'nonpowered' else 'unknown' end)<>'nonpowered' then
   raise exception 'Product configuration requires review'; end if;
  insert into public.booking_items(booking_id,inventory_item_id,rental_date,quantity,unit_price_cents,status,item_name_snapshot)
  values(p_booking,item.id,(b.rental_starts_at at time zone coalesce((select timezone from public.booking_settings where business_id=p_business),'America/Phoenix'))::date,
   (line->>'quantity')::integer,(line->>'unitPriceCents')::integer,b.status,item.name) returning id into item_id;
  if bundle.id is not null then
  insert into public.booking_bundle_item_allocations(business_id,booking_id,booking_item_id,inventory_item_id,
    quantity,allocated_rental_revenue_cents,list_price_cents)
  values(p_business,p_booking,item_id,item.id,(line->>'quantity')::integer,
    (line->>'quantity')::integer*(line->>'unitPriceCents')::integer,(line->>'quantity')::integer*(line->>'unitPriceCents')::integer);
  end if;
  insert into public.booking_inventory_reservations(business_id,booking_id,booking_item_id,listing_inventory_item_id,
    resource_inventory_item_id,quantity,revenue_allocation_weight,rental_starts_at,rental_ends_at)
  select p_business,p_booking,item_id,item.id,resource_inventory_item_id,(line->>'quantity')::integer*quantity_required,
   ((line->>'quantity')::integer*quantity_required)::numeric,b.rental_starts_at,b.rental_ends_at
   from public.rental_listing_inventory_requirements where business_id=p_business and listing_inventory_item_id=item.id;
  if inv.id is not null then
   select value into tax_line from jsonb_array_elements(aq->'deltaTaxLines')
    where value->>'id' like 'rental_amendment:%' and right(value->>'id',36)=item.id::text;
   line_discount:=(line->>'discountCents')::bigint;
   line_net:=(line->>'netCents')::bigint;
   line_tax:=(tax_line->>'taxCents')::bigint;
   if tax_line is null or line_discount is null or line_net is null or line_tax is null
    or line_net is distinct from (tax_line->>'amountCents')::bigint
    or line_net+line_discount is distinct from (line->>'grossCents')::bigint then
    raise exception 'Invoice tax allocation requires review' using errcode='23514'; end if;
   insert into public.invoice_line_items(business_id,invoice_id,name_snapshot,quantity,unit_type_snapshot,
    unit_price_cents,discount_type,discount_value,line_discount_cents,is_taxable,tax_rate_basis_points,
    line_subtotal_cents,taxable_amount_cents,tax_amount_cents,line_total_cents,tax_code_snapshot,
    tax_provider_metadata,external_tax_calculation_id,sort_order)
   values(p_business,inv.id,item.name,(line->>'quantity')::numeric,'rental',(line->>'unitPriceCents')::bigint,
    case when line_discount>0 then 'fixed' else 'none' end,line_discount,line_discount,
    coalesce((tax_line->>'taxable')::boolean,false),0,(line->>'grossCents')::bigint,
    coalesce((tax_line->>'taxableBasisCents')::bigint,0),line_tax,line_net+line_tax,tax_line->>'taxCode',
    jsonb_build_object('revisionId',p_revision,'providerDetails',tax_line->'providerDetails'),
    s.tax_snapshot->>'calculationId',coalesce((select max(sort_order) from public.invoice_line_items
      where business_id=p_business and invoice_id=inv.id),0)+1);
  end if;
  entry:=jsonb_build_object('inventoryItemId',item.id,'quantity',(line->>'quantity')::integer,'unitPriceCents',(line->>'unitPriceCents')::integer);
  direct_lines:=direct_lines||jsonb_build_array(entry);
  if exists(select 1 from jsonb_array_elements(all_lines) x where x->>'inventoryItemId'=item.id::text) then
   select jsonb_agg(case when x->>'inventoryItemId'=item.id::text
     then jsonb_set(x,'{quantity}',to_jsonb((x->>'quantity')::integer+(line->>'quantity')::integer)) else x end)
    into all_lines from jsonb_array_elements(all_lines) x;
  else
   all_lines:=all_lines||jsonb_build_array(jsonb_build_object('inventoryItemId',item.id,'quantity',(line->>'quantity')::integer));
  end if;
 end loop;

  new_subtotal:=new_subtotal+(aq#>>'{plan,grossCents}')::bigint;
  new_discount:=new_discount+(aq#>>'{plan,discountCents}')::bigint;
  new_tax:=new_tax+(aq#>>'{revised,additionalTaxCents}')::bigint;
  new_total:=new_total+(aq#>>'{plan,netCents}')::bigint+(aq#>>'{revised,additionalTaxCents}')::bigint;
 end if;
 if new_total<coalesce(b.amount_paid_cents,0) or new_subtotal<0 or new_discount<0
  or new_total<>new_subtotal-new_discount+coalesce(b.delivery_fee_cents,0)+new_tax
  or new_subtotal is distinct from (q#>>'{revised,subtotalCents}')::bigint
  or new_discount is distinct from (q#>>'{revised,discountCents}')::bigint
  or new_tax is distinct from (q#>>'{revised,taxCents}')::bigint
  or new_total is distinct from (q#>>'{revised,totalCents}')::bigint
  or new_total-coalesce(b.amount_paid_cents,0) is distinct from (q#>>'{revised,balanceDueCents}')::bigint
  or s.tax_snapshot->'lines' is distinct from q#>'{revisedTaxLines}'
  then raise exception 'Removal financial reconciliation required' using errcode='23514'; end if;
 if inv.id is not null then
  select coalesce(sum(line_subtotal_cents),0),coalesce(sum(line_discount_cents),0),
   coalesce(sum(tax_amount_cents),0),coalesce(sum(line_total_cents),0)
   into invoice_sub,invoice_discount,invoice_tax,invoice_total from public.invoice_line_items
   where business_id=p_business and invoice_id=inv.id;
  select coalesce(sum(amount_cents),0) into invoice_fees from public.invoice_fees where business_id=p_business and invoice_id=inv.id;
  if invoice_sub<>new_subtotal or invoice_discount<>new_discount or invoice_tax<>new_tax
   or invoice_total+invoice_fees<>new_total or invoice_fees<>coalesce(b.delivery_fee_cents,0) then
   raise exception 'Draft invoice does not reconcile' using errcode='23514'; end if;
  update public.invoices set subtotal_cents=new_subtotal,discount_total_cents=new_discount,tax_total_cents=new_tax,
   grand_total_cents=new_total,balance_due_cents=new_total,
   taxable_subtotal_cents=(select coalesce(sum(taxable_amount_cents),0) from public.invoice_line_items
    where business_id=p_business and invoice_id=inv.id),updated_at=now()
   where business_id=p_business and id=inv.id and status='draft' and amount_paid_cents=0 and amount_refunded_cents=0;
  if not found then raise exception 'Invoice changed' using errcode='40001'; end if;
  insert into public.invoice_events(business_id,invoice_id,event_type,actor_user_id,metadata)
   values(p_business,inv.id,'updated',a.actor_user_id,jsonb_build_object('source','rental_amendment',
    'revisionId',p_revision,'originalTotalCents',b.total_cents,'revisedTotalCents',new_total));
 end if;
 new_balance:=new_total-coalesce(b.amount_paid_cents,0);
 if bundle.id is not null then
 update public.booking_bundle_selections set selection_snapshot=jsonb_set(jsonb_set(selection_snapshot,'{direct}',direct_lines),'{items}',all_lines),
  rental_subtotal_cents=new_subtotal,addon_cents=addon_cents+(new_subtotal-b.subtotal_cents) where id=bundle.id;
 end if;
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
 values(p_business,p_amendment,p_revision,p_booking,0,0,new_discount-old_discount,new_tax-old_tax,new_balance-b.balance_due_cents,0,0,'verified',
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

create or replace function public.commit_preserved_package_amendment(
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
 if r.status not in ('awaiting_acceptance','ready_to_commit') or r.preview_expires_at<=now() or a.proposal_payload->>'kind' is distinct from 'preserved_package_add'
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
 select * into bundle from public.booking_bundle_selections where business_id=p_business and booking_id=p_booking for update;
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
 if invoice_count>1 then raise exception 'Multiple invoices require review' using errcode='55000'; end if;
 if invoice_count=1 then
  select * into strict inv from public.invoices where business_id=p_business and job_id=b.job_id and not is_deleted for update;
  if inv.status<>'draft' or inv.currency<>'USD' or inv.amount_paid_cents<>0 or inv.amount_refunded_cents<>0 or coalesce(b.amount_paid_cents,0)<>0
   or inv.grand_total_cents is distinct from b.total_cents::bigint
   or inv.balance_due_cents is distinct from b.balance_due_cents::bigint
   or coalesce(inv.document_discount_type,'none')<>'none' then
   raise exception 'Issued or unreconciled invoice requires review' using errcode='55000'; end if;
 end if;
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
 new_subtotal:=(q#>>'{revised,subtotalCents}')::bigint; new_discount:=(q#>>'{revised,discountCents}')::bigint;
 new_tax:=(q#>>'{revised,taxCents}')::bigint; new_total:=(q#>>'{revised,totalCents}')::bigint;
 old_discount:=(q#>>'{original,discountCents}')::bigint; old_tax:=b.tax_cents;
 if old_discount is distinct from coalesce(b.assisted_pricing_snapshot#>>'{rentalAmendmentCurrent,discountCents}',
      b.assisted_pricing_snapshot->>'discountCents',b.discount_cents::text)::bigint
  or coalesce(q->>'authorizationReason','')='' or q->>'discountBasisPoints' is null
  or round(b.subtotal_cents*(q->>'discountBasisPoints')::numeric/10000)<>old_discount
  or round((q#>>'{plan,grossCents}')::numeric*(q->>'discountBasisPoints')::numeric/10000)<>(q#>>'{plan,discountCents}')::numeric then
  raise exception 'Historical discount requires reconciliation' using errcode='23514'; end if;
 old_paid:=coalesce(b.amount_paid_cents,0)-coalesce(b.refunded_cents,0); new_balance:=greatest(0,new_total-old_paid);
 if new_subtotal is null or new_discount is null or new_tax is null or new_total is null or old_paid<0
  or new_subtotal<>b.subtotal_cents+(q#>>'{plan,grossCents}')::bigint
  or new_discount<>old_discount+(q#>>'{plan,discountCents}')::bigint
  or new_tax<>old_tax+(q#>>'{revised,additionalTaxCents}')::bigint
  or new_total<>new_subtotal-new_discount+coalesce(b.delivery_fee_cents,0)+new_tax
  or (q#>>'{revised,balanceDueCents}')::bigint<>new_balance
  or new_total<b.total_cents then raise exception 'Invalid financial reconciliation' using errcode='23514'; end if;
 select coalesce(buffer_minutes,60) into buf from public.booking_settings where business_id=p_business;
 if buf is null then raise exception 'Booking settings unavailable'; end if;
 select to_jsonb(x) into cfg from public.booking_settings x where business_id=p_business for share;
 if jsonb_typeof(q#>'{priceEvidence,items}') is distinct from 'array'
  or jsonb_array_length(q#>'{priceEvidence,items}')<>jsonb_array_length(q#>'{plan,lines}') then
  raise exception 'Price evidence missing' using errcode='40001'; end if;
 for key_value in select key,value from jsonb_each(q#>'{priceEvidence,settings}') loop
  if coalesce(cfg->key_value.key,'null'::jsonb) is distinct from key_value.value then
   raise exception 'Rental pricing settings changed; refresh preview' using errcode='40001'; end if;
 end loop;
 price_date:=(b.rental_starts_at at time zone coalesce(cfg->>'timezone','America/Phoenix'))::date;
 for price_row in select value from jsonb_array_elements(q#>'{priceEvidence,items}') loop
  select to_jsonb(i) into cfg from public.inventory_items i where i.business_id=p_business and i.id=(price_row->>'id')::uuid and i.active for share;
  if not found or public.resolve_rental_date_price(p_business,(price_row->>'id')::uuid,price_date)
    is distinct from price_row->'datePrice' then raise exception 'Rental price changed; refresh preview' using errcode='40001'; end if;
  for key_value in select key,value from jsonb_each(price_row->'configuration') loop
   if coalesce(cfg->key_value.key,'null'::jsonb) is distinct from key_value.value then
    raise exception 'Rental pricing configuration changed' using errcode='40001'; end if;
  end loop;
 end loop;
 -- Tax classification and connected account must still match the preview.
 tax_cfg:=q->'taxEvidence';
 if jsonb_typeof(tax_cfg) is distinct from 'object'
  or jsonb_typeof(tax_cfg->'categories') is distinct from 'array' then
  raise exception 'Tax evidence missing' using errcode='40001'; end if;
 if (select default_stripe_tax_code from public.business_billing_settings where business_id=p_business)
    is distinct from tax_cfg->>'defaultCode' then
  raise exception 'Tax configuration changed; refresh preview' using errcode='40001'; end if;
 if tax_cfg->>'connectedAccountId' is not null and not exists(select 1 from public.business_payment_accounts
   where business_id=p_business and provider='stripe' and provider_account_id=tax_cfg->>'connectedAccountId') then
  raise exception 'Tax account changed; refresh preview' using errcode='40001'; end if;
 for category_row in select value from jsonb_array_elements(tax_cfg->'categories') loop
  if not exists(select 1 from public.rental_inventory_categories where business_id=p_business
   and id=(category_row->>'id')::uuid and tax_code is not distinct from category_row->>'taxCode') then
   raise exception 'Product tax classification changed; refresh preview' using errcode='40001'; end if;
 end loop;
 if nullif(s.tax_snapshot#>>'{providerMetadata,expires_at}','') is not null
  and to_timestamp((s.tax_snapshot#>>'{providerMetadata,expires_at}')::double precision)<=now() then
  raise exception 'Tax calculation expired; refresh preview' using errcode='40001'; end if;
 -- Lock and validate the complete shared physical demand before inserting any line.
 for resource in
  select resource_id,sum(quantity)::bigint quantity from (
   select resource_inventory_item_id resource_id,quantity::bigint from public.booking_inventory_reservations
    where business_id=p_business and booking_id=p_booking
   union all
   select req.resource_inventory_item_id,req.quantity_required::bigint*(reqline.value->>'quantity')::bigint
   from jsonb_array_elements(q#>'{plan,lines}') as reqline(value) join public.rental_listing_inventory_requirements req
    on req.business_id=p_business and req.listing_inventory_item_id=(reqline.value->>'inventoryItemId')::uuid
  ) demand group by resource_id order by resource_id
 loop
  if not exists(select 1 from jsonb_array_elements(q->'inventoryDemand') x
    where x->>'resourceInventoryItemId'=resource.resource_id::text and (x->>'quantity')::bigint=resource.quantity) then
   raise exception 'Inventory configuration changed; refresh preview' using errcode='40001'; end if;
  perform public.assert_rental_resource_available_except(p_business,resource.resource_id,resource.quantity,
    b.rental_starts_at,b.rental_ends_at,buf,p_booking);
 end loop;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) into old_items from public.booking_items x where x.booking_id=p_booking;
 direct_lines:=coalesce(bundle.selection_snapshot->'direct','[]'::jsonb);
 all_lines:=coalesce(bundle.selection_snapshot->'items','[]'::jsonb);
 for line in select value from jsonb_array_elements(q#>'{plan,lines}') loop
  if (line->>'quantity')::integer not between 1 and 10000 or (line->>'unitPriceCents')::bigint<0 then raise exception 'Invalid line'; end if;
  select * into strict item from public.inventory_items where business_id=p_business and id=(line->>'inventoryItemId')::uuid and active;
  if (not item.allow_quantity and (line->>'quantity')::integer<>1)
   or exists(select 1 from public.inventory_item_booking_options where business_id=p_business and inventory_item_id=item.id and required)
   or not exists(select 1 from public.rental_listing_inventory_requirements where business_id=p_business and listing_inventory_item_id=item.id)
   or coalesce((select state from public.rental_power_profiles where business_id=p_business and inventory_item_id=item.id),
     case when item.power_outlets_required=0 then 'nonpowered' else 'unknown' end)<>'nonpowered' then
   raise exception 'Product configuration requires review'; end if;
  insert into public.booking_items(booking_id,inventory_item_id,rental_date,quantity,unit_price_cents,status,item_name_snapshot)
  values(p_booking,item.id,(b.rental_starts_at at time zone coalesce((select timezone from public.booking_settings where business_id=p_business),'America/Phoenix'))::date,
   (line->>'quantity')::integer,(line->>'unitPriceCents')::integer,b.status,item.name) returning id into item_id;
  if bundle.id is not null then
  insert into public.booking_bundle_item_allocations(business_id,booking_id,booking_item_id,inventory_item_id,
    quantity,allocated_rental_revenue_cents,list_price_cents)
  values(p_business,p_booking,item_id,item.id,(line->>'quantity')::integer,
    (line->>'quantity')::integer*(line->>'unitPriceCents')::integer,(line->>'quantity')::integer*(line->>'unitPriceCents')::integer);
  end if;
  insert into public.booking_inventory_reservations(business_id,booking_id,booking_item_id,listing_inventory_item_id,
    resource_inventory_item_id,quantity,revenue_allocation_weight,rental_starts_at,rental_ends_at)
  select p_business,p_booking,item_id,item.id,resource_inventory_item_id,(line->>'quantity')::integer*quantity_required,
   ((line->>'quantity')::integer*quantity_required)::numeric,b.rental_starts_at,b.rental_ends_at
   from public.rental_listing_inventory_requirements where business_id=p_business and listing_inventory_item_id=item.id;
  if inv.id is not null then
   select value into tax_line from jsonb_array_elements(q->'deltaTaxLines')
    where value->>'id' like 'rental_amendment:%' and right(value->>'id',36)=item.id::text;
   line_discount:=(line->>'discountCents')::bigint;
   line_net:=(line->>'netCents')::bigint;
   line_tax:=(tax_line->>'taxCents')::bigint;
   if tax_line is null or line_discount is null or line_net is null or line_tax is null
    or line_net is distinct from (tax_line->>'amountCents')::bigint
    or line_net+line_discount is distinct from (line->>'grossCents')::bigint then
    raise exception 'Invoice tax allocation requires review' using errcode='23514'; end if;
   insert into public.invoice_line_items(business_id,invoice_id,name_snapshot,quantity,unit_type_snapshot,
    unit_price_cents,discount_type,discount_value,line_discount_cents,is_taxable,tax_rate_basis_points,
    line_subtotal_cents,taxable_amount_cents,tax_amount_cents,line_total_cents,tax_code_snapshot,
    tax_provider_metadata,external_tax_calculation_id,sort_order)
   values(p_business,inv.id,item.name,(line->>'quantity')::numeric,'rental',(line->>'unitPriceCents')::bigint,
    case when line_discount>0 then 'fixed' else 'none' end,line_discount,line_discount,
    coalesce((tax_line->>'taxable')::boolean,false),0,(line->>'grossCents')::bigint,
    coalesce((tax_line->>'taxableBasisCents')::bigint,0),line_tax,line_net+line_tax,tax_line->>'taxCode',
    jsonb_build_object('revisionId',p_revision,'providerDetails',tax_line->'providerDetails'),
    s.tax_snapshot->>'calculationId',coalesce((select max(sort_order) from public.invoice_line_items
      where business_id=p_business and invoice_id=inv.id),0)+1);
  end if;
  entry:=jsonb_build_object('inventoryItemId',item.id,'quantity',(line->>'quantity')::integer,'unitPriceCents',(line->>'unitPriceCents')::integer);
  direct_lines:=direct_lines||jsonb_build_array(entry);
  if exists(select 1 from jsonb_array_elements(all_lines) x where x->>'inventoryItemId'=item.id::text) then
   select jsonb_agg(case when x->>'inventoryItemId'=item.id::text
     then jsonb_set(x,'{quantity}',to_jsonb((x->>'quantity')::integer+(line->>'quantity')::integer)) else x end)
    into all_lines from jsonb_array_elements(all_lines) x;
  else
   all_lines:=all_lines||jsonb_build_array(jsonb_build_object('inventoryItemId',item.id,'quantity',(line->>'quantity')::integer));
  end if;
 end loop;
 if bundle.id is not null then
 update public.booking_bundle_selections set selection_snapshot=jsonb_set(jsonb_set(selection_snapshot,'{direct}',direct_lines),'{items}',all_lines),
  rental_subtotal_cents=new_subtotal,addon_cents=addon_cents+(q#>>'{plan,grossCents}')::integer where id=bundle.id;
 end if;
 if inv.id is not null then
  select coalesce(sum(line_subtotal_cents),0),coalesce(sum(line_discount_cents),0),
   coalesce(sum(tax_amount_cents),0),coalesce(sum(line_total_cents),0)
   into invoice_sub,invoice_discount,invoice_tax,invoice_total from public.invoice_line_items
   where business_id=p_business and invoice_id=inv.id;
  select coalesce(sum(amount_cents),0) into invoice_fees from public.invoice_fees
   where business_id=p_business and invoice_id=inv.id;
  if invoice_sub<>new_subtotal or invoice_discount<>new_discount or invoice_tax<>new_tax
   or invoice_total+invoice_fees<>new_total or invoice_fees<>coalesce(b.delivery_fee_cents,0) then
   raise exception 'Draft invoice does not reconcile' using errcode='23514'; end if;
  update public.invoices set subtotal_cents=new_subtotal,discount_total_cents=new_discount,tax_total_cents=new_tax,
   grand_total_cents=new_total,balance_due_cents=new_balance,
   taxable_subtotal_cents=(select coalesce(sum(taxable_amount_cents),0) from public.invoice_line_items
    where business_id=p_business and invoice_id=inv.id),updated_at=now()
   where business_id=p_business and id=inv.id and status='draft' and amount_paid_cents=0 and amount_refunded_cents=0;
  if not found then raise exception 'Invoice changed' using errcode='40001'; end if;
  insert into public.invoice_events(business_id,invoice_id,event_type,actor_user_id,metadata)
   values(p_business,inv.id,'updated',a.actor_user_id,jsonb_build_object('source','rental_amendment',
    'revisionId',p_revision,'originalTotalCents',b.total_cents,'revisedTotalCents',new_total));
 end if;
 -- Revoke the old automatic collection authorization. A new amount requires
 -- fresh authorization through the existing payment flow.
 perform set_config('servonas.amendment_commit_derived','true',true);
 perform set_config('servonas.ticket39_revision_id',p_revision::text,true);
 update public.bookings set subtotal_cents=new_subtotal,discount_cents=new_discount,tax_cents=new_tax,total_cents=new_total,
  balance_due_cents=new_balance,tax_snapshot=s.tax_snapshot,final_payment_authorized_at=null,
  final_payment_authorization_source=null,final_payment_authorization_version=null,balance_charge_scheduled_for=null,
  assisted_pricing_snapshot=coalesce(assisted_pricing_snapshot,'{}'::jsonb)||jsonb_build_object(
   'rentalAmendmentCurrent',jsonb_build_object('subtotalCents',new_subtotal,'discountCents',new_discount,
    'taxCents',new_tax,'totalCents',new_total,'taxSnapshot',s.tax_snapshot,'revisionId',p_revision)),
  updated_at=now() where business_id=p_business and id=p_booking;
 update public.jobs set subtotal=(new_subtotal+coalesce(b.delivery_fee_cents,0))/100.0,tax_amount=new_tax/100.0,
  discount_amount=new_discount/100.0,
  payment_status=case when new_balance=0 then 'paid' when old_paid>0 then 'partially_paid' else 'unpaid' end,
  updated_at=now() where business_id=p_business and id=b.job_id;
 select string_agg(format('%s × %s',name,quantity),', ' order by name) into equipment from (
  select coalesce(i.name,bi.item_name_snapshot,'Rental item') name,sum(bi.quantity) quantity
   from public.booking_items bi left join public.inventory_items i on i.id=bi.inventory_item_id and i.business_id=p_business
   where bi.booking_id=p_booking group by coalesce(i.name,bi.item_name_snapshot,'Rental item')
 ) x;
 update public.rental_operations set equipment_summary=equipment,updated_at=now()
  where business_id=p_business and booking_id=p_booking and status='scheduled';
 insert into public.booking_amendment_financial_adjustments(business_id,amendment_id,revision_id,booking_id,
  setup_principal_adjustment_cents,minimum_adjustment_cents,discount_adjustment_cents,tax_adjustment_cents,
  outstanding_adjustment_cents,additional_amount_due_cents,collected_overpayment_cents,tax_reconciliation_status,adjustment_snapshot)
 values(p_business,p_amendment,p_revision,p_booking,0,0,new_discount-old_discount,new_tax-old_tax,
  new_balance-coalesce(b.balance_due_cents,0),greatest(0,new_balance-coalesce(b.balance_due_cents,0)),0,'verified',
  -- The canonical capacity assertion above has already locked and validated
  -- the full demand. Keep its evidence without invoking the legacy
  -- inventoryDelta branch, which refers to a nonexistent physical_quantity.
  jsonb_build_object('kind','preserved_package_add','validatedInventoryDemand',q->'inventoryDemand',
   'addedItems',q#>'{plan,lines}','collectionAuthorizationCleared',true))
 returning id into adjustment_id;
 insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,old_values,new_values,resulting_total_cents,resulting_balance_due_cents)
 values(p_booking,p_business,'staff','rental_items_amended',jsonb_build_object('items',old_items,'financial',q->'original'),
  jsonb_build_object('revisionId',p_revision,'actorId',a.actor_user_id,'plan',q->'plan','financial',q->'revised',
   'collectionAuthorizationCleared',true,'previousCollectionAuthorization',jsonb_build_object(
    'authorizedAt',b.final_payment_authorized_at,'scheduledFor',b.balance_charge_scheduled_for,
    'source',b.final_payment_authorization_source,'version',b.final_payment_authorization_version,
    'balanceCents',b.balance_due_cents)),new_total,new_balance);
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

-- Extend #8 recognition only for no-charge package amendments. The existing
-- fully-paid ledger check and connected-account checks remain mandatory.
create or replace function public.enqueue_final_amendment_tax(p_business_id uuid,p_booking_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare o public.stripe_tax_lifecycle_jobs; a public.booking_amendment_financial_adjustments;
 s public.booking_amendment_financial_snapshots; m public.booking_amendments;
 e jsonb; verified boolean;
begin
 if not public.forward_tax_booking_fully_paid(p_business_id,p_booking_id) then return; end if;
 select * into o from public.stripe_tax_lifecycle_jobs where business_id=p_business_id and kind='booking' and source_id=p_booking_id;
 if not found then return; end if;
 for a in select x.* from public.booking_amendment_financial_adjustments x
  join public.booking_amendment_revisions r on r.id=x.revision_id and r.business_id=x.business_id
  where x.business_id=p_business_id and x.booking_id=p_booking_id and r.status='committed' and x.tax_adjustment_cents<>0
 loop
  select * into s from public.booking_amendment_financial_snapshots where business_id=p_business_id and revision_id=a.revision_id;
  select * into m from public.booking_amendments where business_id=p_business_id and id=a.amendment_id;
  e:=s.tax_snapshot->'taxLifecycleAmendment';
  verified:=coalesce(a.tax_adjustment_cents>0 and e->>'version'='1' and e->>'recognition'='final_payment'
   and e->>'connectedAccountId'=o.connected_account_id and e->>'taxCents'=a.tax_adjustment_cents::text
   and e->>'calculationId' is not null and e->>'calculationId'=s.tax_snapshot->>'calculationId'
   and exists(select 1 from public.payments p where p.business_id=p_business_id and p.booking_id=p_booking_id
    and p.provider='stripe' and p.provider_account_id=o.connected_account_id and p.status='succeeded'
    and (p.provider_payment_intent_id=m.stripe_payment_intent_id
      or (m.proposal_payload->>'kind'='preserved_package_add'
          and p.provider_payment_intent_id is not null))),false);
  insert into public.stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,original_job_id,calculation_id,reference,payload,status,last_error)
  values(p_business_id,p_booking_id,o.connected_account_id,'amendment',a.revision_id,o.id,
   case when verified then e->>'calculationId' end,'servonas:amendment:'||a.revision_id,
   coalesce(e,'{}'::jsonb)||jsonb_build_object('taxAdjustmentCents',a.tax_adjustment_cents,'recognizedAt',now()),
   case when verified then 'pending' else 'review' end,
   case when not verified then 'Separate additive calculation or verified payment required' end)
  on conflict do nothing;
 end loop;
end $$;

notify pgrst,'reload schema';
commit;
