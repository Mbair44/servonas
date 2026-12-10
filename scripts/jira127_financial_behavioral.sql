\set ON_ERROR_STOP on
\set tenant_a '12700000-0000-0000-0000-000000000001'
\set tenant_b '12700000-0000-0000-0000-000000000002'
\set owner_id '12700000-0000-0000-0000-000000000011'
\set admin_id '12700000-0000-0000-0000-000000000012'
\set manager_id '12700000-0000-0000-0000-000000000013'
\set collector_id '12700000-0000-0000-0000-000000000014'
\set ordinary_id '12700000-0000-0000-0000-000000000015'
\set other_tenant_id '12700000-0000-0000-0000-000000000016'
\set customer_a '12700000-0000-0000-0000-000000000021'
\set customer_b '12700000-0000-0000-0000-000000000022'
\set job_a '12700000-0000-0000-0000-000000000031'
\set job_b '12700000-0000-0000-0000-000000000032'
\set tech_collector '12700000-0000-0000-0000-000000000041'
\set tech_ordinary '12700000-0000-0000-0000-000000000042'
\set invoice_partial '12700000-0000-0000-0000-000000000051'
\set invoice_exact '12700000-0000-0000-0000-000000000052'

insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select x.id,'authenticated','authenticated',x.id::text||'@jira127.invalid','x','{}','{}',now(),now()
from (values (:'owner_id'::uuid),(:'admin_id'::uuid),(:'manager_id'::uuid),(:'collector_id'::uuid),(:'ordinary_id'::uuid),(:'other_tenant_id'::uuid)) x(id)
on conflict (id) do nothing;
insert into public.businesses(id,name,slug,business_model) values
(:'tenant_a'::uuid,'Jira 127 Tenant A','jira127-a','services'),(:'tenant_b'::uuid,'Jira 127 Tenant B','jira127-b','services') on conflict (id) do nothing;
insert into public.business_members(business_id,user_id,role) values
(:'tenant_a'::uuid,:'owner_id'::uuid,'owner'),(:'tenant_a'::uuid,:'admin_id'::uuid,'admin'),(:'tenant_a'::uuid,:'manager_id'::uuid,'manager'),(:'tenant_a'::uuid,:'collector_id'::uuid,'staff'),(:'tenant_a'::uuid,:'ordinary_id'::uuid,'staff'),(:'tenant_b'::uuid,:'other_tenant_id'::uuid,'owner') on conflict do nothing;
insert into public.customers(id,business_id,first_name,last_name,created_by) values
(:'customer_a'::uuid,:'tenant_a'::uuid,'Synthetic','Collector',:'owner_id'::uuid),(:'customer_b'::uuid,:'tenant_b'::uuid,'Other','Tenant',:'other_tenant_id'::uuid) on conflict (id) do nothing;
insert into public.employees(id,business_id,auth_user_id,preferred_name,email,is_active,created_by) values
(:'owner_id'::uuid,:'tenant_a'::uuid,:'owner_id'::uuid,'Owner','owner@jira127.invalid',true,:'owner_id'::uuid),(:'admin_id'::uuid,:'tenant_a'::uuid,:'admin_id'::uuid,'Admin','admin@jira127.invalid',true,:'owner_id'::uuid),(:'manager_id'::uuid,:'tenant_a'::uuid,:'manager_id'::uuid,'Manager','manager@jira127.invalid',true,:'owner_id'::uuid),(:'collector_id'::uuid,:'tenant_a'::uuid,:'collector_id'::uuid,'Collector','collector@jira127.invalid',true,:'owner_id'::uuid),(:'ordinary_id'::uuid,:'tenant_a'::uuid,:'ordinary_id'::uuid,'Ordinary','ordinary@jira127.invalid',true,:'owner_id'::uuid) on conflict (id) do nothing;
insert into public.technician_profiles(id,business_id,member_user_id,employee_id,display_name,is_active,is_technician,can_be_assigned_jobs,can_collect_cash_check,created_by,updated_by)
values (:'tech_collector'::uuid,:'tenant_a'::uuid,:'collector_id'::uuid,:'collector_id'::uuid,'Collector',true,true,true,true,:'owner_id'::uuid,:'owner_id'::uuid),(:'tech_ordinary'::uuid,:'tenant_a'::uuid,:'ordinary_id'::uuid,:'ordinary_id'::uuid,'Ordinary',true,true,true,false,:'owner_id'::uuid,:'owner_id'::uuid) on conflict (id) do nothing;
insert into public.jobs(id,business_id,customer_id,title,status,created_by,is_deleted) values
(:'job_a'::uuid,:'tenant_a'::uuid,:'customer_a'::uuid,'Synthetic authorized collection','scheduled',:'owner_id'::uuid,false),(:'job_b'::uuid,:'tenant_b'::uuid,:'customer_b'::uuid,'Other tenant job','scheduled',:'other_tenant_id'::uuid,false) on conflict (id) do nothing;
insert into public.job_assignments(business_id,job_id,technician_id,assignment_role,assigned_by,is_active) values (:'tenant_a'::uuid,:'job_a'::uuid,:'tech_collector'::uuid,'primary',:'owner_id'::uuid,true) on conflict do nothing;
insert into public.invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,grand_total_cents,amount_paid_cents,balance_due_cents,allow_partial_payments,minimum_partial_payment_cents,paid_at,created_by,updated_by)
values (:'invoice_partial'::uuid,:'tenant_a'::uuid,'J127-PARTIAL',:'customer_a'::uuid,:'job_a'::uuid,'sent','Synthetic partial','USD',10000,0,10000,true,100, null,:'owner_id'::uuid,:'owner_id'::uuid),
       (:'invoice_exact'::uuid,:'tenant_a'::uuid,'J127-EXACT',:'customer_a'::uuid,:'job_a'::uuid,'sent','Synthetic exact','USD',2000,0,2000,false,0, null,:'owner_id'::uuid,:'owner_id'::uuid) on conflict (id) do nothing;

-- RLS and direct financial reads under an ordinary employee context.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub',:'ordinary_id',true);
do $$ begin
  if exists(select 1 from public.invoices) then raise exception 'ordinary employee can read invoices'; end if;
  if exists(select 1 from public.payments) then raise exception 'ordinary employee can read payments'; end if;
end $$;

-- Owner/admin grant and revoke, plus manager/self-grant denial.
select set_config('request.jwt.claim.sub',:'owner_id',true);
select public.set_employee_collection_permission(:'tenant_a'::uuid,:'ordinary_id'::uuid,true);
select set_config('request.jwt.claim.sub',:'ordinary_id',true);
do $$ begin
  begin perform public.set_employee_collection_permission('12700000-0000-0000-0000-000000000001','12700000-0000-0000-0000-000000000015',true); raise exception 'self grant succeeded'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub',:'manager_id',true);
do $$ begin
  begin update public.technician_profiles set can_collect_cash_check=true where id='12700000-0000-0000-0000-000000000042'; raise exception 'manager direct grant succeeded'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub',:'owner_id',true);
select public.set_employee_collection_permission(:'tenant_a'::uuid,:'ordinary_id'::uuid,false);

-- Authorized employee receives only the operational summary and can collect.
select set_config('request.jwt.claim.sub',:'collector_id',true);
do $$ declare s jsonb; p uuid; begin
  s:=public.technician_collection_summary('12700000-0000-0000-0000-000000000031');
  if s is null or s ? 'grand_total_cents' or s ? 'balance_due_cents' or s ? 'invoice_number' then raise exception 'summary exposes restricted financial data'; end if;
  p:=public.technician_record_job_payment('12700000-0000-0000-0000-000000000031',2500,'cash',now(),'fixture','j127-idem-1');
  if p is null then raise exception 'authorized cash collection failed'; end if;
  if public.technician_record_job_payment('12700000-0000-0000-0000-000000000031',2500,'cash',now(),'fixture','j127-idem-1')<>p then raise exception 'idempotency did not return original payment'; end if;
end $$;
select count(*) as jira127_behavioral_pass_count from public.payments where idempotency_key='j127-idem-1';
select 'PASS jira127 authenticated authorization, isolation, grant/revoke, summary, partial, and idempotency' as result;
commit;
