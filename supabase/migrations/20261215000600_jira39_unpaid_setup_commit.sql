-- Jira #39: commit accepted setup changes only while the booking has no
-- collected payments or issued invoice. Existing derived commit stays gated.
begin;
-- PostgREST timestamps are ISO strings; compare their instants rather than text formats.
create or replace function public.create_ticket39_setup_amendment_proposal(
 p_business_id uuid,p_booking_id uuid,p_actor uuid,p_idempotency_key text,p_base_booking_revision text,
 p_normalized_proposal jsonb,p_original_setup jsonb,p_proposed_setup jsonb,
 p_original_financial jsonb,p_proposed_financial jsonb,p_tax_snapshot jsonb,p_financial_fingerprint text
) returns table(amendment_id uuid,revision_id uuid)
language plpgsql security definer set search_path=public as $$
declare
 b public.bookings%rowtype; a public.booking_amendments%rowtype; r public.booking_amendment_revisions%rowtype;
begin
 if auth.role()<>'service_role' or p_actor is null then raise exception 'Trusted staff proposal required' using errcode='42501'; end if;
 if jsonb_typeof(p_normalized_proposal)<>'object' or jsonb_typeof(p_original_setup)<>'object' or jsonb_typeof(p_proposed_setup)<>'object' or jsonb_typeof(p_original_financial)<>'object' or jsonb_typeof(p_proposed_financial)<>'object' or jsonb_typeof(p_tax_snapshot)<>'object' then raise exception 'Proposal evidence is invalid' using errcode='22023'; end if;
 select booking.* into b from public.bookings as booking where booking.id=p_booking_id and booking.business_id=p_business_id for update;
 if not found or b.status not in ('pending_payment','paid','confirmed') or b.updated_at is distinct from p_base_booking_revision::timestamptz then raise exception 'Booking changed; refresh the setup preview' using errcode='40001'; end if;
 if (p_original_financial->>'total_cents')::bigint is distinct from b.total_cents::bigint or (p_original_financial->>'amount_paid_cents')::bigint is distinct from coalesce(b.amount_paid_cents,0)::bigint then raise exception 'Booking financial state changed; refresh the setup preview' using errcode='40001'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||':'||p_booking_id::text||':'||p_idempotency_key,0));
 select amendment.* into a from public.booking_amendments as amendment where amendment.business_id=p_business_id and amendment.booking_id=p_booking_id and amendment.idempotency_key=p_idempotency_key for update;
 if not found then
  insert into public.booking_amendments(business_id,booking_id,amendment_type,requested_items,pricing_snapshot,old_totals,new_totals,required_payment_cents,status,idempotency_key,expires_at,base_booking_revision,pricing_mode,actor_user_id,proposal_payload,proposal_fingerprint,fingerprint_version,preview_expires_at,acceptance_expires_at)
  values(p_business_id,p_booking_id,'setup_change','[]'::jsonb,jsonb_build_object('originalSetup',p_original_setup,'proposedSetup',p_proposed_setup,'financialFingerprint',p_financial_fingerprint),p_original_financial,p_proposed_financial,0,'proposal_only',p_idempotency_key,now()+interval '15 minutes',p_base_booking_revision,'custom',p_actor,p_normalized_proposal,p_financial_fingerprint,'proposal-v1',now()+interval '15 minutes',now()+interval '15 minutes') returning * into a;
 else
  if a.amendment_type<>'setup_change' or a.proposal_fingerprint<>p_financial_fingerprint then raise exception 'Idempotency key conflicts with another proposal' using errcode='23505'; end if;
 end if;
 r:=public.create_booking_amendment_revision(p_business_id,a.id,p_booking_id,p_base_booking_revision,'custom',p_normalized_proposal,p_idempotency_key);
 if r.status='draft' then r:=public.transition_booking_amendment_revision(p_business_id,r.id,'draft','previewed'); end if;
 if r.status='previewed' then r:=public.transition_booking_amendment_revision(p_business_id,r.id,'previewed','awaiting_acceptance'); end if;
 perform public.persist_booking_amendment_financial_snapshot(p_business_id,a.id,r.id,p_booking_id,p_original_setup,p_proposed_setup,p_original_financial,p_proposed_financial,p_tax_snapshot,p_financial_fingerprint);
 return query select a.id,r.id;
end $$;
create or replace function public.protect_booking_tax_snapshot() returns trigger
language plpgsql set search_path=public as $$
declare v_revision uuid;
begin
 if old.tax_snapshot is not null and new.tax_snapshot is distinct from old.tax_snapshot then
  if tg_table_name<>'bookings' or auth.role()<>'service_role'
   or coalesce(current_setting('servonas.amendment_commit_derived',true),'')<>'true'
   or nullif(current_setting('servonas.ticket39_revision_id',true),'') is null
   then raise exception 'Booked tax snapshots cannot be replaced'; end if;
  v_revision:=current_setting('servonas.ticket39_revision_id',true)::uuid;
  if (new.tax_snapshot->>'version')::integer is distinct from 2 or not exists(
   select 1 from public.booking_amendment_financial_snapshots s
   where s.business_id=new.business_id and s.booking_id=new.id and s.revision_id=v_revision
    and s.tax_snapshot=new.tax_snapshot
    and (s.original_financial_snapshot->>'total_cents')::bigint=old.total_cents::bigint
  ) then raise exception 'Amendment tax evidence is stale or incomplete'; end if;
 end if;
 return new;
end $$;
create or replace function public.commit_ticket39_unpaid_setup_amendment(
 p_business_id uuid,p_amendment_id uuid,p_revision_id uuid,p_booking_id uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare b public.bookings; r public.booking_amendment_revisions; s public.booking_amendment_financial_snapshots; i public.invoices;
 v_result jsonb; v_discount_delta bigint; v_invoice_count int; v_line_subtotal bigint; v_line_discount bigint; v_line_tax bigint;
 v_line_total bigint; v_fee_total bigint; v_delivery_tax bigint; v_old_setup_gross bigint; v_old_setup_discount bigint; v_old_setup_tax bigint;
 v_invoice_setup_gross bigint; v_invoice_setup_discount bigint; v_invoice_setup_tax bigint; v_allocations jsonb; v_setup_line jsonb; v_tax_line jsonb;
 v_original_invoice_lines jsonb; v_revised_invoice_lines jsonb;
begin
 if auth.role()<>'service_role' then raise exception 'Trusted backend is required' using errcode='42501'; end if;
 perform public.lock_booking_financial_operations(p_business_id,p_booking_id);
 select * into r from public.booking_amendment_revisions where business_id=p_business_id and amendment_id=p_amendment_id and id=p_revision_id and booking_id=p_booking_id for update;
 if not found then raise exception 'Amendment identity mismatch' using errcode='23503'; end if;
 if r.status='committed' then
  select jsonb_build_object('committed',true,'revision_id',r.id,'adjustment_id',a.id,'idempotent',true) into v_result
   from public.booking_amendment_financial_adjustments a where a.business_id=p_business_id and a.revision_id=r.id;
  return coalesce(v_result,jsonb_build_object('committed',true,'revision_id',r.id,'idempotent',true));
 end if;
 select * into b from public.bookings where business_id=p_business_id and id=p_booking_id for update;
 if not found or b.status<>'pending_payment' or coalesce(b.amount_paid_cents,0)<>0 or coalesce(b.refunded_cents,0)<>0
  or exists(select 1 from public.payments p where p.business_id=p_business_id and (p.booking_id=p_booking_id or p.job_id=b.job_id) and p.status in ('succeeded','partially_refunded','refunded'))
  then raise exception 'Only unpaid bookings can use this setup commit' using errcode='55000'; end if;
 select count(*) into v_invoice_count from public.invoices x where x.business_id=p_business_id and x.job_id=b.job_id and not x.is_deleted and x.status<>'void';
 if v_invoice_count>1 then raise exception 'Multiple active invoices require manual review' using errcode='55000'; end if;
 if v_invoice_count=1 then
  select * into i from public.invoices x where x.business_id=p_business_id and x.job_id=b.job_id and not x.is_deleted and x.status<>'void' for update;
  if i.status<>'draft' or coalesce(i.amount_paid_cents,0)<>0 or coalesce(i.amount_refunded_cents,0)<>0
   then raise exception 'Only an unpaid draft invoice can be amended' using errcode='55000'; end if;
  if i.subtotal_cents is distinct from b.subtotal_cents or i.discount_total_cents is distinct from b.discount_cents
   or i.tax_total_cents is distinct from b.tax_cents or i.fee_total_cents is distinct from b.delivery_fee_cents
   or i.grand_total_cents is distinct from b.total_cents or i.balance_due_cents is distinct from b.balance_due_cents
   then raise exception 'Existing invoice totals differ from the accepted booking' using errcode='40001'; end if;
  select coalesce(sum(li.line_subtotal_cents),0),coalesce(sum(li.line_discount_cents),0),coalesce(sum(li.tax_amount_cents),0),coalesce(sum(li.line_total_cents),0)
   into v_line_subtotal,v_line_discount,v_line_tax,v_line_total from public.invoice_line_items li where li.business_id=p_business_id and li.invoice_id=i.id;
  select coalesce(sum(f.amount_cents),0) into v_fee_total from public.invoice_fees f where f.business_id=p_business_id and f.invoice_id=i.id;
  select coalesce(sum((line->>'taxCents')::bigint),0) into v_delivery_tax
   from jsonb_array_elements(coalesce(b.tax_snapshot->'lines','[]'::jsonb)) line where line->>'id'='delivery';
  if v_line_subtotal<>i.subtotal_cents or v_line_discount<>i.discount_total_cents
   or v_line_tax+v_delivery_tax<>i.tax_total_cents or v_fee_total<>i.fee_total_cents
   or v_line_total+v_fee_total+(case when b.tax_snapshot#>>'{settings,displayMode}'='exclusive' then v_delivery_tax else 0 end)<>i.grand_total_cents
   then raise exception 'Existing invoice lines require reconciliation' using errcode='55000'; end if;
  select coalesce(sum((line->>'amountCents')::bigint+(line->>'discountCents')::bigint),0),coalesce(sum((line->>'discountCents')::bigint),0),coalesce(sum((line->>'taxCents')::bigint),0)
   into v_old_setup_gross,v_old_setup_discount,v_old_setup_tax
   from jsonb_array_elements(coalesce(b.tax_snapshot->'lines','[]'::jsonb)) line
   where line->>'id'='rental_setup_service' or starts_with(line->>'id','rental_setup_service:');
  select coalesce(sum(li.line_subtotal_cents),0),coalesce(sum(li.line_discount_cents),0),coalesce(sum(li.tax_amount_cents),0)
   into v_invoice_setup_gross,v_invoice_setup_discount,v_invoice_setup_tax
   from public.invoice_line_items li where li.business_id=p_business_id and li.invoice_id=i.id and li.tax_provider_metadata->>'serviceId'='rental_setup_service';
  if (v_old_setup_gross,v_old_setup_discount,v_old_setup_tax) is distinct from (v_invoice_setup_gross,v_invoice_setup_discount,v_invoice_setup_tax)
   then raise exception 'Existing setup invoice lines do not match the booking' using errcode='55000'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',li.id,'name',li.name_snapshot,'quantity',li.quantity,
   'unitPriceCents',li.unit_price_cents,'subtotalCents',li.line_subtotal_cents,'discountCents',li.line_discount_cents,
   'taxCents',li.tax_amount_cents,'totalCents',li.line_total_cents,'taxProviderMetadata',li.tax_provider_metadata)
   order by li.sort_order,li.id),'[]'::jsonb) into v_original_invoice_lines
   from public.invoice_line_items li where li.business_id=p_business_id and li.invoice_id=i.id;
 end if;
 if r.base_booking_revision::timestamptz is distinct from b.updated_at or r.preview_expires_at<=now() or r.acceptance_expires_at<=now()
  then raise exception 'The setup amendment preview is stale or expired' using errcode='40001'; end if;
 if not exists(select 1 from public.booking_amendment_acceptances a where a.business_id=p_business_id and a.revision_id=p_revision_id and a.expires_at>now() and a.invalidated_at is null)
  then raise exception 'Valid customer acceptance is required' using errcode='42501'; end if;
 select * into s from public.booking_amendment_financial_snapshots where business_id=p_business_id and revision_id=r.id for update;
 if not found or (s.original_financial_snapshot->>'total_cents')::bigint is distinct from b.total_cents::bigint
  or (s.original_financial_snapshot->>'discount_cents')::bigint is distinct from coalesce(b.discount_cents,0)::bigint
  or (s.original_financial_snapshot->>'tax_cents')::bigint is distinct from coalesce(b.tax_cents,0)::bigint
  then raise exception 'Accepted financial evidence is stale' using errcode='40001'; end if;
 if jsonb_typeof(s.tax_snapshot)<>'object' or (s.tax_snapshot->>'version')::integer is distinct from 2
  then raise exception 'Versioned tax evidence is required' using errcode='23514'; end if;
 if s.tax_snapshot#>>'{settings,calculationMethod}'='automatic' and exists(
  select 1 from jsonb_array_elements(coalesce(s.tax_snapshot->'lines','[]'::jsonb)) line
  where starts_with(line->>'id','rental_setup_service:') and coalesce((line->>'taxable')::boolean,false)
   and coalesce((line->>'amountCents')::bigint,0)>0 and nullif(line->>'taxCode','') is null
 ) then raise exception 'Setup tax classification is required before automatic-tax commit' using errcode='23514'; end if;
 if i.id is not null and exists(
  select 1 from jsonb_array_elements(coalesce(b.tax_snapshot->'lines','[]'::jsonb)) old_line
  join jsonb_array_elements(coalesce(s.tax_snapshot->'lines','[]'::jsonb)) new_line on new_line->>'id'=old_line->>'id'
  where old_line->>'id'<>'rental_setup_service' and not starts_with(old_line->>'id','rental_setup_service:')
   and (old_line->>'discountCents',old_line->>'taxCents') is distinct from (new_line->>'discountCents',new_line->>'taxCents')
 ) then raise exception 'An existing invoice rental allocation requires manual review' using errcode='55000'; end if;
 v_discount_delta:=(s.proposed_financial_snapshot->>'discount_cents')::bigint-(s.original_financial_snapshot->>'discount_cents')::bigint;
 if r.status='awaiting_acceptance' then
  insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status) values(txid_current(),r.id,'awaiting_acceptance','ready_to_commit');
  update public.booking_amendment_revisions set status='ready_to_commit' where id=r.id;
  delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id;
  insert into public.booking_amendment_revision_events(business_id,revision_id,amendment_id,booking_id,from_status,to_status,actor_user_id)
   values(p_business_id,r.id,p_amendment_id,p_booking_id,'awaiting_acceptance','ready_to_commit',auth.uid());
 elsif r.status<>'ready_to_commit' then raise exception 'Amendment revision is unavailable' using errcode='40001'; end if;
 perform set_config('servonas.ticket39_revision_id',p_revision_id::text,true);
 v_result:=public.commit_booking_amendment_setup_derived(p_business_id,p_amendment_id,p_revision_id,p_booking_id);
 if coalesce((v_result->>'committed')::boolean,false) is not true then raise exception 'Amendment commit was incomplete' using errcode='40001'; end if;
 update public.booking_amendment_financial_adjustments set discount_adjustment_cents=v_discount_delta
  where business_id=p_business_id and revision_id=p_revision_id;
 update public.bookings set discount_snapshot=s.proposed_financial_snapshot->'discount_snapshot'
  where business_id=p_business_id and id=p_booking_id;
 if i.id is not null then
  v_allocations:=coalesce(s.tax_snapshot#>'{setupService,invoiceLineAllocations}','[]'::jsonb);
  if jsonb_typeof(v_allocations)<>'array' or coalesce((s.tax_snapshot#>>'{setupService,feeCents}')::bigint,0)
   is distinct from (select coalesce(sum((line->>'grossCents')::bigint),0) from jsonb_array_elements(v_allocations) line)
   then raise exception 'Proposed setup invoice allocations are incomplete' using errcode='23514'; end if;
  delete from public.invoice_line_items li where li.business_id=p_business_id and li.invoice_id=i.id
   and li.tax_provider_metadata->>'serviceId'='rental_setup_service';
  for v_setup_line in select value from jsonb_array_elements(v_allocations) loop
   select line into v_tax_line from jsonb_array_elements(coalesce(s.tax_snapshot->'lines','[]'::jsonb)) line
    where line->>'id'=case when v_setup_line->>'productId'='' then 'rental_setup_service:minimum'
     else 'rental_setup_service:product:'||(v_setup_line->>'productId') end limit 1;
   if v_tax_line is null or (v_setup_line->>'quantity')::numeric<=0
    or (v_setup_line->>'grossCents')::bigint<>(v_setup_line->>'quantity')::numeric*(v_setup_line->>'unitRateCents')::bigint
    or (v_setup_line->>'grossCents')::bigint-(v_setup_line->>'discountCents')::bigint<>(v_setup_line->>'netCents')::bigint
    or (v_tax_line->>'amountCents')::bigint<>(v_setup_line->>'netCents')::bigint
    or (v_tax_line->>'taxCents')::bigint<>(v_setup_line->>'taxCents')::bigint
    then raise exception 'Proposed setup invoice line does not reconcile' using errcode='23514'; end if;
   insert into public.invoice_line_items(
    business_id,invoice_id,name_snapshot,description_snapshot,quantity,unit_type_snapshot,unit_price_cents,
    discount_type,discount_value,line_discount_cents,is_taxable,tax_rate_basis_points,line_subtotal_cents,
    taxable_amount_cents,tax_amount_cents,line_total_cents,tax_code_snapshot,tax_provider_metadata,external_tax_calculation_id,sort_order)
   values(p_business_id,i.id,
    case when v_setup_line->>'productId'='' then 'Setup minimum adjustment'
     else coalesce((select item.name from public.inventory_items item where item.business_id=p_business_id and item.id=(v_setup_line->>'productId')::uuid),'Setup and teardown') end,
    null,(v_setup_line->>'quantity')::numeric,'service',(v_setup_line->>'unitRateCents')::bigint,
    case when (v_setup_line->>'discountCents')::bigint>0 then 'fixed' else 'none' end,(v_setup_line->>'discountCents')::bigint,
    (v_setup_line->>'discountCents')::bigint,coalesce((v_tax_line->>'taxable')::boolean,false),
    coalesce((s.tax_snapshot#>>'{settings,manualTaxRateBasisPoints}')::integer,0),
    (v_setup_line->>'grossCents')::bigint,coalesce((v_tax_line->>'taxableBasisCents')::bigint,0),
    (v_setup_line->>'taxCents')::bigint,(v_setup_line->>'netCents')::bigint+
     case when s.tax_snapshot#>>'{settings,displayMode}'='exclusive' then (v_setup_line->>'taxCents')::bigint else 0 end,
    v_tax_line->>'taxCode',(case when jsonb_typeof(v_setup_line->'taxProviderMetadata')='object' then v_setup_line->'taxProviderMetadata' else '{}'::jsonb end)
     ||jsonb_build_object('serviceId','rental_setup_service','productId',v_setup_line->>'productId','revisionId',p_revision_id),
    s.tax_snapshot->>'calculationId',coalesce((select max(li.sort_order) from public.invoice_line_items li where li.business_id=p_business_id and li.invoice_id=i.id),0)+1);
  end loop;
  update public.invoices set subtotal_cents=(s.proposed_financial_snapshot->>'subtotal_cents')::bigint,
   discount_total_cents=(s.proposed_financial_snapshot->>'discount_cents')::bigint,
   tax_total_cents=(s.proposed_financial_snapshot->>'tax_cents')::bigint,
   grand_total_cents=(s.proposed_financial_snapshot->>'total_cents')::bigint,
   balance_due_cents=(s.proposed_financial_snapshot->>'balance_due_cents')::bigint,
   taxable_subtotal_cents=(select coalesce(sum((line->>'taxableBasisCents')::bigint),0) from jsonb_array_elements(coalesce(s.tax_snapshot->'lines','[]'::jsonb)) line),
   discount_snapshot=s.proposed_financial_snapshot->'discount_snapshot',updated_at=now()
   where id=i.id and business_id=p_business_id and status='draft' and amount_paid_cents=0 and amount_refunded_cents=0;
  if not found then raise exception 'Draft invoice changed during amendment' using errcode='40001'; end if;
  select coalesce(sum(li.line_subtotal_cents),0),coalesce(sum(li.line_discount_cents),0),coalesce(sum(li.tax_amount_cents),0),coalesce(sum(li.line_total_cents),0)
   into v_line_subtotal,v_line_discount,v_line_tax,v_line_total from public.invoice_line_items li where li.business_id=p_business_id and li.invoice_id=i.id;
  if v_line_subtotal<>(s.proposed_financial_snapshot->>'subtotal_cents')::bigint
   or v_line_discount<>(s.proposed_financial_snapshot->>'discount_cents')::bigint
   or v_line_tax+v_delivery_tax<>(s.proposed_financial_snapshot->>'tax_cents')::bigint
   or v_line_total+v_fee_total+(case when s.tax_snapshot#>>'{settings,displayMode}'='exclusive' then v_delivery_tax else 0 end)<>(s.proposed_financial_snapshot->>'total_cents')::bigint
   then raise exception 'Revised draft invoice does not reconcile' using errcode='23514'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',li.id,'name',li.name_snapshot,'quantity',li.quantity,
   'unitPriceCents',li.unit_price_cents,'subtotalCents',li.line_subtotal_cents,'discountCents',li.line_discount_cents,
   'taxCents',li.tax_amount_cents,'totalCents',li.line_total_cents,'taxProviderMetadata',li.tax_provider_metadata)
   order by li.sort_order,li.id),'[]'::jsonb) into v_revised_invoice_lines
   from public.invoice_line_items li where li.business_id=p_business_id and li.invoice_id=i.id;
  insert into public.invoice_events(business_id,invoice_id,event_type,metadata)
   values(p_business_id,i.id,'updated',jsonb_build_object('source','ticket39_setup_amendment','revision_id',p_revision_id,
    'old_total_cents',i.grand_total_cents,'new_total_cents',(s.proposed_financial_snapshot->>'total_cents')::bigint,
    'original_lines',v_original_invoice_lines,'revised_lines',v_revised_invoice_lines));
  update public.booking_amendment_financial_adjustments set invoice_id=i.id where business_id=p_business_id and revision_id=p_revision_id;
 end if;
 return v_result;
end $$;
revoke all on function public.commit_ticket39_unpaid_setup_amendment(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.commit_ticket39_unpaid_setup_amendment(uuid,uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
