begin;

-- Rental bookings store subtotal_cents as rental principal; accepted setup is a
-- separate purchased line.  Reconcile the invoice against their combined
-- subtotal without rewriting the immutable booking snapshot.
do $migration$
declare
  definition text:=pg_get_functiondef('public.create_mixed_booking_invoice(uuid,uuid)'::regprocedure);
begin
  definition:=replace(definition,
    $old$b.subtotal_cents is distinct from (
  s.rental_subtotal_cents+case when payment.accepted_quote#>'{setupService,selected}'='true'::jsonb
   then (payment.accepted_quote#>>'{setupService,feeCents}')::bigint else 0 end)$old$,
    'b.subtotal_cents is distinct from s.rental_subtotal_cents');
  definition:=replace(definition,
    $old$is distinct from b.subtotal_cents
   or b.total_cents is distinct from (b.subtotal_cents+b.delivery_fee_cents-b.discount_cents+case when display_mode='exclusive' then b.tax_cents else 0 end)$old$,
    $new$is distinct from (b.subtotal_cents+case when payment.accepted_quote#>'{setupService,selected}'='true'::jsonb then (payment.accepted_quote#>>'{setupService,feeCents}')::bigint else 0 end)
   or b.total_cents is distinct from (b.subtotal_cents+case when payment.accepted_quote#>'{setupService,selected}'='true'::jsonb then (payment.accepted_quote#>>'{setupService,feeCents}')::bigint else 0 end+b.delivery_fee_cents-b.discount_cents+case when display_mode='exclusive' then b.tax_cents else 0 end)$new$);
  definition:=replace(definition,
    'subtotal_cents=b.subtotal_cents,discount_total_cents=b.discount_cents',
    'subtotal_cents=(b.subtotal_cents+case when payment.accepted_quote#>''{setupService,selected}''=''true''::jsonb then (payment.accepted_quote#>>''{setupService,feeCents}'')::bigint else 0 end),discount_total_cents=b.discount_cents');
  if definition=pg_get_functiondef('public.create_mixed_booking_invoice(uuid,uuid)'::regprocedure) then
    raise exception 'Mixed invoice subtotal correction did not match deployed function';
  end if;
  execute definition;
end;
$migration$;

notify pgrst,'reload schema';
commit;
