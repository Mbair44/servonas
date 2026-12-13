begin;

-- Extend the existing locked booking/payment writer without changing allocation,
-- Stripe idempotency, or inventory reservation behavior.
do $migration$
declare
 definition text:=pg_get_functiondef('public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)'::regprocedure);
 anchor text:=' if subtotal is distinct from (select sum((x->>''quantity'')::bigint*(x->>''unitPriceCents'')::bigint) from jsonb_array_elements(p_quote->''lines'') x)';
 replacement text:=$patch$
 if nullif(p_quote#>'{snapshot,setupService}','null'::jsonb) is distinct from nullif(p_quote->'setupService','null'::jsonb)
 or exists (
  select 1 from jsonb_array_elements(p_quote#>'{snapshot,lines}') x
  where x->>'id'='rental_setup_service'
    and (x->>'amountCents')::bigint is distinct from (p_quote#>>'{setupService,feeCents}')::bigint
 )
 or (select count(*) from jsonb_array_elements(p_quote#>'{snapshot,lines}') x where x->>'id'='rental_setup_service')
    <> (case when p_quote#>'{setupService,selected}'='true'::jsonb then 1 else 0 end)
 or (p_quote#>'{setupService,selected}'='true'::jsonb and not coalesce(
    p_quote#>'{setupService,eligible}'='true'::jsonb and p_quote#>'{setupService,offered}'='true'::jsonb
    and p_quote#>>'{setupService,serviceId}'='rental_setup_service'
    and (p_quote#>>'{setupService,feeCents}')::bigint>=0,false)) then
   raise exception 'Accepted setup service does not reconcile.' using errcode='22023';
 end if;
 if subtotal is distinct from (
   (select sum((x->>'quantity')::bigint*(x->>'unitPriceCents')::bigint) from jsonb_array_elements(p_quote->'lines') x)
   + case when p_quote#>'{setupService,selected}'='true'::jsonb then (p_quote#>>'{setupService,feeCents}')::bigint else 0 end)
$patch$;
begin
 if strpos(definition,anchor)=0 then raise exception 'Unexpected mixed checkout reconciliation contract'; end if;
 execute replace(definition,anchor,rtrim(replacement));
end;
$migration$;

-- A mixed invoice contains the accepted setup charge as a named, identified
-- line within the existing subtotal and tax reconciliation.
do $migration$
declare
 definition text:=pg_get_functiondef('public.create_mixed_booking_invoice(uuid,uuid)'::regprocedure);
 subtotal_anchor text:='b.subtotal_cents is distinct from s.rental_subtotal_cents';
 count_anchor text:=' get diagnostics line_count=row_count;';
 line_anchor text:='+jsonb_array_length(s.bundle_snapshot->''packages'')';
begin
 if strpos(definition,subtotal_anchor)=0 or strpos(definition,count_anchor)=0 or strpos(definition,line_anchor)=0 then
  raise exception 'Unexpected mixed invoice reconciliation contract';
 end if;
 definition:=replace(definition,subtotal_anchor,$patch$b.subtotal_cents is distinct from (
  s.rental_subtotal_cents+case when snapshot#>'{setupService,selected}'='true'::jsonb
   then (snapshot#>>'{setupService,feeCents}')::bigint else 0 end)$patch$);
 definition:=replace(definition,line_anchor,line_anchor||$patch$+
   (case when snapshot#>'{setupService,selected}'='true'::jsonb then 1 else 0 end)$patch$);
 definition:=replace(definition,count_anchor,count_anchor||$patch$
 if snapshot#>'{setupService,selected}'='true'::jsonb then
  insert into public.invoice_line_items(business_id,invoice_id,name_snapshot,description_snapshot,
    quantity,unit_type_snapshot,unit_price_cents,discount_type,discount_value,line_discount_cents,
    is_taxable,tax_rate_basis_points,line_subtotal_cents,tax_amount_cents,line_total_cents,tax_provider_metadata)
  select p_business,invoice_id_value,snapshot#>>'{setupService,name}',snapshot#>>'{setupService,description}',
   1,'service',fee,'none',0,0,(line->>'taxable')::boolean,
   coalesce((snapshot#>>'{settings,manualTaxRateBasisPoints}')::int,0),
   fee,setup_tax,fee+case when display_mode='exclusive' then setup_tax else 0 end,
   jsonb_build_object('serviceId','rental_setup_service')
  from jsonb_array_elements(snapshot->'lines') line
  cross join lateral (select (line->>'amountCents')::bigint fee,(line->>'taxCents')::bigint setup_tax) amounts
  where line->>'id'='rental_setup_service';
  if not found then raise exception 'Accepted setup invoice line is missing'; end if;
  line_count:=line_count+1;
 end if;
$patch$);
 execute definition;
end;
$migration$;
-- The legacy generator creates one combined one-time job line. Split the
-- accepted setup portion only when the job and booking totals still match.
do $migration$
declare
 definition text:=pg_get_functiondef('public.create_completed_job_invoice_legacy(uuid)'::regprocedure);
 anchor text:='  insert into public.invoice_fees(';
begin
 if strpos(definition,anchor)=0 then raise exception 'Unexpected individual invoice constructor'; end if;
 execute replace(definition,anchor,$patch$
  if s.id is null then
   declare
    accepted jsonb;
    setup_tax bigint;
    setup_base bigint;
    paid bigint;
    refunded bigint;
    balance bigint;
   begin
    select rb.tax_snapshot,rb.amount_paid_cents,rb.refunded_cents,rb.balance_due_cents
    into accepted,paid,refunded,balance from public.bookings rb
    where rb.business_id=j.business_id and rb.job_id=j.id and rb.total_cents=v_total
      and rb.tax_cents=v_tax and rb.discount_cents=v_discount
      and rb.balance_due_cents=v_total-coalesce(rb.amount_paid_cents,0)+coalesce(rb.refunded_cents,0)
      and not exists(select 1 from public.mixed_checkout_payment_state m where m.booking_id=rb.id);
    if accepted#>'{setupService,selected}'='true'::jsonb or (
      accepted#>'{setupService,selected}' is null
      and jsonb_typeof(accepted#>'{setupService,pricesByCategory}')='object'
      and jsonb_typeof(accepted#>'{setupService,minimumChargeCents}')='number') then
     select (line->>'taxCents')::bigint,
       (line->>'amountCents')::bigint-case when accepted#>>'{settings,displayMode}'='inclusive'
          then (line->>'taxCents')::bigint else 0 end
     into setup_tax,setup_base from jsonb_array_elements(accepted->'lines') line
     where line->>'id'='rental_setup_service'
       and (line->>'amountCents')::bigint=(accepted#>>'{setupService,feeCents}')::bigint;
     if setup_base between 0 and v_sub-v_discount and setup_tax between 0 and v_tax then
      update public.invoices set amount_paid_cents=coalesce(paid,0),amount_refunded_cents=coalesce(refunded,0),
       balance_due_cents=balance where id=v_invoice_id and business_id=j.business_id;
      update public.invoice_line_items li set unit_price_cents=unit_price_cents-setup_base,
       line_subtotal_cents=line_subtotal_cents-setup_base,tax_amount_cents=tax_amount_cents-setup_tax,
       line_total_cents=line_total_cents-setup_base-setup_tax
      where li.invoice_id=v_invoice_id and li.business_id=j.business_id;
      insert into public.invoice_line_items(business_id,invoice_id,name_snapshot,description_snapshot,
       quantity,unit_type_snapshot,unit_price_cents,discount_type,discount_value,line_discount_cents,
       is_taxable,tax_rate_basis_points,line_subtotal_cents,tax_amount_cents,line_total_cents,tax_provider_metadata)
      values(j.business_id,v_invoice_id,accepted#>>'{setupService,name}',accepted#>>'{setupService,description}',
       1,'service',setup_base,'none',0,0,setup_tax>0,coalesce((accepted#>>'{settings,manualTaxRateBasisPoints}')::int,0),
       setup_base,setup_tax,setup_base+setup_tax,jsonb_build_object('serviceId','rental_setup_service'));
     end if;
    end if;
   end;
  end if;

  insert into public.invoice_fees($patch$);
end;
$migration$;
notify pgrst,'reload schema';
commit;
