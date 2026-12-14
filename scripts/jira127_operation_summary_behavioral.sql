\set ON_ERROR_STOP on
-- Isolated operation-aware payment summary fixtures. Everything, including auth
-- identities and trigger-created rows, is rolled back when this script completes.
begin;

insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select id,'authenticated','authenticated',label||'@jira127-operation.invalid','x','{}','{}',now(),now()
from (values
 ('12730000-0000-0000-0000-000000000011'::uuid,'owner'),
 ('12730000-0000-0000-0000-000000000014'::uuid,'delivery'),
 ('12730000-0000-0000-0000-000000000015'::uuid,'pickup'),
 ('12730000-0000-0000-0000-000000000016'::uuid,'collector'),
 ('12730000-0000-0000-0000-000000000017'::uuid,'unassigned'),
 ('12730000-0000-0000-0000-000000000018'::uuid,'inactive-profile'),
 ('12730000-0000-0000-0000-000000000019'::uuid,'inactive-employee'),
 ('12730000-0000-0000-0000-000000000020'::uuid,'removed-member'),
 ('12730000-0000-0000-0000-000000000021'::uuid,'tenant-b-owner')
) u(id,label)
on conflict(id) do nothing;

insert into public.businesses(id,name,slug,business_model) values
 ('12730000-0000-0000-0000-000000000001','J127 Operation Fixture A','j127-operation-a','services'),
 ('12730000-0000-0000-0000-000000000002','J127 Operation Fixture B','j127-operation-b','services')
on conflict(id) do nothing;
insert into public.business_members(business_id,user_id,role) values
 ('12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000011','owner'),
 ('12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000014','staff'),
 ('12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000015','staff'),
 ('12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000016','staff'),
 ('12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000017','staff'),
 ('12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000018','staff'),
 ('12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000019','staff'),
 ('12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000020','staff'),
 ('12730000-0000-0000-0000-000000000002','12730000-0000-0000-0000-000000000021','owner')
on conflict do nothing;
insert into public.customers(id,business_id,first_name,last_name,created_by) values
 ('12730000-0000-0000-0000-000000000031','12730000-0000-0000-0000-000000000001','Fixture','A','12730000-0000-0000-0000-000000000011'),
 ('12730000-0000-0000-0000-000000000032','12730000-0000-0000-0000-000000000002','Fixture','B','12730000-0000-0000-0000-000000000021')
on conflict(id) do nothing;

-- Business-member synchronization creates the employee identities used here.
insert into public.technician_profiles(id,business_id,member_user_id,employee_id,display_name,is_active,is_technician,can_be_assigned_jobs,can_collect_cash_check,created_by,updated_by)
select x.profile_id,'12730000-0000-0000-0000-000000000001',x.user_id,e.id,x.label,true,true,true,x.collect,'12730000-0000-0000-0000-000000000011','12730000-0000-0000-0000-000000000011'
from (values
 ('12730000-0000-0000-0000-000000000041'::uuid,'12730000-0000-0000-0000-000000000014'::uuid,'Delivery',false),
 ('12730000-0000-0000-0000-000000000042'::uuid,'12730000-0000-0000-0000-000000000015'::uuid,'Pickup',false),
 ('12730000-0000-0000-0000-000000000043'::uuid,'12730000-0000-0000-0000-000000000016'::uuid,'Collector',true),
 ('12730000-0000-0000-0000-000000000044'::uuid,'12730000-0000-0000-0000-000000000017'::uuid,'Unassigned',false),
 ('12730000-0000-0000-0000-000000000045'::uuid,'12730000-0000-0000-0000-000000000018'::uuid,'Inactive profile',false),
 ('12730000-0000-0000-0000-000000000046'::uuid,'12730000-0000-0000-0000-000000000019'::uuid,'Inactive employee',false),
 ('12730000-0000-0000-0000-000000000047'::uuid,'12730000-0000-0000-0000-000000000020'::uuid,'Removed member',false)
) x(profile_id,user_id,label,collect)
join public.employees e on e.business_id='12730000-0000-0000-0000-000000000001' and e.auth_user_id=x.user_id
on conflict(id) do nothing;
insert into public.technician_profiles(id,business_id,member_user_id,employee_id,display_name,is_active,is_technician,can_be_assigned_jobs,can_collect_cash_check,created_by,updated_by)
select '12730000-0000-0000-0000-000000000048','12730000-0000-0000-0000-000000000002',e.auth_user_id,e.id,'Tenant B employee',true,true,true,false,'12730000-0000-0000-0000-000000000021','12730000-0000-0000-0000-000000000021'
from public.employees e where e.business_id='12730000-0000-0000-0000-000000000002' and e.auth_user_id='12730000-0000-0000-0000-000000000021'
on conflict(id) do nothing;

insert into public.jobs(id,business_id,customer_id,title,status,created_by,is_deleted) values
 ('12730000-0000-0000-0000-000000000051','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000031','J127 operation zero','scheduled','12730000-0000-0000-0000-000000000011',false),
 ('12730000-0000-0000-0000-000000000052','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000031','J127 operation outstanding','scheduled','12730000-0000-0000-0000-000000000011',false),
 ('12730000-0000-0000-0000-000000000053','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000031','J127 operation collection','scheduled','12730000-0000-0000-0000-000000000011',false),
 ('12730000-0000-0000-0000-000000000054','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000031','J127 revoked operation','scheduled','12730000-0000-0000-0000-000000000011',false),
 ('12730000-0000-0000-0000-000000000055','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000031','J127 inactive profile operation','scheduled','12730000-0000-0000-0000-000000000011',false),
 ('12730000-0000-0000-0000-000000000056','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000031','J127 inactive employee operation','scheduled','12730000-0000-0000-0000-000000000011',false),
 ('12730000-0000-0000-0000-000000000057','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000031','J127 removed member operation','scheduled','12730000-0000-0000-0000-000000000011',false),
 ('12730000-0000-0000-0000-000000000058','12730000-0000-0000-0000-000000000002','12730000-0000-0000-0000-000000000032','J127 cross tenant operation','scheduled','12730000-0000-0000-0000-000000000021',false)
on conflict(id) do nothing;
insert into public.bookings(id,business_id,job_id,customer_id,status,rental_date,first_name,last_name,email,phone,address,city,zip_code,event_start_time,event_end_time,agreement_accepted_at,subtotal_cents,tax_cents,total_cents,amount_paid_cents,balance_due_cents)
values
 ('12730000-0000-0000-0000-000000000061','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000051','12730000-0000-0000-0000-000000000031','pending_payment','2099-12-21','J127','Zero','op-zero@jira127.invalid','5550101','1 Test Way','Mesa','85201','08:00','09:00',now(),0,0,0,0,0),
 ('12730000-0000-0000-0000-000000000062','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000052','12730000-0000-0000-0000-000000000031','pending_payment','2099-12-22','J127','Due','op-due@jira127.invalid','5550102','1 Test Way','Mesa','85201','08:00','09:00',now(),5000,0,5000,0,5000),
 ('12730000-0000-0000-0000-000000000063','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000053','12730000-0000-0000-0000-000000000031','pending_payment','2099-12-23','J127','Collect','op-collect@jira127.invalid','5550103','1 Test Way','Mesa','85201','08:00','09:00',now(),7000,0,7000,0,7000),
 ('12730000-0000-0000-0000-000000000064','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000054','12730000-0000-0000-0000-000000000031','pending_payment','2099-12-24','J127','Revoked','op-revoked@jira127.invalid','5550104','1 Test Way','Mesa','85201','08:00','09:00',now(),5000,0,5000,0,5000),
 ('12730000-0000-0000-0000-000000000065','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000055','12730000-0000-0000-0000-000000000031','pending_payment','2099-12-25','J127','Inactive','op-inactive@jira127.invalid','5550105','1 Test Way','Mesa','85201','08:00','09:00',now(),5000,0,5000,0,5000),
 ('12730000-0000-0000-0000-000000000066','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000056','12730000-0000-0000-0000-000000000031','pending_payment','2099-12-26','J127','Inactive employee','op-inactive-e@jira127.invalid','5550106','1 Test Way','Mesa','85201','08:00','09:00',now(),5000,0,5000,0,5000),
 ('12730000-0000-0000-0000-000000000067','12730000-0000-0000-0000-000000000001','12730000-0000-0000-0000-000000000057','12730000-0000-0000-0000-000000000031','pending_payment','2099-12-27','J127','Removed member','op-removed@jira127.invalid','5550107','1 Test Way','Mesa','85201','08:00','09:00',now(),5000,0,5000,0,5000),
 ('12730000-0000-0000-0000-000000000068','12730000-0000-0000-0000-000000000002','12730000-0000-0000-0000-000000000058','12730000-0000-0000-0000-000000000032','pending_payment','2099-12-28','J127','Cross tenant','op-cross@jira127.invalid','5550108','1 Test Way','Mesa','85201','08:00','09:00',now(),5000,0,5000,0,5000)
on conflict(id) do nothing;
insert into public.invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,grand_total_cents,amount_paid_cents,balance_due_cents,paid_at,created_by,updated_by) values
 ('12730000-0000-0000-0000-000000000071','12730000-0000-0000-0000-000000000001','J127-OP-DUE','12730000-0000-0000-0000-000000000031','12730000-0000-0000-0000-000000000052','sent','Operation outstanding','USD',5000,0,5000,null,'12730000-0000-0000-0000-000000000011','12730000-0000-0000-0000-000000000011'),
 ('12730000-0000-0000-0000-000000000072','12730000-0000-0000-0000-000000000001','J127-OP-COLLECT','12730000-0000-0000-0000-000000000031','12730000-0000-0000-0000-000000000053','sent','Operation collection','USD',7000,0,7000,null,'12730000-0000-0000-0000-000000000011','12730000-0000-0000-0000-000000000011')
on conflict(id) do nothing;
insert into public.rental_operations(id,business_id,booking_id,job_id,operation_type,status)
select x.operation_id,x.business_id,x.booking_id,x.job_id,x.operation_type,'scheduled'
from (values
 ('12730000-0000-0000-0000-000000000081'::uuid,'12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000061'::uuid,'12730000-0000-0000-0000-000000000051'::uuid,'delivery'),
 ('12730000-0000-0000-0000-000000000082'::uuid,'12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000062'::uuid,'12730000-0000-0000-0000-000000000052'::uuid,'pickup'),
 ('12730000-0000-0000-0000-000000000083'::uuid,'12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000063'::uuid,'12730000-0000-0000-0000-000000000053'::uuid,'delivery'),
 ('12730000-0000-0000-0000-000000000084'::uuid,'12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000064'::uuid,'12730000-0000-0000-0000-000000000054'::uuid,'delivery'),
 ('12730000-0000-0000-0000-000000000085'::uuid,'12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000065'::uuid,'12730000-0000-0000-0000-000000000055'::uuid,'delivery'),
 ('12730000-0000-0000-0000-000000000086'::uuid,'12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000066'::uuid,'12730000-0000-0000-0000-000000000056'::uuid,'delivery'),
 ('12730000-0000-0000-0000-000000000087'::uuid,'12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000067'::uuid,'12730000-0000-0000-0000-000000000057'::uuid,'pickup'),
 ('12730000-0000-0000-0000-000000000088'::uuid,'12730000-0000-0000-0000-000000000002'::uuid,'12730000-0000-0000-0000-000000000068'::uuid,'12730000-0000-0000-0000-000000000058'::uuid,'delivery')
) x(operation_id,business_id,booking_id,job_id,operation_type)
on conflict(id) do nothing;
insert into public.rental_operation_assignments(business_id,operation_id,technician_id,assignment_role,assigned_by)
select x.business_id,x.operation_id,x.profile_id,'primary','12730000-0000-0000-0000-000000000011'
from (values
 ('12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000081'::uuid,'12730000-0000-0000-0000-000000000041'::uuid),
 ('12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000082'::uuid,'12730000-0000-0000-0000-000000000042'::uuid),
 ('12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000083'::uuid,'12730000-0000-0000-0000-000000000043'::uuid),
 ('12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000084'::uuid,'12730000-0000-0000-0000-000000000041'::uuid),
 ('12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000085'::uuid,'12730000-0000-0000-0000-000000000045'::uuid),
 ('12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000086'::uuid,'12730000-0000-0000-0000-000000000046'::uuid),
 ('12730000-0000-0000-0000-000000000001'::uuid,'12730000-0000-0000-0000-000000000087'::uuid,'12730000-0000-0000-0000-000000000047'::uuid),
 ('12730000-0000-0000-0000-000000000002'::uuid,'12730000-0000-0000-0000-000000000088'::uuid,'12730000-0000-0000-0000-000000000048'::uuid)
) x(business_id,operation_id,profile_id);
-- Collection authority is separately granted through the parent job primary assignment.
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','12730000-0000-0000-0000-000000000011',true);
select public.set_job_primary_technician('12730000-0000-0000-0000-000000000053','12730000-0000-0000-0000-000000000043');
reset role;
update public.technician_profiles set is_active=false where id='12730000-0000-0000-0000-000000000045';
-- The profile UUID is not the employee UUID. Deactivate the employee linked
-- to the fixture profile using the authoritative lifecycle column; keep the
-- profile and tenant membership active to exercise the employee eligibility check.
update public.employees employee
set employment_status='inactive',is_active=false
where employee.business_id='12730000-0000-0000-0000-000000000001'
  and employee.auth_user_id='12730000-0000-0000-0000-000000000019';
do $$ begin
 if exists(select 1 from public.job_assignments where job_id in ('12730000-0000-0000-0000-000000000051','12730000-0000-0000-0000-000000000052') and is_active) then raise exception 'operation-only fixtures must not have parent job assignments'; end if;
 if not exists(select 1 from public.rental_operation_assignments where operation_id='12730000-0000-0000-0000-000000000081' and is_active)
    or not exists(select 1 from public.rental_operation_assignments where operation_id='12730000-0000-0000-0000-000000000082' and is_active) then raise exception 'independent delivery/pickup assignments missing'; end if;
 if not exists(select 1 from public.rental_operation_assignments assignment join public.technician_profiles profile on profile.business_id=assignment.business_id and profile.id=assignment.technician_id join public.employees employee on employee.business_id=profile.business_id and employee.id=profile.employee_id join public.business_members member on member.business_id=profile.business_id and member.user_id=profile.member_user_id where assignment.operation_id='12730000-0000-0000-0000-000000000086' and assignment.is_active and profile.id='12730000-0000-0000-0000-000000000046' and profile.member_user_id='12730000-0000-0000-0000-000000000019' and profile.is_active and employee.auth_user_id=profile.member_user_id and employee.employment_status='inactive' and not employee.is_active and member.user_id=profile.member_user_id) then raise exception 'inactive employee fixture did not deactivate the profile-linked employee while retaining profile, membership, and assignment'; end if;
end $$;

-- Independent delivery assignment sees a verified zero obligation without an invoice.
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','12730000-0000-0000-0000-000000000014',true);
do $$ declare s jsonb; begin
 s:=public.technician_operational_payment_summary_for_operation_v1('12730000-0000-0000-0000-000000000081');
 if s->>'payment_state' is distinct from 'no_payment_required' or (s->>'collection_authorized')::boolean is distinct from false then raise exception 'delivery zero-dollar operation summary incorrect: %',s; end if;
 if exists(select 1 from public.job_assignments where job_id='12730000-0000-0000-0000-000000000051' and is_active) then raise exception 'delivery fixture unexpectedly has parent job assignment'; end if;
 s:=public.technician_operational_payment_summary_for_operation_v1('12730000-0000-0000-0000-000000000082');
 if s->>'payment_state' is distinct from 'financial_state_unavailable' or s->>'reason' is distinct from 'access_denied' then raise exception 'unassigned delivery employee was not denied: %',s; end if;
end $$;

-- Pickup-only assignment is sufficient for status, but not for collection.
select set_config('request.jwt.claim.sub','12730000-0000-0000-0000-000000000015',true);
do $$ declare s jsonb; begin
 s:=public.technician_operational_payment_summary_for_operation_v1('12730000-0000-0000-0000-000000000082');
 if s->>'payment_state' is distinct from 'outstanding_balance' or (s->>'collection_authorized')::boolean is distinct from false or jsonb_array_length(s->'permitted_methods')<>0 then raise exception 'pickup operational-only status incorrect: %',s; end if;
 if exists(select 1 from public.job_assignments where job_id='12730000-0000-0000-0000-000000000052' and is_active) then raise exception 'pickup fixture unexpectedly has parent job assignment'; end if;
end $$;

-- Collection requires both operation visibility and its separate job-level grant.
select set_config('request.jwt.claim.sub','12730000-0000-0000-0000-000000000016',true);
do $$ declare s jsonb; begin
 s:=public.technician_operational_payment_summary_for_operation_v1('12730000-0000-0000-0000-000000000083');
 if s->>'payment_state' is distinct from 'outstanding_balance' or (s->>'collection_authorized')::boolean is distinct from true or (s->>'authorized_amount_cents')::integer is distinct from 7000 or s->'permitted_methods' is distinct from '["cash", "check"]'::jsonb then raise exception 'eligible operation collection summary incorrect: %',s; end if;
 s:=public.technician_operational_payment_summary_for_operation_v1('12730000-0000-0000-0000-000000000088');
 if s->>'payment_state' is distinct from 'financial_state_unavailable' or s->>'reason' is distinct from 'access_denied' then raise exception 'cross-tenant operation exposed payment state: %',s; end if;
end $$;

-- Revocation takes effect while this authenticated database session remains active.
reset role;
update public.rental_operation_assignments set is_active=false,removed_at=now(),removed_by='12730000-0000-0000-0000-000000000011'
where operation_id='12730000-0000-0000-0000-000000000084' and technician_id='12730000-0000-0000-0000-000000000041' and is_active;
set local role authenticated;
select set_config('request.jwt.claim.sub','12730000-0000-0000-0000-000000000014',true);
do $$ declare s jsonb; begin
 s:=public.technician_operational_payment_summary_for_operation_v1('12730000-0000-0000-0000-000000000084');
 if s->>'payment_state' is distinct from 'financial_state_unavailable' or s->>'reason' is distinct from 'access_denied' or coalesce((s->>'collection_authorized')::boolean,true) then raise exception 'revoked assignment retained access: %',s; end if;
end $$;
select set_config('request.jwt.claim.sub','12730000-0000-0000-0000-000000000018',true);
do $$ declare s jsonb; begin
 s:=public.technician_operational_payment_summary_for_operation_v1('12730000-0000-0000-0000-000000000085');
 if s->>'reason' is distinct from 'access_denied' then raise exception 'inactive profile retained access: %',s; end if;
end $$;
select set_config('request.jwt.claim.sub','12730000-0000-0000-0000-000000000019',true);
do $$ declare s jsonb; begin
 s:=public.technician_operational_payment_summary_for_operation_v1('12730000-0000-0000-0000-000000000086');
 if s->>'payment_state' is distinct from 'financial_state_unavailable' or s->>'reason' is distinct from 'access_denied' or coalesce((s->>'collection_authorized')::boolean,true) or s->'permitted_methods' is distinct from '[]'::jsonb or s->'authorized_amount_cents' is distinct from 'null'::jsonb then raise exception 'inactive employee retained access: %',s; end if;
end $$;

-- Membership removal also takes effect without signing out or refreshing JWT.
reset role;
delete from public.business_members where business_id='12730000-0000-0000-0000-000000000001' and user_id='12730000-0000-0000-0000-000000000020';
set local role authenticated;
select set_config('request.jwt.claim.sub','12730000-0000-0000-0000-000000000020',true);
do $$ declare s jsonb; begin
 s:=public.technician_operational_payment_summary_for_operation_v1('12730000-0000-0000-0000-000000000087');
 if s->>'reason' is distinct from 'access_denied' then raise exception 'removed tenant membership retained access: %',s; end if;
end $$;

reset role;
rollback;
