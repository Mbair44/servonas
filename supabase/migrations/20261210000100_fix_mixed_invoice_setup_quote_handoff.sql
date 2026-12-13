begin;

-- The accepted mixed quote stores setupService at the quote root while its
-- financial lines remain under snapshot.lines.  The prior invoice patch read
-- setupService from snapshot, so purchased setup tax was omitted and the
-- mixed invoice reconciliation rejected valid package bookings.
do $migration$
declare
  definition text:=pg_get_functiondef('public.create_mixed_booking_invoice(uuid,uuid)'::regprocedure);
begin
  if position('snapshot#>''{setupService,selected}''' in definition)=0 then
    raise exception 'Unexpected mixed invoice setup contract';
  end if;
  definition:=replace(definition,
    'snapshot#>''{setupService,selected}''',
    'payment.accepted_quote#>''{setupService,selected}''');
  definition:=replace(definition,
    'snapshot#>>''{setupService,feeCents}''',
    'payment.accepted_quote#>>''{setupService,feeCents}''');
  definition:=replace(definition,
    'snapshot#>>''{setupService,name}''',
    'payment.accepted_quote#>>''{setupService,name}''');
  definition:=replace(definition,
    'snapshot#>>''{setupService,description}''',
    'payment.accepted_quote#>>''{setupService,description}''');
  execute definition;
end;
$migration$;

notify pgrst,'reload schema';
commit;
