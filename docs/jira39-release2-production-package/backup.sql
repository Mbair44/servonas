-- READ ONLY backup preparation. Matthew should export these result sets before execution.
select pg_get_functiondef(p.oid) as function_definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('commit_booking_amendment_setup',
'claim_completed_job_payment_operation','lock_booking_financial_operations',
'claim_booking_amendment_refund_intent','commit_booking_amendment_setup_derived');

select * from public.booking_amendment_financial_adjustments where false;
select * from public.booking_amendment_refund_intents where false;
select * from public.booking_amendment_fulfillment_revisions where false;
