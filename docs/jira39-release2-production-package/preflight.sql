-- READ ONLY. Execute in the target production database before any migration.
select table_schema,table_name from information_schema.tables where table_schema='public'
and table_name in ('booking_amendment_revisions','booking_amendment_acceptances',
'booking_amendment_financial_snapshots','booking_amendment_financial_adjustments',
'booking_amendment_refund_intents','booking_amendment_fulfillment_revisions',
'booking_change_audit','inventory_reservations','payments','payment_refunds') order by table_name;

select n.nspname as schema_name,p.proname,pg_get_function_identity_arguments(p.oid) as arguments,
has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
has_function_privilege('service_role',p.oid,'EXECUTE') as service_role_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('commit_booking_amendment_setup',
'lock_booking_financial_operations','claim_completed_job_payment_operation',
'claim_booking_amendment_refund_intent','commit_booking_amendment_setup_derived') order by p.proname;

select table_schema,table_name,column_name,data_type from information_schema.columns
where table_schema='public' and table_name in ('booking_amendment_financial_snapshots',
'booking_amendment_financial_adjustments','booking_amendment_refund_intents') order by table_name,ordinal_position;

-- Detect the known timestamp collisions without assuming an execution ledger.
select to_regclass('public.booking_amendment_financial_snapshots') is not null as evidence_table_present,
to_regclass('public.booking_amendment_financial_adjustments') is not null as adjustment_table_present,
to_regprocedure('public.lock_booking_financial_operations(uuid,uuid)') is not null as lock_function_present;
