-- READ ONLY. Export this single result before applying combined.sql.
-- Matthew observed the pre-migration claim RPC definition_md5 as:
-- 816198144f739203017400a108eb17f7
with expected(signature) as (values
 ('public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text)'),
 ('public.claim_booking_amendment_refund_intent(uuid,uuid)'),
 ('public.commit_booking_amendment_setup(uuid,uuid,uuid,uuid,bigint,bigint,bigint,bigint,bigint,jsonb,text,jsonb,jsonb,bigint,bigint,bigint,bigint,bigint,bigint,bigint,text,text,uuid)'),
 ('public.commit_booking_amendment_setup_derived(uuid,uuid,uuid,uuid)'),
 ('public.lock_booking_financial_operations(uuid,uuid)'))
select e.signature,
       p.oid,
       pg_get_function_identity_arguments(p.oid) as identity_arguments,
       r.rolname as owner,
       p.prosecdef as security_definer,
       coalesce(p.proacl::text,'PUBLIC_DEFAULT') as acl,
       md5(pg_get_functiondef(p.oid)) as definition_md5,
       case when e.signature = 'public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text)'
            then '816198144f739203017400a108eb17f7' end as observed_original_md5,
       pg_get_functiondef(p.oid) as exact_definition
from expected e
left join lateral (select to_regprocedure(e.signature) as oid) q on true
left join pg_proc p on p.oid=q.oid
left join pg_roles r on r.oid=p.proowner;
