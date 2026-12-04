create schema auth;
create function auth.role() returns text language sql stable as $$select current_setting('test.role',true)$$;
create function public.has_business_role(uuid,text[]) returns boolean language sql stable as $$select $1::text=current_setting('test.tenant',true)$$;
create table bookings(id uuid,business_id uuid,job_id uuid,total_cents int,tax_cents int,delivery_fee_cents int,operator_total_cents int,amount_paid_cents int,refunded_cents int,status text,is_test_booking boolean);
create table jobs(id uuid,business_id uuid,status text,is_deleted boolean);
create table booking_bundle_selections(booking_id uuid,business_id uuid,bundle_id uuid);
create table booking_charge_lines(business_id uuid,booking_id uuid,subtotal_cents int);
create table booking_items(id uuid,booking_id uuid,inventory_item_id uuid,quantity int,unit_price_cents int,status text);
create table booking_bundle_item_allocations(booking_item_id uuid,business_id uuid,allocated_rental_revenue_cents int);
create table booking_inventory_reservations(booking_item_id uuid,business_id uuid,resource_inventory_item_id uuid,quantity int,revenue_allocation_weight numeric);
\ir ../../supabase/migrations/20261202000700_rental_inventory_recovery_report.sql
do $$
declare
 tenant uuid:=gen_random_uuid();
 other uuid:=gen_random_uuid();
 booking uuid:=gen_random_uuid();
 job uuid:=gen_random_uuid();
 bundle uuid:=gen_random_uuid();
 chairs uuid:=gen_random_uuid();
 tables uuid:=gen_random_uuid();
 chairline uuid:=gen_random_uuid();
 tableline uuid:=gen_random_uuid();
begin
 perform set_config('test.tenant',tenant::text,true);
 insert into bookings values(booking,tenant,job,4999,400,100,0,4999,0,'paid',false);
 insert into jobs values(job,tenant,'completed',false);
 insert into booking_charge_lines values(tenant,booking,0);
 insert into booking_bundle_selections values(booking,tenant,bundle);
 insert into booking_items values(chairline,booking,chairs,12,9999,'paid'),(tableline,booking,tables,2,9999,'paid');
 insert into booking_bundle_item_allocations values(chairline,tenant,2700),(tableline,tenant,1800);
 insert into booking_inventory_reservations values(chairline,tenant,chairs,12,1),(tableline,tenant,tables,2,1);
 if (select package_cents from rental_inventory_recovery_report(tenant) where item_id=chairs) is distinct from 2699::bigint
    or (select package_cents from rental_inventory_recovery_report(tenant) where item_id=tables) is distinct from 1800::bigint then raise exception 'snapshot weights or discount reconciliation failed'; end if;
 update bookings set amount_paid_cents=2500,refunded_cents=100 where id=booking;
 if (select sum(package_cents) from rental_inventory_recovery_report(tenant) where kind='product') is distinct from 2160::numeric
    or (select package_cents from rental_inventory_recovery_report(tenant) where kind='package') is distinct from 2160::bigint then raise exception 'partial payment or refund reconciliation failed'; end if;
 if exists(select 1 from rental_inventory_recovery_report(other)) then raise exception 'tenant isolation failed'; end if;
 perform set_config('test.tenant',other::text,true);
 if exists(select 1 from rental_inventory_recovery_report(tenant)) then raise exception 'unauthorized workspace returned revenue'; end if;
 perform set_config('test.tenant',tenant::text,true);
 update bookings set refunded_cents=2500,status='refunded' where id=booking;
 if (select sum(package_cents) from rental_inventory_recovery_report(tenant) where kind='product') is distinct from 0::numeric
    or (select units from rental_inventory_recovery_report(tenant) where item_id=chairs) is distinct from 12::bigint then raise exception 'fully refunded equipment usage failed'; end if;
 update bookings set status='cancelled' where id=booking;
 if exists(select 1 from rental_inventory_recovery_report(tenant)) then raise exception 'cancelled booking leaked into report'; end if;
end $$;
