\set ON_ERROR_STOP on
\set tenant_a '12700000-0000-0000-0000-000000000001'
\set tenant_b '12700000-0000-0000-0000-000000000002'
\set owner_id '12700000-0000-0000-0000-000000000011'
\set collector_id '12700000-0000-0000-0000-000000000014'
\set other_tenant_id '12700000-0000-0000-0000-000000000016'
\set customer_a '12700000-0000-0000-0000-000000000021'
\set customer_b '12700000-0000-0000-0000-000000000022'
\set job_a '12700000-0000-0000-0000-000000000061'
\set job_b '12700000-0000-0000-0000-000000000032'
\set tech_collector '12700000-0000-0000-0000-000000000041'
\set invoice_partial '12700000-0000-0000-0000-000000000061'

begin;
select set_config('request.jwt.claim.sub',:'owner_id',true);
insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values (:'owner_id','authenticated','authenticated','127-owner@jira127.invalid','x','{}','{}',now(),now()),
       (:'collector_id','authenticated','authenticated','127-collector@jira127.invalid','x','{}','{}',now(),now()),
       (:'other_tenant_id','authenticated','authenticated','127-other@jira127.invalid','x','{}','{}',now(),now())
on conflict (id) do nothing;
insert into public.businesses(id,name,slug,business_model)
values (:'tenant_a','Jira 127 Tenant A','jira127-a','services'),
       (:'tenant_b','Jira 127 Tenant B','jira127-b','services')
on conflict (id) do nothing;
insert into public.business_members(business_id,user_id,role)
values (:'tenant_a',:'owner_id','owner'),
       (:'tenant_a',:'collector_id','staff'),
       (:'tenant_b',:'other_tenant_id','owner')
on conflict do nothing;
insert into public.customers(id,business_id,first_name,last_name,created_by)
values (:'customer_a',:'tenant_a','Synthetic','Collector',:'owner_id'),
       (:'customer_b',:'tenant_b','Other','Tenant',:'other_tenant_id')
on conflict (id) do nothing;
insert into public.technician_profiles(id,business_id,member_user_id,employee_id,display_name,is_active,is_technician,can_be_assigned_jobs,can_collect_cash_check,created_by,updated_by)
select :'tech_collector',:'tenant_a',:'collector_id',e.id,'Collector',true,true,true,true,:'owner_id',:'owner_id'
from public.employees e
where e.business_id=:'tenant_a' and e.auth_user_id=:'collector_id'
on conflict (id) do nothing;
insert into public.jobs(id,business_id,customer_id,title,status,created_by,is_deleted)
values (:'job_a',:'tenant_a',:'customer_a','Synthetic authorized collection','scheduled',:'owner_id',false)
on conflict (id) do nothing;
select set_config('request.jwt.claim.sub',:'other_tenant_id',true);
insert into public.jobs(id,business_id,customer_id,title,status,created_by,is_deleted)
values (:'job_b',:'tenant_b',:'customer_b','Other tenant job','scheduled',:'other_tenant_id',false)
on conflict (id) do nothing;
select set_config('request.jwt.claim.sub',:'owner_id',true);
insert into public.invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,grand_total_cents,amount_paid_cents,balance_due_cents,allow_partial_payments,minimum_partial_payment_cents,created_by,updated_by)
values (:'invoice_partial',:'tenant_a','J127-CONCURRENT',:'customer_a',:'job_a','sent','Synthetic concurrent','USD',10000,0,10000,true,100,:'owner_id',:'owner_id')
on conflict (id) do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub',:'owner_id',true);
select public.set_job_primary_technician(:'job_a',:'tech_collector');
commit;
