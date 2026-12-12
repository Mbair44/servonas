\set ON_ERROR_STOP on
begin;
select set_config('servonas.history_maintenance','on',true);
-- Use the existing production-authorized deletion guard only for this
-- disposable transaction. Immutable history protections remain unchanged.
select set_config('servonas.permanent_business_delete','on',true);
select set_config('request.jwt.claims','{"email":"fixture-cleanup@servonas.com","email_confirmed_at":"2026-12-12T00:00:00Z"}',true);
delete from public.workforce_history_events
where business_id in ('12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000002');
delete from public.rental_operations where business_id='12600000-0000-0000-0000-000000000001';
delete from public.bookings where id='12600000-0000-0000-0000-000000000071';
delete from public.jobs where id='12600000-0000-0000-0000-000000000051';
delete from public.rental_listing_inventory_requirements where business_id='12600000-0000-0000-0000-000000000001';
delete from public.inventory_items where id='12600000-0000-0000-0000-000000000061';
delete from public.customers where id='12600000-0000-0000-0000-000000000041';
delete from public.technician_profiles where id='12600000-0000-0000-0000-000000000031';
delete from public.employees where id='12600000-0000-0000-0000-000000000021';
delete from public.businesses where id in ('12600000-0000-0000-0000-000000000001','12600000-0000-0000-0000-000000000002');
delete from auth.users where id in ('12600000-0000-0000-0000-000000000011','12600000-0000-0000-0000-000000000012','12600000-0000-0000-0000-000000000013');
commit;
