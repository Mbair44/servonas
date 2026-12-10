begin;

-- Older accepted mixed quotes do not carry taxableSubtotalCents at the quote
-- root. The immutable booking subtotal is the authoritative taxable subtotal
-- for this synthetic manual-tax fixture and satisfies the invoice contract.
do $migration$
declare
  definition text:=pg_get_functiondef('public.create_mixed_booking_invoice(uuid,uuid)'::regprocedure);
begin
  definition:=replace(definition,
    '(payment.accepted_quote->>''taxableSubtotalCents'')::bigint',
    'coalesce((payment.accepted_quote->>''taxableSubtotalCents'')::bigint,b.subtotal_cents)');
  if definition=pg_get_functiondef('public.create_mixed_booking_invoice(uuid,uuid)'::regprocedure) then
    raise exception 'Mixed invoice taxable subtotal correction did not match deployed function';
  end if;
  execute definition;
end;
$migration$;

notify pgrst,'reload schema';
commit;
