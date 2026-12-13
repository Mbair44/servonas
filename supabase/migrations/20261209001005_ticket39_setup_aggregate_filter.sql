begin;

do $migration$
declare
  definition text;
  old_block constant text := $$'amountCents',sum((x.line->>'amountCents')::bigint),
         'taxable',bool_or(coalesce((x.line->>'taxable')::boolean,false)),
         'discountEligible',false,
         'discountCents',sum((x.line->>'discountCents')::bigint),
         'taxCents',sum((x.line->>'taxCents')::bigint),
         'taxableBasisCents',sum((x.line->>'taxableBasisCents')::bigint),$$;
  new_block constant text := $$'amountCents',sum((x.line->>'amountCents')::bigint) filter (where starts_with(x.line->>'id','rental_setup_service:')),
         'taxable',bool_or(coalesce((x.line->>'taxable')::boolean,false)) filter (where starts_with(x.line->>'id','rental_setup_service:')),
         'discountEligible',false,
         'discountCents',sum((x.line->>'discountCents')::bigint) filter (where starts_with(x.line->>'id','rental_setup_service:')),
         'taxCents',sum((x.line->>'taxCents')::bigint) filter (where starts_with(x.line->>'id','rental_setup_service:')),
         'taxableBasisCents',sum((x.line->>'taxableBasisCents')::bigint) filter (where starts_with(x.line->>'id','rental_setup_service:')),$$;
begin
  definition := pg_get_functiondef('public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)'::regprocedure);
  if strpos(definition, old_block) = 0 then
    raise exception 'Unexpected setup aggregate definition';
  end if;
  execute replace(definition, old_block, new_block);
end
$migration$;

notify pgrst, 'reload schema';
commit;
