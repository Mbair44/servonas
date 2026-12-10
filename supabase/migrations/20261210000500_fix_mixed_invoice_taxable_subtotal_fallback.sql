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
  if strpos(definition,'snapshot:=payment.accepted_quote->''snapshot'';')=0 then
    raise exception 'Mixed invoice snapshot initialization anchor missing';
  end if;
  if length(definition)-length(replace(definition,'(payment.accepted_quote->>''taxableSubtotalCents'')::bigint',''))
     <> length('(payment.accepted_quote->>''taxableSubtotalCents'')::bigint') then
    raise exception 'Expected exactly one taxable subtotal replacement anchor';
  end if;
  definition:=replace(definition,
    'snapshot:=payment.accepted_quote->''snapshot'';',
    $guard$snapshot:=payment.accepted_quote->'snapshot';
  if jsonb_typeof(snapshot->'lines') is distinct from 'array' or jsonb_array_length(snapshot->'lines')=0
     or (payment.accepted_quote ? 'taxableSubtotalCents' and jsonb_typeof(payment.accepted_quote->'taxableSubtotalCents')<>'number')
     or exists(select 1 from jsonb_array_elements(snapshot->'lines') line
               where not (line ? 'amountCents')
                  or jsonb_typeof(line->'amountCents')<>'number'
                  or not (line ? 'taxable')
                  or jsonb_typeof(line->'taxable')<>'boolean') then
    raise exception 'Ambiguous accepted taxable evidence' using errcode='22023';
  end if;$guard$);
  definition:=replace(definition,
    '(payment.accepted_quote->>''taxableSubtotalCents'')::bigint',
    $$case
      when payment.accepted_quote ? 'taxableSubtotalCents'
       and jsonb_typeof(payment.accepted_quote->'taxableSubtotalCents')='number'
        then (payment.accepted_quote->>'taxableSubtotalCents')::bigint
      else (select coalesce(sum(greatest(0,(line->>'amountCents')::bigint-coalesce((line->>'discountCents')::bigint,0))),0)
              from jsonb_array_elements(snapshot->'lines') line
              where (line->>'taxable')::boolean)
    end$$);
  if definition=pg_get_functiondef('public.create_mixed_booking_invoice(uuid,uuid)'::regprocedure) then
    raise exception 'Mixed invoice taxable subtotal correction did not match deployed function';
  end if;
  execute definition;
end;
$migration$;

notify pgrst,'reload schema';
commit;
