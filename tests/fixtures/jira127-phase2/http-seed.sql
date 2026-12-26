\set ON_ERROR_STOP on
create role jira127_authenticator login password 'local-synthetic-only' noinherit;
grant authenticated,anon to jira127_authenticator;
select set_config('test.role','service_role',false);
insert into public.businesses values
 ('00000000-0000-0000-0000-000000000001',false),
 ('00000000-0000-0000-0000-000000000002',false);
insert into public.business_members values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','owner'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012','admin'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013','manager'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000013','staff');
insert into public.employees values
 ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013',true,'active',null);
insert into public.bookings(id,business_id,total_cents,balance_due_cents,stripe_customer_id) values
 ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000001',12500,12500,'synthetic-provider-ref'),
 ('00000000-0000-0000-0000-000000000032','00000000-0000-0000-0000-000000000002',25000,25000,'other-provider-ref');
insert into public.booking_items values
 ('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000031',2,6250);
insert into public.inventory_items values
 ('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000001','Slide',35000);
insert into public.booking_amendment_fulfillment_revisions values
 ('00000000-0000-0000-0000-000000000061','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','applied',now(),
  '{"selectedProducts":[{"inventoryItemId":"slide","quantity":2,"unitRateCents":6250}],"feeCents":12500}');
