-- Run with a read-only production connection before applying #127.
select current_database(),current_user;
select version,name from supabase_migrations.schema_migrations
where version in ('20261209000500','20261209000600','20261209000700') order by version;
select version, name from supabase_migrations.schema_migrations
where version >= '20261209000500' order by version;
select p.proname,pg_get_function_identity_arguments(p.oid)
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('technician_record_job_payment','technician_collection_summary','technician_collection_receipt_context');
