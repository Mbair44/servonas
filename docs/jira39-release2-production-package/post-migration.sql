-- READ ONLY post-migration verification.
select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as identity,
has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
has_function_privilege('service_role',p.oid,'EXECUTE') as service_role_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('commit_booking_amendment_setup',
'lock_booking_financial_operations','claim_completed_job_payment_operation',
'claim_booking_amendment_refund_intent','commit_booking_amendment_setup_derived') order by p.proname;

select business_id,revision_id,count(*) from public.booking_amendment_financial_adjustments
group by business_id,revision_id having count(*)>1;
select business_id,revision_id,payment_id,count(*) from public.booking_amendment_refund_intents
group by business_id,revision_id,payment_id having count(*)>1;
select id,business_id,total_cents,balance_due_cents from public.bookings
where balance_due_cents<0 or balance_due_cents>total_cents;

-- Feature gates are application configuration, not SQL. Confirm they are unset/false:
-- TICKET39_AMENDMENT_COMMIT_ENABLED=false
-- TICKET39_REFUND_EXECUTION_ENABLED=false
-- TICKET39_REFUND_DISPATCH_ENABLED=false
