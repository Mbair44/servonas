begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

do $apply$
declare
  definition text;
  updated text;
  start_marker text := ' if nullif(p_quote#>''{snapshot,setupService}'',''null''::jsonb) is distinct from nullif(p_quote->''setupService'',''null''::jsonb)';
  end_marker text := ' if subtotal is distinct from (';
  replacement text := $replacement$
 if coalesce(p_quote#>'{snapshot,setupService,selected}'='true'::jsonb,false) is distinct from coalesce(p_quote#>'{setupService,selected}'='true'::jsonb,false)
 or (not coalesce(p_quote#>'{setupService,selected}'='true'::jsonb,false) and (coalesce((p_quote#>>'{snapshot,setupService,feeCents}')::bigint,0)<>0 or coalesce((p_quote#>>'{setupService,feeCents}')::bigint,0)<>0 or (select count(*) from jsonb_array_elements(coalesce(p_quote#>'{snapshot,lines}','[]'::jsonb)) x where x->>'id'='rental_setup_service')<>0))
 or (coalesce(p_quote#>'{setupService,selected}'='true'::jsonb,false) and (not coalesce(p_quote#>'{setupService,eligible}'='true'::jsonb and p_quote#>'{setupService,offered}'='true'::jsonb and p_quote#>>'{setupService,serviceId}'='rental_setup_service' and (p_quote#>>'{setupService,feeCents}')::bigint>=0,false) or (p_quote#>>'{snapshot,setupService,feeCents}')::bigint is distinct from (p_quote#>>'{setupService,feeCents}')::bigint or (select count(*) from jsonb_array_elements(coalesce(p_quote#>'{snapshot,lines}','[]'::jsonb)) x where x->>'id'='rental_setup_service')<>1 or (select (x->>'amountCents')::bigint from jsonb_array_elements(coalesce(p_quote#>'{snapshot,lines}','[]'::jsonb)) x where x->>'id'='rental_setup_service' limit 1) is distinct from (p_quote#>>'{setupService,feeCents}')::bigint)) then
   raise exception 'Accepted setup service does not reconcile.' using errcode='22023';
 end if;
$replacement$;
  start_pos integer;
  relative_end integer;
  end_pos integer;
  occurrences integer;
begin
  if to_regprocedure('public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)') is null then raise exception 'Target reservation RPC does not exist.'; end if;
  definition := pg_get_functiondef('public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)'::regprocedure);
  occurrences := (length(definition)-length(replace(definition,start_marker,'')))/length(start_marker);
  if occurrences<>1 then raise exception 'Expected exactly one setup reconciliation boundary; found %.',occurrences; end if;
  start_pos := strpos(definition,start_marker);
  relative_end := strpos(substring(definition from start_pos),end_marker);
  if start_pos=0 or relative_end=0 then raise exception 'Could not locate setup/subtotal reconciliation boundaries.'; end if;
  end_pos := start_pos+relative_end-1;
  updated := left(definition,start_pos-1)||replacement||substring(definition from end_pos);
  if updated=definition then raise exception 'RPC definition was not modified.'; end if;
  execute updated;
end;
$apply$;

do $validate$
declare
  definition text := pg_get_functiondef('public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)'::regprocedure);
  subtotal_marker text := 'if subtotal is distinct from (';
  subtotal_count integer;
begin
  subtotal_count := (length(definition)-length(replace(definition,subtotal_marker,'')))/length(subtotal_marker);
  if subtotal_count<>1 then raise exception 'Expected exactly one subtotal reconciliation condition; found %.',subtotal_count; end if;
  if position('Accepted setup service does not reconcile.' in definition)=0 or position('p_quote#>>''{snapshot,setupService,feeCents}''' in definition)=0 or position('p_quote#>>''{setupService,feeCents}''' in definition)=0 or position('rental_setup_service' in definition)=0 then raise exception 'Corrected setup reconciliation verification failed'; end if;
end;
$validate$;

notify pgrst,'reload schema';
commit;
