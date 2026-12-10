begin;

-- Older accepted mixed quotes do not carry taxableSubtotalCents at the quote
-- root. Derive the taxable subtotal from accepted line taxability and amounts;
-- never substitute the whole booking subtotal, which may include non-taxable
-- delivery or other charges. Migration 010004 establishes omitted discounts as
-- zero for this historical snapshot contract.
do $migration$
declare
  definition text:=pg_get_functiondef('public.create_mixed_booking_invoice(uuid,uuid)'::regprocedure);
begin
  definition:=replace(definition,
    '(payment.accepted_quote->>''taxableSubtotalCents'')::bigint',
    'coalesce((payment.accepted_quote->>''taxableSubtotalCents'')::bigint,(select sum(greatest(0,(line->>''amountCents'')::bigint-coalesce((line->>''discountCents'')::bigint,0))) from jsonb_array_elements(snapshot->''lines'') line where coalesce((line->>''taxable'')::boolean,false)))');
  if definition=pg_get_functiondef('public.create_mixed_booking_invoice(uuid,uuid)'::regprocedure) then
    raise exception 'Mixed invoice taxable subtotal correction did not match deployed function';
  end if;
  execute definition;
end;
$migration$;

notify pgrst,'reload schema';
commit;
