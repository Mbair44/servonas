-- Read-only post-migration checks. Run as a database owner in the target environment.
select 'attempt_guard' as check_name,
 position('reconciliation_required' in pg_get_functiondef('public.claim_rental_deposit_attempt(uuid,uuid,text,bigint)'::regprocedure))>0
 and position('claim_p0_booking_checkout' in pg_get_functiondef('public.claim_rental_deposit_attempt(uuid,uuid,text,bigint)'::regprocedure))>0 as passed
union all
select 'finish_guard',
 position('reconciliation_required' in pg_get_functiondef('public.finish_rental_deposit_attempt(uuid,uuid,uuid,text,timestamptz,boolean,boolean)'::regprocedure))>0
 and position('claim_p0_booking_checkout' in pg_get_functiondef('public.finish_rental_deposit_attempt(uuid,uuid,uuid,text,timestamptz,boolean,boolean)'::regprocedure))>0
union all
select 'reconciliation_trigger',exists(select 1 from pg_trigger where tgname='rental_deposit_reconciliation_revocation' and tgrelid='public.bookings'::regclass and tgenabled<>'D')
union all
select 'service_only_rpc',not has_function_privilege('authenticated','public.claim_rental_deposit_attempt(uuid,uuid,text,bigint)','execute')
 and not has_function_privilege('anon','public.finish_rental_deposit_attempt(uuid,uuid,uuid,text,timestamptz,boolean,boolean)','execute')
 and has_function_privilege('service_role','public.claim_rental_deposit_attempt(uuid,uuid,text,bigint)','execute')
union all
select 'revocation_claim_service_only',has_function_privilege('service_role','public.claim_rental_deposit_revocations(uuid,uuid,integer)','execute')
 and not has_function_privilege('authenticated','public.claim_rental_deposit_revocations(uuid,uuid,integer)','execute')
 and not has_function_privilege('anon','public.claim_rental_deposit_revocations(uuid,uuid,integer)','execute')
union all
select 'one_active_attempt',not exists(select 1 from public.rental_deposit_checkout_attempts where retired_at is null group by booking_id having count(*)>1)
union all
select 'fee_cap',not exists(select 1 from public.platform_fee_cycles where reserved_cents<0 or captured_cents<0 or reserved_cents+captured_cents>cap_cents);
-- Pending revocations require operational review if retries persist.
select outcome,count(*) from public.rental_deposit_session_revocations group by outcome order by outcome nulls first;
