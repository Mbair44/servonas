begin;

do $migration$
declare
  definition text := pg_get_functiondef('public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)'::regprocedure);
  original text := 'p_quote#>''{snapshot,setupService}'' is distinct from nullif(p_quote->''setupService'',''null''::jsonb)';
  corrected text := 'nullif(p_quote#>''{snapshot,setupService}'',''null''::jsonb) is distinct from nullif(p_quote->''setupService'',''null''::jsonb)';
  occurrences integer;
  updated text;
begin
  occurrences := (length(definition) - length(replace(definition, original, ''))) / length(original);
  if occurrences = 0 and (length(definition) - length(replace(definition, corrected, ''))) / length(corrected) = 1 then
    return;
  end if;
  if occurrences <> 1 then
    raise exception 'Expected exactly one original setup-service comparison, found %', occurrences;
  end if;

  updated := replace(definition, original, corrected);
  if updated = definition or position(corrected in updated) = 0 then
    raise exception 'Setup-service comparison replacement was not applied';
  end if;

  execute updated;
end;
$migration$;

do $verify$
declare
  definition text := pg_get_functiondef('public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)'::regprocedure);
  original text := 'p_quote#>''{snapshot,setupService}'' is distinct from nullif(p_quote->''setupService'',''null''::jsonb)';
  corrected text := 'nullif(p_quote#>''{snapshot,setupService}'',''null''::jsonb) is distinct from nullif(p_quote->''setupService'',''null''::jsonb)';
begin
  if position(original in definition) <> 0 or position(corrected in definition) = 0 then
    raise exception 'Corrected setup-service comparison verification failed';
  end if;
end;
$verify$;

commit;
