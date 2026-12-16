-- Disposable Supabase/PostgreSQL only. All changes roll back.
\set ON_ERROR_STOP on
begin;
\ir jira144_153_generator_seed.sql
create temporary table validation_results(name text primary key);
insert into public.inventory_items(id,business_id,name,daily_price_cents,quantity_available,stock_quantity,active)
values ('14400000-0000-0000-0000-000000000061','12600000-0000-0000-0000-000000000001','Generator',10000,1,1,true),
 ('14400000-0000-0000-0000-000000000062','12600000-0000-0000-0000-000000000002','Other generator',10000,1,1,true),
 ('14400000-0000-0000-0000-000000000063','12600000-0000-0000-0000-000000000001','Alternate generator',10000,1,1,true);
insert into public.job_addon_catalog(id,business_id,name,default_unit_price_cents,is_power_generator)
values ('14400000-0000-0000-0000-000000000031','12600000-0000-0000-0000-000000000001','Generator',5000,true),
 ('14400000-0000-0000-0000-000000000032','12600000-0000-0000-0000-000000000002','Other generator',5000,true);
insert into public.rental_generator_profiles(business_id,catalog_id,inventory_item_id)
values ('12600000-0000-0000-0000-000000000001','14400000-0000-0000-0000-000000000031','14400000-0000-0000-0000-000000000061'),
 ('12600000-0000-0000-0000-000000000002','14400000-0000-0000-0000-000000000032','14400000-0000-0000-0000-000000000062');
insert into public.bookings(id,business_id,customer_id,status,rental_date,first_name,last_name,email,phone,
 address,city,zip_code,event_start_time,event_end_time,agreement_accepted_at,rental_starts_at,rental_ends_at,
 delivery_address,delivery_city,delivery_state,delivery_zip,subtotal_cents,tax_cents,total_cents,amount_paid_cents,balance_due_cents)
select v.id,b.business_id,b.customer_id,'pending_payment',b.rental_date,b.first_name,b.last_name,b.email,b.phone,
 b.address,b.city,b.zip_code,b.event_start_time,b.event_end_time,b.agreement_accepted_at,v.start_at,v.end_at,
 b.delivery_address,b.delivery_city,b.delivery_state,b.delivery_zip,5000,0,5000,0,5000
from public.bookings b cross join (values
 ('14400000-0000-0000-0000-000000000073'::uuid,'2099-12-30 08:00+00'::timestamptz,'2099-12-30 12:00+00'::timestamptz),
 ('14400000-0000-0000-0000-000000000074'::uuid,'2100-01-05 08:00+00'::timestamptz,'2100-01-06 12:00+00'::timestamptz),
 ('14400000-0000-0000-0000-000000000075'::uuid,'2100-01-10 08:00+00'::timestamptz,'2100-01-11 12:00+00'::timestamptz)
) v(id,start_at,end_at) where b.id='12600000-0000-0000-0000-000000000071';
update public.bookings set payment_request_expires_at=now()-interval '1 hour',deposit_cents=2500
 where id='14400000-0000-0000-0000-000000000074';
update public.bookings set payment_request_expires_at=now()-interval '1 hour',payment_request_never_expires=true,deposit_cents=2500,
 electrical_snapshot='{"fixture":"unchanged"}',tax_snapshot='{"fixture":"unchanged"}'
 where id='14400000-0000-0000-0000-000000000075';
-- Seed historical omissions, as if created before the migration.
alter table public.job_addons disable trigger shared_generator_inventory;
insert into public.job_addons(id,business_id,booking_id,catalog_id,origin,name_snapshot,quantity,
 unit_price_cents,subtotal_cents,tax_cents,total_cents)
select v.id,'12600000-0000-0000-0000-000000000001',v.booking_id,'14400000-0000-0000-0000-000000000031',
 v.origin,'Generator',1,5000,5000,0,5000 from (values
 ('14400000-0000-0000-0000-000000000093'::uuid,'14400000-0000-0000-0000-000000000073'::uuid,'admin'),
 ('14400000-0000-0000-0000-000000000094'::uuid,'14400000-0000-0000-0000-000000000074'::uuid,'customer_checkout'),
 ('14400000-0000-0000-0000-000000000095'::uuid,'14400000-0000-0000-0000-000000000075'::uuid,'admin')
) v(id,booking_id,origin);
alter table public.job_addons enable trigger shared_generator_inventory;
do $$ declare first_count integer; second_count integer; begin
 if not public.generator_booking_reserves((select b from public.bookings b where id='14400000-0000-0000-0000-000000000075'))
 then raise exception 'Never-expiring request must hold'; end if;
 insert into validation_results values('never_expiring');
 if public.generator_booking_reserves((select b from public.bookings b where id='14400000-0000-0000-0000-000000000074'))
 then raise exception 'Overdue unpaid request must not be backfilled'; end if;
 insert into validation_results values('expired_deadline');
 if not exists(select 1 from public.generator_inventory_reconciliation_report()
  where addon_id='14400000-0000-0000-0000-000000000094' and reconciliation_state='expiry_due')
 then raise exception 'Expiry classification missing'; end if;
 insert into validation_results values('expiry_report');
 first_count:=public.reconcile_generator_inventory();
 second_count:=public.reconcile_generator_inventory();
 if first_count<>2 or second_count<>0
 then raise exception 'Reconciliation must be idempotent'; end if;
 insert into validation_results values('idempotent_backfill');
 if not exists(select 1 from public.bookings where id='14400000-0000-0000-0000-000000000075'
  and electrical_snapshot='{"fixture":"unchanged"}' and tax_snapshot='{"fixture":"unchanged"}'
  and total_cents=5000 and tax_cents=0 and amount_paid_cents=0 and balance_due_cents=5000)
 then raise exception 'Financial or electrical snapshot changed'; end if;
 insert into validation_results values('financial_snapshot');
 begin
  update public.rental_generator_profiles set inventory_item_id='14400000-0000-0000-0000-000000000063'
   where business_id='12600000-0000-0000-0000-000000000001' and catalog_id='14400000-0000-0000-0000-000000000031';
  raise exception 'Mapping must be protected' using errcode='P0004';
 exception when raise_exception then if sqlerrm not like '%physical mapping%' then raise; end if; end;
 insert into validation_results values('mapping_guard');
 begin
  perform public.assert_rental_resource_available('12600000-0000-0000-0000-000000000002',
   '14400000-0000-0000-0000-000000000061',1,'2099-12-30 08:00+00','2099-12-30 12:00+00',60);
  raise exception 'Cross-tenant resource must be rejected' using errcode='P0004';
 exception when raise_exception then if sqlerrm not like '%unavailable%' then raise; end if; end;
 insert into validation_results values('tenant_isolation');
 if has_function_privilege('anon','public.reconcile_generator_inventory()','execute')
  or has_function_privilege('authenticated','public.sync_generator_inventory(uuid)','execute')
  or not has_function_privilege('service_role','public.reconcile_generator_inventory()','execute')
 then raise exception 'Unexpected function grants'; end if;
 insert into validation_results values('function_grants');
end $$;
-- A missing conflicting add-on must abort the entire reconciliation.
alter table public.job_addons disable trigger shared_generator_inventory;
insert into public.job_addons(id,business_id,booking_id,catalog_id,origin,name_snapshot,quantity,
 unit_price_cents,subtotal_cents,tax_cents,total_cents)
values ('14400000-0000-0000-0000-000000000096','12600000-0000-0000-0000-000000000001',
 '14400000-0000-0000-0000-000000000073','14400000-0000-0000-0000-000000000031','customer_checkout','Generator',1,5000,5000,0,5000);
alter table public.job_addons enable trigger shared_generator_inventory;
do $$ begin
 if not exists(select 1 from public.generator_inventory_reconciliation_report()
  where addon_id='14400000-0000-0000-0000-000000000096' and reconciliation_state='conflict')
 then raise exception 'Conflict was not reported'; end if;
 insert into validation_results values('conflict_report');
 begin
  perform public.reconcile_generator_inventory();
  raise exception 'Conflicting reconciliation must abort' using errcode='P0004';
 exception when raise_exception then if sqlerrm not like '%manual review%' then raise; end if; end;
 if exists(select 1 from public.booking_inventory_reservations where job_addon_id='14400000-0000-0000-0000-000000000096')
 then raise exception 'Conflict was silently inserted'; end if;
 insert into validation_results values('conflict_atomicity');
end $$;
select count(*) as passed_cases,array_agg(name order by name) as cases from validation_results;
rollback;
