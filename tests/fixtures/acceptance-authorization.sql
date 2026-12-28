-- Run after collection-seed.sql on the disposable rehearsal database only.
\set ON_ERROR_STOP on
begin;
set local search_path=public,extensions;
create function pg_temp.a(text) returns uuid language sql immutable as
 $$select md5('jira127-full-collection:'||$1)::uuid$$;
insert into jobs(id,business_id,customer_id,title,status,starts_at,ends_at,subtotal,tax_amount,booking_source,payment_status)
 select pg_temp.a('zero-job'),business_id,customer_id,'Synthetic zero','scheduled',now()+interval '2 days',
  now()+interval '3 days',0,0,'dashboard','unpaid' from jobs where id=pg_temp.a('job');
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub',pg_temp.a('actor')::text,true);
do $$ declare s jsonb; begin
 s:=technician_operational_payment_summary_v2(pg_temp.a('job'));
 if technician_operational_payment_summary_v2(pg_temp.a('zero-job'))->>'payment_state' is distinct from 'no_payment_required'
 then raise exception 'Zero-dollar job misclassified'; end if;
 if s->>'reason'='access_denied' or s ? 'total_cents' or s ? 'balance_due_cents'
  then raise exception 'Owner indicator access or redaction failed: %',s; end if;
end $$;
select set_config('request.jwt.claim.sub',pg_temp.a('collector')::text,true);
do $$ declare s jsonb; begin
 s:=technician_operational_payment_summary_v2(pg_temp.a('job'));
 if s->>'reason'='access_denied' then raise exception 'Assigned collector denied'; end if;
end $$;
select set_config('request.jwt.claim.sub',pg_temp.a('outsider')::text,true);
do $$ begin
 if technician_operational_payment_summary_v2(pg_temp.a('job'))->>'reason' is distinct from 'access_denied'
 then raise exception 'Cross tenant indicator allowed'; end if;
end $$;
insert into business_notifications(business_id,type,category,title,body,dedupe_key)
 values(pg_temp.a('business'),'payment_failed','payments','Synthetic','Restricted','acceptance-test');
insert into business_notifications(business_id,type,category,title,body,dedupe_key)
 values(pg_temp.a('business'),'checkout_tax_failure','system','Synthetic tax','Restricted','acceptance-tax-test');
select set_config('request.jwt.claim.sub',pg_temp.a('actor')::text,true);
insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 values(pg_temp.a('manager'),'acceptance-manager@example.test','{}','{}',now(),now());
insert into business_members(business_id,user_id,role) values(pg_temp.a('business'),pg_temp.a('manager'),'manager');
select set_config('request.jwt.claim.sub',pg_temp.a('manager')::text,true);
do $$ begin
 if public.can_manage_ordinary_financials(pg_temp.a('business'))
 then raise exception 'Manager financial access must default off'; end if;
end $$;
select set_config('request.jwt.claim.sub',pg_temp.a('actor')::text,true);
select set_employee_financial_permission(pg_temp.a('business'),id,true) from employees
 where business_id=pg_temp.a('business') and auth_user_id=pg_temp.a('manager');
select set_config('request.jwt.claim.sub',pg_temp.a('manager')::text,true);
do $$ begin
 if not public.can_manage_ordinary_financials(pg_temp.a('business'))
 then raise exception 'Manager grant missing'; end if;
end $$;
select set_config('request.jwt.claim.sub',pg_temp.a('actor')::text,true);
select set_employee_financial_permission(pg_temp.a('business'),id,false) from employees
 where business_id=pg_temp.a('business') and auth_user_id=pg_temp.a('manager');
select set_config('request.jwt.claim.sub',pg_temp.a('manager')::text,true);
do $$ begin
 if public.can_manage_ordinary_financials(pg_temp.a('business'))
 then raise exception 'Manager revocation failed for existing identity'; end if;
end $$;
-- The disposable bootstrap does not inherit Supabase default table grants.
grant select on business_notifications to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub',pg_temp.a('collector')::text,true);
do $$ begin
 if exists(select 1 from business_notifications where dedupe_key in ('acceptance-test','acceptance-tax-test'))
 then raise exception 'Financial notification exposed to collector'; end if;
end $$;
select set_config('request.jwt.claim.sub',pg_temp.a('actor')::text,true);
do $$ begin
 if (select count(*) from business_notifications where dedupe_key in ('acceptance-test','acceptance-tax-test'))<>2
 then raise exception 'Owner financial notification denied'; end if;
end $$;
reset role;
rollback;
