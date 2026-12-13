begin;

-- The application retains per-product setup allocations for audit and
-- fulfillment. The existing mixed reservation/invoice RPC contract also
-- requires one aggregate service line for its booking-level reconciliation.
-- Normalize only inside the locked RPC boundary; client quotes and signed
-- identities remain unchanged.
do $migration$
declare
 definition text:=pg_get_functiondef('public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)'::regprocedure);
 anchor text:=E'begin\n if p_business is null';
 replacement text:=$patch$
begin
 if p_quote#>'{setupService,selected}'='true'::jsonb
    and not exists(select 1 from jsonb_array_elements(p_quote#>'{snapshot,lines}') x where x->>'id'='rental_setup_service')
    and exists(select 1 from jsonb_array_elements(p_quote#>'{snapshot,lines}') x where starts_with(x->>'id','rental_setup_service:')) then
   p_quote:=jsonb_set(p_quote,'{snapshot,lines}',(
     select coalesce(jsonb_agg(x.line order by x.ordinal) filter (where not starts_with(x.line->>'id','rental_setup_service:')),'[]'::jsonb)
       ||jsonb_build_array(jsonb_build_object(
         'id','rental_setup_service',
         'amountCents',sum((x.line->>'amountCents')::bigint),
         'taxable',bool_or(coalesce((x.line->>'taxable')::boolean,false)),
         'discountEligible',false,
         'discountCents',sum((x.line->>'discountCents')::bigint),
         'taxCents',sum((x.line->>'taxCents')::bigint),
         'taxableBasisCents',sum((x.line->>'taxableBasisCents')::bigint),
         'taxCode',null,
         'providerDetails',null))
     from jsonb_array_elements(p_quote#>'{snapshot,lines}') with ordinality x(line,ordinal)
   ),true);
 end if;
 if p_business is null
$patch$;
begin
 if strpos(definition,anchor)=0 then raise exception 'Unexpected mixed checkout RPC contract'; end if;
 execute replace(definition,anchor,rtrim(replacement));
end;
$migration$;

notify pgrst,'reload schema';
commit;
