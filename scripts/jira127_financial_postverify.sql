-- Run with a read-only production connection after applying #127.
select version,name from supabase_migrations.schema_migrations
where version='20261209000700';
select policyname,tablename from pg_policies
where schemaname='public' and tablename in ('invoices','invoice_line_items','payments','price_book_items','job_pricing_snapshots')
order by tablename,policyname;
select has_function_privilege('authenticated','public.technician_record_job_payment(uuid,bigint,text,timestamptz,text,text)','execute') as employee_collection_grant,
       has_function_privilege('anon','public.technician_record_job_payment(uuid,bigint,text,timestamptz,text,text)','execute') as anonymous_collection_grant;
