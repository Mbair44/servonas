-- Jira #127 PostgreSQL authorization assertions. Run after supabase db reset.
\set ON_ERROR_STOP on
do $$
declare
  fn text;
  policies text[];
begin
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
