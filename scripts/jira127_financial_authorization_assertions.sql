-- Jira #127 PostgreSQL authorization assertions. Run after supabase db reset.
\set ON_ERROR_STOP on
do $$
declare
  fn text;
  signature text;
  routine oid;
  expected text[] := array[
    'public.financial_dashboard_summary(uuid,date)',
    'public.financial_collected_payment_details(uuid)',
    'public.financial_collected_payments(uuid)',
    'public.sales_performance_summary(uuid,date,date)',
    'public.sales_performance_details(uuid,date,date)'
  ];
  policies text[];
begin
  foreach signature in array expected loop
    routine:=to_regprocedure(signature);
    if routine is null then raise exception 'FAIL: expected financial RPC missing: %',signature; end if;
    if (select prosecdef from pg_proc where oid=routine) then raise exception 'FAIL: financial RPC unexpectedly became SECURITY DEFINER: %',signature; end if;
    if not has_function_privilege('authenticated',routine,'EXECUTE')
       or not has_function_privilege('service_role',routine,'EXECUTE') then
      raise exception 'FAIL: financial RPC grants changed: %',signature;
    end if;
  end loop;
  select pg_get_functiondef(to_regprocedure('public.financial_collected_payments(uuid)')) into fn;
  if fn not like '%financial_collected_payment_details(p_business_id)%'
     or fn ilike '%from public.payments%' or fn ilike '%from public.bookings%' then
    raise exception 'FAIL: financial_collected_payments no longer delegates to its protected details RPC';
  end if;
  select pg_get_functiondef(p.oid) into fn
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='technician_record_job_payment'
    and pg_get_function_identity_arguments(p.oid)='p_job_id uuid, p_amount bigint, p_method text, p_received_at timestamp with time zone, p_reference text, p_key text';
  if fn is null or fn not like '%can_collect_assigned_job_payment%' or fn not like '%idempotency_key%' then
    raise exception 'FAIL: protected collection RPC is missing authorization or idempotency checks';
  end if;
  select pg_get_functiondef(p.oid) into fn
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='technician_collection_summary';
  if fn is null or fn like '%grand_total_cents%' or fn like '%invoice_number%' then
    raise exception 'FAIL: employee collection summary exposes invoice totals or identifiers';
  end if;
  select array_agg(policyname order by policyname) into policies
  from pg_policies where schemaname='public' and tablename in ('invoices','invoice_line_items','payments','price_book_items','job_pricing_snapshots')
    and (policyname ilike '%assigned technician%' or policyname ilike '%assigned technicians%');
  if policies is not null then raise exception 'FAIL: assignment-based financial policy remains: %', policies; end if;
  if not has_table_privilege('authenticated','public.invoices','select') then raise exception 'FAIL: expected table privilege inspection failed'; end if;
  raise notice 'PASS: Jira #127 financial RPC, policy, and grant assertions';
end $$;
