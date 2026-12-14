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
\set job_exact '12700000-0000-0000-0000-000000000033'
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
-- business_members_sync_employee provisions these employee identities.
select id as collector_employee_id
from public.employees
where business_id=:'tenant_a'::uuid and auth_user_id=:'collector_id'::uuid
\gset
select id as ordinary_employee_id
from public.employees
where business_id=:'tenant_a'::uuid and auth_user_id=:'ordinary_id'::uuid
\gset
insert into public.technician_profiles(id,business_id,member_user_id,employee_id,display_name,is_active,is_technician,can_be_assigned_jobs,can_collect_cash_check,created_by,updated_by)
values (:'tech_collector'::uuid,:'tenant_a'::uuid,:'collector_id'::uuid,:'collector_employee_id'::uuid,'Collector',true,true,true,true,:'owner_id'::uuid,:'owner_id'::uuid),(:'tech_ordinary'::uuid,:'tenant_a'::uuid,:'ordinary_id'::uuid,:'ordinary_employee_id'::uuid,'Ordinary',true,true,true,false,:'owner_id'::uuid,:'owner_id'::uuid) on conflict (id) do nothing;
insert into public.jobs(id,business_id,customer_id,title,status,created_by,is_deleted) values
(:'job_a'::uuid,:'tenant_a'::uuid,:'customer_a'::uuid,'Synthetic authorized collection','scheduled',:'owner_id'::uuid,false),(:'job_b'::uuid,:'tenant_b'::uuid,:'customer_b'::uuid,'Other tenant job','scheduled',:'other_tenant_id'::uuid,false),(:'job_exact'::uuid,:'tenant_a'::uuid,:'customer_a'::uuid,'Synthetic exact collection','scheduled',:'owner_id'::uuid,false) on conflict (id) do nothing;
begin;
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub',:'owner_id',true);
select public.set_job_primary_technician(:'job_a'::uuid,:'tech_collector'::uuid);
commit;
insert into public.invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,grand_total_cents,amount_paid_cents,balance_due_cents,allow_partial_payments,minimum_partial_payment_cents,paid_at,created_by,updated_by)
values (:'invoice_partial'::uuid,:'tenant_a'::uuid,'J127-PARTIAL',:'customer_a'::uuid,:'job_a'::uuid,'sent','Synthetic partial','USD',10000,0,10000,true,100, null,:'owner_id'::uuid,:'owner_id'::uuid),
       (:'invoice_exact'::uuid,:'tenant_a'::uuid,'J127-EXACT',:'customer_a'::uuid,:'job_exact'::uuid,'sent','Synthetic exact','USD',2000,0,2000,false,100, null,:'owner_id'::uuid,:'owner_id'::uuid) on conflict (id) do nothing;

-- Separate deterministic jobs cover each v2 state without altering collection fixtures.
insert into public.jobs(id,business_id,customer_id,title,status,created_by,is_deleted)
select ('12700000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,:'tenant_a'::uuid,:'customer_a'::uuid,
       'Jira 127 payment state '||n,'scheduled',:'owner_id'::uuid,false
from generate_series(101,108) n;
insert into public.invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,grand_total_cents,deposit_required_cents,amount_paid_cents,balance_due_cents,paid_at,created_by,updated_by)
values
('12700000-0000-0000-0000-000000000201',:'tenant_a','J127-PAID',:'customer_a','12700000-0000-0000-0000-000000000102','paid','Paid','USD',1000,0,1000,0,now(),:'owner_id',:'owner_id'),
('12700000-0000-0000-0000-000000000202',:'tenant_a','J127-UNPAID',:'customer_a','12700000-0000-0000-0000-000000000103','sent','Unpaid','USD',1000,0,0,1000,null,:'owner_id',:'owner_id'),
('12700000-0000-0000-0000-000000000203',:'tenant_a','J127-DEPOSIT',:'customer_a','12700000-0000-0000-0000-000000000104','partially_paid','Deposit','USD',1000,300,300,700,null,:'owner_id',:'owner_id'),
('12700000-0000-0000-0000-000000000204',:'tenant_a','J127-ATTENTION',:'customer_a','12700000-0000-0000-0000-000000000106','draft','Office attention','USD',1000,0,0,1000,null,:'owner_id',:'owner_id'),
('12700000-0000-0000-0000-000000000205',:'tenant_a','J127-BEFORE',:'customer_a','12700000-0000-0000-0000-000000000107','sent','Deposit due','USD',1000,300,0,1000,null,:'owner_id',:'owner_id');
insert into public.bookings(id,business_id,job_id,customer_id,status,rental_date,first_name,last_name,email,phone,address,city,zip_code,event_start_time,event_end_time,agreement_accepted_at,subtotal_cents,tax_cents,total_cents,amount_paid_cents,balance_due_cents)
values
('12700000-0000-0000-0000-000000000301',:'tenant_a','12700000-0000-0000-0000-000000000101',:'customer_a','paid','2099-11-01','Jira','Zero','zero@jira127.invalid','555-0101','1 Test Way','Mesa','85201','08:00','09:00',now(),0,0,0,0,0),
('12700000-0000-0000-0000-000000000302',:'tenant_a','12700000-0000-0000-0000-000000000108',:'customer_a','pending_payment','2099-11-02','Jira','Conflict','conflict@jira127.invalid','555-0102','2 Test Way','Mesa','85201','08:00','09:00',now(),1000,0,1000,0,1000);
insert into public.invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,grand_total_cents,amount_paid_cents,balance_due_cents,paid_at,created_by,updated_by)
values ('12700000-0000-0000-0000-000000000206',:'tenant_a','J127-CONFLICT',:'customer_a','12700000-0000-0000-0000-000000000108','paid','Conflicting paid invoice','USD',1000,1000,0,now(),:'owner_id',:'owner_id');
begin;
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub',:'owner_id',true);
select public.set_job_primary_technician('12700000-0000-0000-0000-000000000103'::uuid,:'tech_ordinary'::uuid);
commit;

-- A signed-in employee can receive operational status without collection rights.
begin;
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub',:'ordinary_id',true);
do $$ declare s jsonb; begin
  s:=public.technician_operational_payment_summary_v2('12700000-0000-0000-0000-000000000031');
  if s->>'payment_state' is distinct from 'financial_state_unavailable'
     or (s->>'collection_authorized')::boolean is distinct from false then
    raise exception 'unassigned employee received financial status';
  end if;
  s:=public.technician_operational_payment_summary_v2('12700000-0000-0000-0000-000000000103');
  if s->>'payment_state' is distinct from 'outstanding_balance'
     or (s->>'collection_authorized')::boolean is distinct from false then
    raise exception 'assigned employee without collection permission lost operational status';
  end if;
end $$;
select set_config('request.jwt.claim.sub',:'collector_id',true);
do $$ declare s jsonb; begin
  s:=public.technician_operational_payment_summary_v2('12700000-0000-0000-0000-000000000031');
  if s->>'payment_state' is distinct from 'outstanding_balance'
     or (s->>'collection_authorized')::boolean is distinct from true
     or (s->>'authorized_amount_cents')::bigint is distinct from 10000 then
    raise exception 'assigned collector summary is incorrect';
  end if;
  s:=public.technician_operational_payment_summary_v2('12700000-0000-0000-0000-000000000032');
  if s->>'payment_state' is distinct from 'financial_state_unavailable'
     or (s->>'collection_authorized')::boolean is distinct from false then
    raise exception 'cross-tenant financial state was exposed';
  end if;
end $$;
commit;

-- Authenticated owner payment-state matrix across independent jobs.
begin;
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
-- The payment-state matrix covers jobs not assigned to the collector.
-- Exercise their financial states as the authenticated tenant owner; employee
-- assignment and collection authorization are asserted above.
select set_config('request.jwt.claim.sub',:'owner_id',true);
do $$ declare
  v_state text; v_job uuid; v_expected text;
begin
  for v_job,v_expected in
    select id,expected from (values
      ('12700000-0000-0000-0000-000000000101'::uuid,'no_payment_required'),
      ('12700000-0000-0000-0000-000000000102'::uuid,'fully_paid'),
      ('12700000-0000-0000-0000-000000000103'::uuid,'outstanding_balance'),
      ('12700000-0000-0000-0000-000000000104'::uuid,'outstanding_balance'),
      ('12700000-0000-0000-0000-000000000105'::uuid,'financial_state_unavailable'),
      ('12700000-0000-0000-0000-000000000106'::uuid,'office_attention_required'),
      ('12700000-0000-0000-0000-000000000107'::uuid,'payment_required_before_delivery'),
      ('12700000-0000-0000-0000-000000000108'::uuid,'financial_state_unavailable')
    ) states(id,expected)
  loop
    v_state:=public.technician_operational_payment_summary_v2(v_job)->>'payment_state';
    if v_state is distinct from v_expected then
      raise exception 'v2 payment state for %: expected %, got %',v_job,v_expected,v_state;
    end if;
  end loop;
end $$;
commit;

-- RLS and direct financial reads under an ordinary employee context.
begin;
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub',:'ordinary_id',true);
do $$ begin
  if exists(select 1 from public.invoices) then raise exception 'ordinary employee can read invoices'; end if;
  if exists(select 1 from public.payments) then raise exception 'ordinary employee can read payments'; end if;
  if exists(select 1 from public.estimates) then raise exception 'ordinary employee can read estimates'; end if;
end $$;
select set_config('request.jwt.claim.sub',:'manager_id',true);
do $$ begin
  if exists(select 1 from public.invoices) or exists(select 1 from public.payments)
     or exists(select 1 from public.price_book_items) or exists(select 1 from public.estimates)
  then raise exception 'manager-only account can read restricted financial rows'; end if;
end $$;
do $$ declare v_today date; v_denied boolean;
begin
  if current_user<>'authenticated' or auth.role() is distinct from 'authenticated'
     or auth.uid() is distinct from '12700000-0000-0000-0000-000000000013'::uuid then
    raise exception 'manager denial assertion is not running as the authenticated manager (db_role=%, jwt_role=%, uid=%)',current_user,auth.role(),auth.uid();
  end if;
  v_today:=(now() at time zone coalesce((select timezone from public.businesses where id='12700000-0000-0000-0000-000000000001'),'UTC'))::date;
  v_denied:=false; begin perform public.financial_dashboard_summary('12700000-0000-0000-0000-000000000001',v_today); exception when insufficient_privilege then v_denied:=true; end;
  if not v_denied then raise exception 'manager invoked financial_dashboard_summary'; end if;
  v_denied:=false; begin perform public.financial_collected_payment_details('12700000-0000-0000-0000-000000000001'); exception when insufficient_privilege then v_denied:=true; end;
  if not v_denied then raise exception 'manager invoked financial_collected_payment_details'; end if;
  v_denied:=false; begin perform public.financial_collected_payments('12700000-0000-0000-0000-000000000001'); exception when insufficient_privilege then v_denied:=true; end;
  if not v_denied then raise exception 'manager invoked financial_collected_payments'; end if;
  v_denied:=false; begin perform public.sales_performance_summary('12700000-0000-0000-0000-000000000001',v_today,v_today); exception when insufficient_privilege then v_denied:=true; end;
  if not v_denied then raise exception 'manager invoked sales_performance_summary'; end if;
  v_denied:=false; begin perform public.sales_performance_details('12700000-0000-0000-0000-000000000001',v_today,v_today); exception when insufficient_privilege then v_denied:=true; end;
  if not v_denied then raise exception 'manager invoked sales_performance_details'; end if;
end $$;
select set_config('request.jwt.claim.sub',:'owner_id',true);
do $$ declare v_today date;
begin
  v_today:=(now() at time zone coalesce((select timezone from public.businesses where id='12700000-0000-0000-0000-000000000001'),'UTC'))::date;
  perform public.financial_dashboard_summary('12700000-0000-0000-0000-000000000001',v_today);
  perform public.financial_collected_payment_details('12700000-0000-0000-0000-000000000001');
  perform public.financial_collected_payments('12700000-0000-0000-0000-000000000001');
  perform public.sales_performance_summary('12700000-0000-0000-0000-000000000001',v_today,v_today);
  perform public.sales_performance_details('12700000-0000-0000-0000-000000000001',v_today,v_today);
end $$;
do $$ begin
  if not exists(select 1 from public.invoices where id='12700000-0000-0000-0000-000000000051')
  then raise exception 'owner cannot read financial invoice'; end if;
end $$;
select set_config('request.jwt.claim.sub',:'admin_id',true);
do $$ declare v_today date;
begin
  v_today:=(now() at time zone coalesce((select timezone from public.businesses where id='12700000-0000-0000-0000-000000000001'),'UTC'))::date;
  perform public.financial_dashboard_summary('12700000-0000-0000-0000-000000000001',v_today);
  perform public.financial_collected_payment_details('12700000-0000-0000-0000-000000000001');
  perform public.financial_collected_payments('12700000-0000-0000-0000-000000000001');
  perform public.sales_performance_summary('12700000-0000-0000-0000-000000000001',v_today,v_today);
  perform public.sales_performance_details('12700000-0000-0000-0000-000000000001',v_today,v_today);
end $$;
do $$ begin
  if not exists(select 1 from public.invoices where id='12700000-0000-0000-0000-000000000051')
  then raise exception 'admin cannot read financial invoice'; end if;
end $$;
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
do $$ declare v_today date;
begin
  v_today:=(now() at time zone coalesce((select timezone from public.businesses where id='12700000-0000-0000-0000-000000000001'),'UTC'))::date;
  perform public.financial_dashboard_summary('12700000-0000-0000-0000-000000000001',v_today);
  perform public.financial_collected_payment_details('12700000-0000-0000-0000-000000000001');
  perform public.financial_collected_payments('12700000-0000-0000-0000-000000000001');
  perform public.sales_performance_summary('12700000-0000-0000-0000-000000000001',v_today,v_today);
  perform public.sales_performance_details('12700000-0000-0000-0000-000000000001',v_today,v_today);
end $$;
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);

-- Owner/admin grant and revoke, plus manager/self-grant denial.
select set_config('request.jwt.claim.sub',:'owner_id',true);
select public.set_employee_collection_permission(:'tenant_a'::uuid,:'ordinary_employee_id'::uuid,true);
select set_config('request.jwt.claim.sub',:'ordinary_id',true);
do $$ begin
  begin perform public.set_employee_collection_permission('12700000-0000-0000-0000-000000000001',(select id from public.employees where business_id='12700000-0000-0000-0000-000000000001' and auth_user_id=auth.uid()),true); raise exception 'self grant succeeded'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub',:'manager_id',true);
do $$ begin
  begin
    update public.technician_profiles set can_collect_cash_check=false where id='12700000-0000-0000-0000-000000000042';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub',:'owner_id',true);
do $$ begin
  if (select can_collect_cash_check from public.technician_profiles where id='12700000-0000-0000-0000-000000000042') is distinct from true then raise exception 'manager revoked collection permission'; end if;
end $$;
select public.set_employee_collection_permission(:'tenant_a'::uuid,:'ordinary_employee_id'::uuid,false);
do $$ begin
  if (select can_collect_cash_check from public.technician_profiles where id='12700000-0000-0000-0000-000000000042') is distinct from false then raise exception 'collection permission was not revoked'; end if;
end $$;
select set_config('request.jwt.claim.sub',:'manager_id',true);
do $$ begin
  begin
    update public.technician_profiles set can_collect_cash_check=true where id='12700000-0000-0000-0000-000000000042';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub',:'owner_id',true);
do $$ begin
  if (select can_collect_cash_check from public.technician_profiles where id='12700000-0000-0000-0000-000000000042') is distinct from false then raise exception 'manager granted collection permission'; end if;
end $$;
select set_config('request.jwt.claim.sub',:'admin_id',true);
select public.set_employee_collection_permission(:'tenant_a'::uuid,:'ordinary_employee_id'::uuid,true);
do $$ begin
  if (select can_collect_cash_check from public.technician_profiles where id='12700000-0000-0000-0000-000000000042') is distinct from true then raise exception 'admin grant did not persist'; end if;
end $$;
select public.set_employee_collection_permission(:'tenant_a'::uuid,:'ordinary_employee_id'::uuid,false);
do $$ begin
  if (select can_collect_cash_check from public.technician_profiles where id='12700000-0000-0000-0000-000000000042') is distinct from false then raise exception 'admin revoke did not persist'; end if;
end $$;
select set_config('request.jwt.claim.sub',:'owner_id',true);
select public.set_job_primary_technician(:'job_exact'::uuid,:'tech_collector'::uuid);
select set_config('request.jwt.claim.sub',:'ordinary_id',true);
do $$ begin
  if public.can_collect_assigned_job_payment('12700000-0000-0000-0000-000000000001','12700000-0000-0000-0000-000000000031') then raise exception 'unassigned or revoked employee can collect'; end if;
end $$;

-- Authorized employee receives only the operational summary and can collect.
-- Reject unauthorized and cross-tenant writes before any valid collection.
select set_config('request.jwt.claim.sub',:'ordinary_id',true);
do $$ begin
  begin
    perform public.technician_record_job_payment('12700000-0000-0000-0000-000000000031',100,'cash',now(),'unauthorized','j127-unauthorized');
    raise exception 'unauthorized employee recorded payment';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub',:'collector_id',true);
do $$ begin
  begin
    perform public.technician_record_job_payment('12700000-0000-0000-0000-000000000032',100,'cash',now(),'cross tenant','j127-cross-tenant');
    raise exception 'cross-tenant collection succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub',:'owner_id',true);
select public.set_employee_collection_permission(:'tenant_a'::uuid,:'collector_employee_id'::uuid,false);
select set_config('request.jwt.claim.sub',:'collector_id',true);
do $$ begin
  if public.can_collect_assigned_job_payment('12700000-0000-0000-0000-000000000001','12700000-0000-0000-0000-000000000031') is distinct from false then
    raise exception 'existing authenticated session retained revoked collection authority';
  end if;
  begin
    perform public.technician_record_job_payment('12700000-0000-0000-0000-000000000031',100,'cash',now(),'revoked','j127-revoked');
    raise exception 'revoked employee recorded payment';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub',:'owner_id',true);
do $$ begin
  if exists(select 1 from public.payments where idempotency_key in ('j127-unauthorized','j127-cross-tenant','j127-revoked')) then
    raise exception 'rejected payment mutated the ledger';
  end if;
  if (select balance_due_cents from public.invoices where id='12700000-0000-0000-0000-000000000051') is distinct from 10000 then
    raise exception 'rejected payment mutated invoice balance';
  end if;
  if (select can_collect_cash_check from public.technician_profiles where id='12700000-0000-0000-0000-000000000041') is distinct from false then
    raise exception 'permission revocation did not persist';
  end if;
  if not exists(select 1 from public.business_activity where business_id='12700000-0000-0000-0000-000000000001'
    and action='employee_collection_permission_revoked' and actor_user_id='12700000-0000-0000-0000-000000000011'
    and entity_type='employee' and entity_id=(select employee_id from public.technician_profiles where id='12700000-0000-0000-0000-000000000041')
    and created_at is not null) then raise exception 'revoke audit attribution missing'; end if;
end $$;
select public.set_employee_collection_permission(:'tenant_a'::uuid,:'collector_employee_id'::uuid,true);
do $$ begin
  if not exists(select 1 from public.business_activity where business_id='12700000-0000-0000-0000-000000000001'
    and action='employee_collection_permission_granted' and actor_user_id='12700000-0000-0000-0000-000000000011'
    and entity_type='employee' and entity_id=(select employee_id from public.technician_profiles where id='12700000-0000-0000-0000-000000000041')
    and created_at is not null) then raise exception 'grant audit attribution missing'; end if;
end $$;
select set_config('request.jwt.claim.sub',:'collector_id',true);
do $$ declare s jsonb; p uuid; begin
  s:=public.technician_collection_summary('12700000-0000-0000-0000-000000000031');
  if s is null or s ? 'grand_total_cents' or s ? 'balance_due_cents' or s ? 'invoice_number' then raise exception 'summary exposes restricted financial data'; end if;
  p:=public.technician_record_job_payment('12700000-0000-0000-0000-000000000031',2500,'cash',now(),'fixture','j127-idem-1');
  if p is null then raise exception 'authorized cash collection failed'; end if;
  begin
    perform public.technician_record_job_payment('12700000-0000-0000-0000-000000000031',50,'cash',now(),'below minimum','j127-below-minimum');
    raise exception 'below-minimum payment succeeded';
  exception when check_violation then null;
  end;
  begin
    perform public.technician_record_job_payment('12700000-0000-0000-0000-000000000031',7501,'cash',now(),'overpayment','j127-overpayment');
    raise exception 'overpayment succeeded';
  exception when check_violation then null;
  end;
  if public.technician_record_job_payment('12700000-0000-0000-0000-000000000031',2500,'cash',now(),'fixture','j127-idem-1') is distinct from p then raise exception 'idempotency did not return original payment'; end if;
  p:=public.technician_record_job_payment('12700000-0000-0000-0000-000000000031',7500,'check',now(),'remaining balance','j127-remaining');
  if p is null then raise exception 'remaining balance collection failed'; end if;
  if public.technician_collection_summary('12700000-0000-0000-0000-000000000032') is not null then raise exception 'cross-tenant collection summary exposed'; end if;
  begin
    perform public.technician_record_job_payment('12700000-0000-0000-0000-000000000033',1000,'cash',now(),'fixture','j127-exact-rejected');
    raise exception 'partial collection of exact-payment invoice succeeded';
  exception when check_violation then null;
  end;
  p:=public.technician_record_job_payment('12700000-0000-0000-0000-000000000033',2000,'check',now(),'fixture','j127-exact-paid');
  if p is null then raise exception 'exact payment was not recorded'; end if;
  if exists(select 1 from public.invoices) or exists(select 1 from public.payments) then raise exception 'collector has direct financial visibility'; end if;
end $$;
select set_config('request.jwt.claim.sub',:'owner_id',true);
do $$ begin
  if (select count(*) from public.payments where business_id='12700000-0000-0000-0000-000000000001' and idempotency_key='j127-idem-1') is distinct from 1 then raise exception 'idempotent payment count mismatch'; end if;
  if (select amount_paid_cents from public.invoices where id='12700000-0000-0000-0000-000000000051') is distinct from 10000 or (select balance_due_cents from public.invoices where id='12700000-0000-0000-0000-000000000051') is distinct from 0 then raise exception 'full payment did not reconcile'; end if;
  if (select allow_partial_payments from public.invoices where id='12700000-0000-0000-0000-000000000052') is distinct from false then raise exception 'exact-payment invoice permits partial payments'; end if;
  if (select status from public.invoices where id='12700000-0000-0000-0000-000000000052') is distinct from 'paid' or (select balance_due_cents from public.invoices where id='12700000-0000-0000-0000-000000000052') is distinct from 0 then raise exception 'exact payment did not settle invoice'; end if;
  if (select count(*) from public.payments where business_id='12700000-0000-0000-0000-000000000001' and idempotency_key in ('j127-idem-1','j127-remaining','j127-exact-paid')) is distinct from 3 then raise exception 'persisted behavioral payment count mismatch'; end if;
  if exists(select 1 from public.payments where business_id='12700000-0000-0000-0000-000000000001' and idempotency_key='j127-exact-rejected') then raise exception 'rejected partial payment persisted'; end if;
end $$;
select count(*) as jira127_behavioral_pass_count from public.payments where idempotency_key in ('j127-idem-1','j127-exact-paid');
do $$ declare fn text; begin
  select pg_get_functiondef(p.oid) into fn from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='technician_operational_payment_summary_for_operation_v1'
     and pg_get_function_identity_arguments(p.oid)='p_operation_id uuid';
  if fn is null or fn not like '%rental_operation_assignments%' or fn not like '%business_members%' or fn not like '%jobs%' then
    raise exception 'operation-aware payment summary is missing live assignment, membership, or job/tenant checks';
  end if;
  if not has_function_privilege('authenticated','public.technician_operational_payment_summary_for_operation_v1(uuid)','execute')
     or has_function_privilege('anon','public.technician_operational_payment_summary_for_operation_v1(uuid)','execute') then
    raise exception 'operation-aware payment summary grants are unsafe';
  end if;
end $$;
select 'PASS jira127 authenticated authorization, isolation, grant/revoke, summary, partial, and idempotency' as result;
commit;
