begin;

-- Accepted package quote component lines omit discountCents when no discount
-- applies. Treat that omitted field as zero so valid package lines are not
-- filtered out of the completed-job invoice.
do $migration$
declare
  definition text:=pg_get_functiondef('public.create_mixed_booking_invoice(uuid,uuid)'::regprocedure);
begin
  definition:=replace(definition,
    'select sum((t->>''discountCents'')::bigint) from jsonb_array_elements(snapshot->''lines'') t',
    'select sum(coalesce((t->>''discountCents'')::bigint,0)) from jsonb_array_elements(snapshot->''lines'') t');
  if definition=pg_get_functiondef('public.create_mixed_booking_invoice(uuid,uuid)'::regprocedure) then
    raise exception 'Mixed invoice discount-null correction did not match deployed function';
  end if;
  execute definition;
end;
$migration$;

notify pgrst,'reload schema';
commit;
