begin;

-- Percentage deposits contain charge principal only. Full-payment bookings retain tax. Previously accepted
-- quotes remain immutable and are returned before this validation runs.
do $migration$
declare
 definition text:=pg_get_functiondef('public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)'::regprocedure);
 tax_check text:=$old$(p_quote#>>'{paymentAllocation,eligibleTaxCents}')::bigint=round(deposit::numeric*tax/nullif(total,0))$old$;
 charge_check text:=$old$(p_quote#>>'{paymentAllocation,eligibleChargeCents}')::bigint=deposit-round(deposit::numeric*tax/nullif(total,0))$old$;
begin
 if strpos(definition,tax_check)=0 or strpos(definition,charge_check)=0 then
  raise exception 'Unexpected mixed checkout payment allocation contract';
 end if;
 definition:=replace(definition,tax_check,$new$(p_quote#>>'{paymentAllocation,eligibleTaxCents}')::bigint=case when deposit=total then tax else 0 end$new$);
 definition:=replace(definition,charge_check,$new$(p_quote#>>'{paymentAllocation,eligibleChargeCents}')::bigint=deposit-case when deposit=total then tax else 0 end$new$);
 execute definition;
end;
$migration$;

commit;
