begin;

-- Production may still have the proportional tax check even after the
-- application switched percentage deposits to principal-only allocation.
-- Preserve every other check and any newer changes to the reservation RPC.
do $migration$
declare
 definition text:=pg_get_functiondef('public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)'::regprocedure);
 old_tax text:=$old$(p_quote#>>'{paymentAllocation,eligibleTaxCents}')::bigint=round(deposit::numeric*tax/nullif(total,0))$old$;
 old_charge text:=$old$(p_quote#>>'{paymentAllocation,eligibleChargeCents}')::bigint=deposit-round(deposit::numeric*tax/nullif(total,0))$old$;
 new_tax text:=$new$(p_quote#>>'{paymentAllocation,eligibleTaxCents}')::bigint=case when deposit=total then tax else 0 end$new$;
 new_charge text:=$new$(p_quote#>>'{paymentAllocation,eligibleChargeCents}')::bigint=deposit-case when deposit=total then tax else 0 end$new$;
begin
 if strpos(definition,new_tax)>0 and strpos(definition,new_charge)>0 then
  return;
 end if;
 if strpos(definition,old_tax)=0 or strpos(definition,old_charge)=0 then
  raise exception 'Unexpected mixed checkout payment allocation contract';
 end if;
 definition:=replace(replace(definition,old_tax,new_tax),old_charge,new_charge);
 execute definition;
end;
$migration$;

notify pgrst,'reload schema';
commit;
