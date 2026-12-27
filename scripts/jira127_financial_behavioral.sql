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
begin;
select set_config('request.jwt.claim.sub',:'owner_id',true);
insert into public.technician_profiles(id,business_id,member_user_id,employee_id,display_name,is_active,is_technician,can_be_assigned_jobs,can_collect_cash_check,created_by,updated_by)
values (:'tech_collector'::uuid,:'tenant_a'::uuid,:'collector_id'::uuid,:'collector_employee_id'::uuid,'Collector',true,true,true,true,:'owner_id'::uuid,:'owner_id'::uuid),(:'tech_ordinary'::uuid,:'tenant_a'::uuid,:'ordinary_id'::uuid,:'ordinary_employee_id'::uuid,'Ordinary',true,true,true,false,:'owner_id'::uuid,:'owner_id'::uuid) on conflict (id) do nothing;
commit;
insert into public.jobs(id,business_id,customer_id,title,status,created_by,is_deleted) values
(:'job_a'::uuid,:'tenant_a'::uuid,:'customer_a'::uuid,'Synthetic authorized collection','scheduled',:'owner_id'::uuid,false),(:'job_b'::uuid,:'tenant_b'::uuid,:'customer_b'::uuid,'Other tenant job','scheduled',:'other_tenant_id'::uuid,false),(:'job_exact'::uuid,:'tenant_a'::uuid,:'customer_a'::uuid,'Synthetic exact collection','scheduled',:'owner_id'::uuid,false) on conflict (id) do nothing;
begin;
set local role authenticated;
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
from generate_series(101,109) n;
-- A nonzero standalone job without an invoice or booking has insufficient evidence.
update public.jobs set subtotal=1 where id='12700000-0000-0000-0000-000000000109';
insert into public.invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,grand_total_cents,deposit_required_cents,amount_paid_cents,balance_due_cents,paid_at,created_by,updated_by)
values
('12700000-0000-0000-0000-000000000201',:'tenant_a','J127-PAID',:'customer_a','12700000-0000-0000-0000-000000000102','paid','Paid','USD',1000,0,1000,0,now(),:'owner_id',:'owner_id'),
('12700000-0000-0000-0000-000000000202',:'tenant_a','J127-UNPAID',:'customer_a','12700000-0000-0000-0000-000000000103','sent','Unpaid','USD',1000,0,0,1000,null,:'owner_id',:'owner_id'),
('12700000-0000-0000-0000-000000000203',:'tenant_a','J127-DEPOSIT',:'customer_a','12700000-0000-0000-0000-000000000104','partially_paid','Deposit','USD',1000,300,300,700,null,:'owner_id',:'owner_id'),
('12700000-0000-0000-0000-000000000204',:'tenant_a','J127-ATTENTION',:'customer_a','12700000-0000-0000-0000-000000000106','draft','Office attention','USD',1000,0,0,1000,null,:'owner_id',:'owner_id'),
('12700000-0000-0000-0000-000000000205',:'tenant_a','J127-BEFORE',:'customer_a','12700000-0000-0000-0000-000000000107','sent','Deposit due','USD',1000,300,0,1000,null,:'owner_id',:'owner_id');
-- A fully paid presentation requires matching successful ledger evidence.
insert into public.payments(business_id,customer_id,invoice_id,job_id,provider,amount_cents,status,currency,paid_at,idempotency_key,payment_method_type,received_at)
values (:'tenant_a',:'customer_a','12700000-0000-0000-0000-000000000201',
 '12700000-0000-0000-0000-000000000102','offline',1000,'succeeded','USD',now(),'jira127-paid-fixture','cash',now());
insert into public.bookings(id,business_id,job_id,customer_id,status,rental_date,first_name,last_name,email,phone,address,city,zip_code,event_start_time,event_end_time,agreement_accepted_at,subtotal_cents,tax_cents,total_cents,amount_paid_cents,balance_due_cents)
values
('12700000-0000-0000-0000-000000000301',:'tenant_a','12700000-0000-0000-0000-000000000101',:'customer_a','paid','2099-11-01','Jira','Zero','zero@jira127.invalid','555-0101','1 Test Way','Mesa','85201','08:00','09:00',now(),0,0,0,0,0),
('12700000-0000-0000-0000-000000000302',:'tenant_a','12700000-0000-0000-0000-000000000108',:'customer_a','pending_payment','2099-11-02','Jira','Conflict','conflict@jira127.invalid','555-0102','2 Test Way','Mesa','85201','08:00','09:00',now(),1000,0,1000,0,1000);
insert into public.invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,grand_total_cents,amount_paid_cents,balance_due_cents,paid_at,created_by,updated_by)
values ('12700000-0000-0000-0000-000000000206',:'tenant_a','J127-CONFLICT',:'customer_a','12700000-0000-0000-0000-000000000108','paid','Conflicting paid invoice','USD',1000,1000,0,now(),:'owner_id',:'owner_id');
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub',:'owner_id',true);
select public.set_job_primary_technician('12700000-0000-0000-0000-000000000103'::uuid,:'tech_ordinary'::uuid);
commit;

-- A signed-in employee can receive operational status without collection rights.
begin;
set local role authenticated;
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
      ('12700000-0000-0000-0000-000000000105'::uuid,'no_payment_required'),
      ('12700000-0000-0000-0000-000000000106'::uuid,'office_attention_required'),
      ('12700000-0000-0000-0000-000000000107'::uuid,'payment_required_before_delivery'),
      ('12700000-0000-0000-0000-000000000108'::uuid,'financial_state_unavailable'),
      ('12700000-0000-0000-0000-000000000109'::uuid,'financial_state_unavailable')
    ) states(id,expected)
  loop
    v_state:=public.technician_operational_payment_summary_v2(v_job)->>'payment_state';
    if v_state is distinct from v_expected then
      raise exception 'v2 payment state for %: expected %, got %',v_job,v_expected,v_state;
    end if;
  end loop;
end $$;
commit;

-- Direct table access may be denied by grants or filtered by RLS.
-- Exercise both modes without granting additional financial privileges.
create function pg_temp.j127_can_read_any(p_table text) returns boolean
language plpgsql security invoker as $$
declare found_row boolean;
begin
 execute format('select exists(select 1 from public.%I)',p_table) into found_row;
 return found_row;
exception when insufficient_privilege then return false;
end $$;
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub',:'ordinary_id',true);
do $$ begin
 if pg_temp.j127_can_read_any('invoices') or pg_temp.j127_can_read_any('payments')
   or pg_temp.j127_can_read_any('estimates') then raise exception 'ordinary employee can read financial rows'; end if;
end $$;
select set_config('request.jwt.claim.sub',:'manager_id',true);
do $$ begin
 if pg_temp.j127_can_read_any('invoices') or pg_temp.j127_can_read_any('payments')
   or pg_temp.j127_can_read_any('price_book_items') or pg_temp.j127_can_read_any('estimates')
 then raise exception 'manager-only account can read restricted financial rows'; end if;
end $$;
select set_config('request.jwt.claim.sub',:'owner_id',true);
do $$ begin
 if not public.can_manage_ordinary_financials('12700000-0000-0000-0000-000000000001')
 then raise exception 'owner financial authorization missing'; end if;
 if has_table_privilege(current_user,'public.invoices','select') and not pg_temp.j127_can_read_any('invoices')
 then raise exception 'owner cannot read permitted financial invoice'; end if;
end $$;
select set_config('request.jwt.claim.sub',:'admin_id',true);
do $$ begin
 if not public.can_manage_ordinary_financials('12700000-0000-0000-0000-000000000001')
 then raise exception 'admin financial authorization missing'; end if;
 if has_table_privilege(current_user,'public.invoices','select') and not pg_temp.j127_can_read_any('invoices')
 then raise exception 'admin cannot read permitted financial invoice'; end if;
end $$;

-- Inspect mutation results as the fixture owner. RPCs still evaluate the
-- current JWT subject, and the financial write triggers remain active.
-- Direct authenticated table access was tested above.
reset role;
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
end $$;
set local role authenticated;
do $$ begin
 if pg_temp.j127_can_read_any('invoices') or pg_temp.j127_can_read_any('payments')
 then raise exception 'collector has direct financial visibility'; end if;
end $$;
reset role;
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
select 'PASS jira127 authenticated authorization, isolation, grant/revoke, summary, partial, and idempotency' as result;
commit;
