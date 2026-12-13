\set ON_ERROR_STOP on
begin;
-- Use the existing dependency-safe production deletion RPC. It removes
-- tenant-owned rows before the business, so workforce-history triggers never
-- insert a row whose business FK has already disappeared.
select set_config('request.jwt.claims','{"email":"fixture-cleanup@servonas.com","email_confirmed_at":"2026-12-12T00:00:00Z"}',true);
select public.admin_delete_business_permanently('12600000-0000-0000-0000-000000000001','Jira 126 Rental Operations Fixture','DELETE');
select public.admin_delete_business_permanently('12600000-0000-0000-0000-000000000002','Jira 126 Other Tenant Fixture','DELETE');
delete from auth.users where id in ('12600000-0000-0000-0000-000000000011','12600000-0000-0000-0000-000000000012','12600000-0000-0000-0000-000000000013');
commit;
