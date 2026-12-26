\set ON_ERROR_STOP on
begin;
-- Use the existing dependency-safe production deletion RPC. It removes
-- tenant-owned rows before the business, so workforce-history triggers never
-- insert a row whose business FK has already disappeared.
-- The disposable migration fixture explicitly provisions this administrator.
select set_config('request.jwt.claim.sub','17100000-0000-4000-8000-000000000001',true);
select public.admin_delete_business_permanently('12600000-0000-0000-0000-000000000001','Jira 126 Rental Operations Fixture','DELETE');
select public.admin_delete_business_permanently('12600000-0000-0000-0000-000000000002','Jira 126 Other Tenant Fixture','DELETE');
delete from auth.users where id in ('12600000-0000-0000-0000-000000000011','12600000-0000-0000-0000-000000000012','12600000-0000-0000-0000-000000000013');
commit;
