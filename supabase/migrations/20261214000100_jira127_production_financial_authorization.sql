begin;

-- Correct the authorization predicate in the already-deployed financial
-- function contracts without replaying or editing their historical migration.
-- The function definitions are read from the live schema so their return
-- contracts and query logic remain unchanged.
do $$
declare
  r record;
  definition text;
  corrected text;
begin
  for r in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.proname in (
        'financial_dashboard_summary',
        'financial_collected_payment_details',
        'financial_collected_payments',
        'sales_performance_summary',
        'sales_performance_details'
      )
  loop
    definition:=pg_get_functiondef(r.oid);
    corrected:=replace(definition, 'array[''owner'',''admin'',''manager'']', 'array[''owner'',''admin'']');
    corrected:=replace(corrected, 'array[''owner'', ''admin'', ''manager'']', 'array[''owner'', ''admin'']');
    if corrected=definition then
      raise exception 'Jira #127 authorization predicate not found in function %', r.oid;
    end if;
    execute corrected;
  end loop;
end $$;

notify pgrst,'reload schema';
commit;
