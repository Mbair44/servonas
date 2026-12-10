begin;

do $migration$
declare
 definition text:=pg_get_functiondef('public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)'::regprocedure);
 anchor text:=E'if nullif(p_quote#>''{snapshot,setupService}'',''null''::jsonb) is distinct from nullif(p_quote->''setupService'',''null''::jsonb)';
 replacement text:=$patch$
if p_quote#>>'{snapshot,setupService,serviceId}' is distinct from p_quote#>>'{setupService,serviceId}'
 or p_quote#>>'{snapshot,setupService,selected}' is distinct from p_quote#>>'{setupService,selected}'
 or p_quote#>>'{snapshot,setupService,eligible}' is distinct from p_quote#>>'{setupService,eligible}'
 or p_quote#>>'{snapshot,setupService,feeCents}' is distinct from p_quote#>>'{setupService,feeCents}'
$patch$;
begin
 if strpos(definition,anchor)=0 then
  if strpos(definition,'Accepted setup service does not reconcile.')>0 then return; end if;
  raise exception 'Unexpected setup snapshot reconciliation contract';
 end if;
 execute replace(definition,anchor,rtrim(replacement));
end;
$migration$;

notify pgrst,'reload schema';
commit;
