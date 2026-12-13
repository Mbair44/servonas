-- Deterministic disposable records shared by the behavioral and concurrency
-- gates. The caller controls the transaction so rollback and committed
-- cross-session visibility can be tested independently.
\set ON_ERROR_STOP on

insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values
 ('12600000-0000-0000-0000-000000000011','authenticated','authenticated','jira126-owner@example.test','x','{}','{}',now(),now()),
 ('12600000-0000-0000-0000-000000000012','authenticated','authenticated','jira126-tech@example.test','x','{}','{}',now(),now()),
 ('12600000-0000-0000-0000-000000000013','authenticated','authenticated','jira126-other-owner@example.test','x','{}','{}',now(),now());

insert into public.businesses(id,name,slug,business_model,owner_user_id)
values
 ('12600000-0000-0000-0000-000000000001','Jira 126 Rental Operations Fixture','jira126-rental-operations-fixture','rentals','12600000-0000-0000-0000-000000000011'),
 ('12600000-0000-0000-0000-000000000002','Jira 126 Other Tenant Fixture','jira126-other-tenant-fixture','rentals','12600000-0000-0000-0000-000000000013');

insert into public.business_members(business_id,user_id,role)
values
 ('12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000011','owner'),
 ('12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000012','staff'),
 ('12600000-0000-0000-0000-000000000002','12600000-0000-0000-0000-000000000013','owner');

-- business_members_sync_employee provisions the authoritative employee rows.
-- Reuse that production-equivalent identity instead of inserting a duplicate
-- (business_id, auth_user_id) record.
update public.employees
set preferred_name='Jira 126 Tech', employee_type='technician', email='jira126-tech@example.test'
where business_id='12600000-0000-0000-0000-000000000001'
  and auth_user_id='12600000-0000-0000-0000-000000000012';
select id as jira126_tech_employee_id
from public.employees
where business_id='12600000-0000-0000-0000-000000000001'
  and auth_user_id='12600000-0000-0000-0000-000000000012'
\gset

insert into public.technician_profiles(id,business_id,member_user_id,employee_id,display_name,created_by,updated_by,is_active,is_technician,can_be_assigned_jobs)
values ('12600000-0000-0000-0000-000000000031','12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000012',:'jira126_tech_employee_id','Jira 126 Tech','12600000-0000-0000-0000-000000000011','12600000-0000-0000-0000-000000000011',true,true,true);

insert into public.customers(id,business_id,first_name,last_name,email,phone,created_by)
values ('12600000-0000-0000-0000-000000000041','12600000-0000-0000-0000-000000000001','Jira','Customer','jira126-customer@example.test','555-0126','12600000-0000-0000-0000-000000000011');

insert into public.jobs(id,business_id,customer_id,title,status,starts_at,ends_at,created_by,updated_by)
values ('12600000-0000-0000-0000-000000000051','12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000041','Jira 126 Rental Fixture','scheduled','2099-12-30 08:00:00+00','2099-12-30 12:00:00+00','12600000-0000-0000-0000-000000000011','12600000-0000-0000-0000-000000000011');

insert into public.inventory_items(id,business_id,name,daily_price_cents,quantity_available,stock_quantity,active)
values
 ('12600000-0000-0000-0000-000000000061','12600000-0000-0000-0000-000000000001','Jira 126 Bounce House',7000,10,10,true),
 ('12600000-0000-0000-0000-000000000062','12600000-0000-0000-0000-000000000001','Jira 126 Bounce House',0,10,10,true),
 ('12600000-0000-0000-0000-000000000063','12600000-0000-0000-0000-000000000001','Jira 126 Package',0,10,10,true);

-- The package listing consumes both physical resources, including a resource
-- also used by the standalone listing. Replace only this disposable listing's
-- automatically provisioned self-requirement.
delete from public.rental_listing_inventory_requirements
where listing_inventory_item_id='12600000-0000-0000-0000-000000000063';
insert into public.rental_listing_inventory_requirements
 (business_id,listing_inventory_item_id,resource_inventory_item_id,quantity_required)
values
 ('12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000063','12600000-0000-0000-0000-000000000061',1),
 ('12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000063','12600000-0000-0000-0000-000000000062',1);

-- Insert pending first, add its item and reservation, then confirm it so the
-- production booking trigger creates delivery and pickup operations with a
-- complete equipment summary.
insert into public.bookings(
 id,business_id,job_id,customer_id,status,rental_date,first_name,last_name,email,phone,
 address,city,zip_code,event_start_time,event_end_time,agreement_accepted_at,
 rental_starts_at,rental_ends_at,delivery_address,delivery_city,delivery_state,delivery_zip,
 subtotal_cents,tax_cents,total_cents,amount_paid_cents,balance_due_cents
)
values (
 '12600000-0000-0000-0000-000000000071','12600000-0000-0000-0000-000000000001',
 '12600000-0000-0000-0000-000000000051','12600000-0000-0000-0000-000000000041',
 'pending_payment','2099-12-30','Jira','Customer','jira126-customer@example.test','555-0126',
 '126 Test Way','Mesa','85201','08:00','12:00',now(),
 '2099-12-30 08:00:00+00','2099-12-30 12:00:00+00','126 Test Way','Mesa','AZ','85201',
 14000,0,14000,0,14000
);

insert into public.booking_items(id,booking_id,inventory_item_id,rental_date,quantity,unit_price_cents,status,item_name_snapshot)
values
 ('12600000-0000-0000-0000-000000000081','12600000-0000-0000-0000-000000000071','12600000-0000-0000-0000-000000000061','2099-12-30',2,7000,'confirmed','Jira 126 Bounce House'),
 ('12600000-0000-0000-0000-000000000082','12600000-0000-0000-0000-000000000071','12600000-0000-0000-0000-000000000063','2099-12-30',1,0,'confirmed','Jira 126 Package');

insert into public.booking_inventory_reservations(
 business_id,booking_id,booking_item_id,listing_inventory_item_id,resource_inventory_item_id,
 quantity,revenue_allocation_weight,rental_starts_at,rental_ends_at
)
values (
 '12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000071',
 '12600000-0000-0000-0000-000000000081','12600000-0000-0000-0000-000000000061',
 '12600000-0000-0000-0000-000000000061',2,14000,
 '2099-12-30 08:00:00+00','2099-12-30 12:00:00+00'
),
 (
 '12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000071',
 '12600000-0000-0000-0000-000000000082','12600000-0000-0000-0000-000000000063',
 '12600000-0000-0000-0000-000000000061',1,1,
 '2099-12-30 08:00:00+00','2099-12-30 12:00:00+00'
),
 (
 '12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000071',
 '12600000-0000-0000-0000-000000000082','12600000-0000-0000-0000-000000000063',
 '12600000-0000-0000-0000-000000000062',1,1,
 '2099-12-30 08:00:00+00','2099-12-30 12:00:00+00'
);

update public.bookings set status='confirmed' where id='12600000-0000-0000-0000-000000000071';

do $$
begin
 if (select count(*) from public.rental_operations where booking_id='12600000-0000-0000-0000-000000000071' and status='scheduled')<>2 then
   raise exception 'Jira #126 fixture did not produce scheduled delivery and pickup operations';
 end if;
 if not exists(select 1 from public.booking_inventory_reservations where booking_id='12600000-0000-0000-0000-000000000071' and quantity=2) then
   raise exception 'Jira #126 fixture did not reserve its inventory';
 end if;
end $$;
