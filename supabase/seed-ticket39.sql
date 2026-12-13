-- Jira #39 disposable browser-acceptance fixtures.
-- All identifiers are synthetic and deterministic. This file is copied to the
-- disposable Supabase project's seed.sql by scripts/bootstrap-ticket39-supabase.sh.
begin;

insert into public.businesses (id,name,slug,business_model,industry_profile,email,phone,enabled_modules)
values
 ('39a00000-0000-4000-8000-000000000001','Ticket 39 Copper State Bounce','ticket39-copper-state','rentals','party_rental','ticket39-a@example.test','602-555-0139','["booking","payments","customers","rental_setup"]'::jsonb),
 ('39b00000-0000-4000-8000-000000000002','Ticket 39 Legacy Rentals','ticket39-legacy','rentals','party_rental','ticket39-b@example.test','602-555-0140','["booking","payments","customers"]'::jsonb)
 on conflict (id) do update set name=excluded.name,slug=excluded.slug,business_model=excluded.business_model,industry_profile=excluded.industry_profile,email=excluded.email,phone=excluded.phone,enabled_modules=excluded.enabled_modules;

insert into public.booking_settings (business_id,enabled,public_slug,welcome_message,timezone,minimum_notice_hours,maximum_days_ahead,buffer_minutes,auto_confirm,collect_address)
values
 ('39a00000-0000-4000-8000-000000000001',true,'ticket39-copper-state','Synthetic Copper State Bounce rental storefront.','America/Phoenix',0,90,60,false,true),
 ('39b00000-0000-4000-8000-000000000002',true,'ticket39-legacy','Synthetic legacy rental storefront.','America/Phoenix',0,90,60,false,true)
on conflict (business_id) do update set enabled=excluded.enabled,public_slug=excluded.public_slug,welcome_message=excluded.welcome_message;

insert into public.booking_availability (business_id,weekday,start_time,end_time,active)
select business_id,weekday,'09:00'::time,'17:00'::time,true
from (values
 ('39a00000-0000-4000-8000-000000000001'::uuid),
 ('39b00000-0000-4000-8000-000000000002'::uuid)
) tenants(business_id)
cross join generate_series(0,6) as days(weekday)
on conflict (business_id,weekday,start_time,end_time) do update set active=true;

insert into public.business_website_settings (business_id,public_slug,status,booking_enabled,hero_heading,hero_subheading)
values
 ('39a00000-0000-4000-8000-000000000001','ticket39-copper-state','published',true,'Synthetic Copper State Bounce','Tables, chairs, and seating packages.'),
 ('39b00000-0000-4000-8000-000000000002','ticket39-legacy','published',true,'Synthetic Legacy Rentals','Compatibility storefront.')
on conflict (business_id) do update set public_slug=excluded.public_slug,status=excluded.status,booking_enabled=excluded.booking_enabled;

insert into public.rental_inventory_categories (id,business_id,name)
values
 ('39c00000-0000-4000-8000-000000000001','39a00000-0000-4000-8000-000000000001','Tables'),
 ('39c00000-0000-4000-8000-000000000002','39a00000-0000-4000-8000-000000000001','Chairs'),
 ('39d00000-0000-4000-8000-000000000001','39b00000-0000-4000-8000-000000000002','Legacy rentals')
on conflict (id) do update set name=excluded.name;

insert into public.inventory_items (id,business_id,name,daily_price_cents,active,allow_quantity,stock_quantity,category,category_id)
values
 ('39e00000-0000-4000-8000-000000000001','39a00000-0000-4000-8000-000000000001','Folding Table',1500,true,true,100,'Tables','39c00000-0000-4000-8000-000000000001'),
 ('39e00000-0000-4000-8000-000000000002','39a00000-0000-4000-8000-000000000001','Folding Chair',225,true,true,500,'Chairs','39c00000-0000-4000-8000-000000000002'),
 ('39e00000-0000-4000-8000-000000000003','39a00000-0000-4000-8000-000000000001','Oversize Stage Panel',5000,true,true,10,'Tables','39c00000-0000-4000-8000-000000000001'),
 ('39e00000-0000-4000-8000-000000000004','39a00000-0000-4000-8000-000000000001','Complimentary Setup Kit',0,true,true,20,'Tables','39c00000-0000-4000-8000-000000000001'),
 ('39e00000-0000-4000-8000-000000000005','39b00000-0000-4000-8000-000000000002','Legacy Table',1200,true,true,100,'Legacy rentals','39d00000-0000-4000-8000-000000000001')
on conflict (id) do update set name=excluded.name,daily_price_cents=excluded.daily_price_cents,active=excluded.active,allow_quantity=excluded.allow_quantity,stock_quantity=excluded.stock_quantity,category=excluded.category,category_id=excluded.category_id;

insert into public.rental_bundles (id,business_id,name,slug,status,weekday_price_cents,weekend_price_cents,allow_promotional_discounts,description)
values ('39f00000-0000-4000-8000-000000000001','39a00000-0000-4000-8000-000000000001','Seating for 24','seating-for-24','published',9000,9000,false,'Four tables and twenty-four chairs.')
on conflict (id) do update set status=excluded.status,weekday_price_cents=excluded.weekday_price_cents,weekend_price_cents=excluded.weekend_price_cents,description=excluded.description;

insert into public.rental_bundle_groups (id,bundle_id,business_id,name,selection_mode,min_selections,max_selections,sort_order)
values
 ('39f00000-0000-4000-8000-000000000011','39f00000-0000-4000-8000-000000000001','39a00000-0000-4000-8000-000000000001','Tables','fixed',1,1,1),
 ('39f00000-0000-4000-8000-000000000012','39f00000-0000-4000-8000-000000000001','39a00000-0000-4000-8000-000000000001','Chairs','fixed',1,1,2)
on conflict (id) do nothing;
insert into public.rental_bundle_group_items (group_id,business_id,inventory_item_id,quantity,upgrade_price_cents,sort_order)
values
 ('39f00000-0000-4000-8000-000000000011','39a00000-0000-4000-8000-000000000001','39e00000-0000-4000-8000-000000000001',4,0,1),
 ('39f00000-0000-4000-8000-000000000012','39a00000-0000-4000-8000-000000000001','39e00000-0000-4000-8000-000000000002',24,0,1)
on conflict (group_id,inventory_item_id) do update set quantity=excluded.quantity;

insert into public.rental_setup_service_settings (business_id,enabled,service_name,service_description,minimum_charge_cents,prices_by_category,product_overrides)
values
 ('39a00000-0000-4000-8000-000000000001',true,'Setup and teardown','Synthetic setup service for browser acceptance.',1500,'{"Tables":300,"Chairs":50}'::jsonb,'{"39e00000-0000-4000-8000-000000000003":{"eligible":false},"39e00000-0000-4000-8000-000000000004":{"eligible":true,"priceCents":0}}'::jsonb),
 ('39b00000-0000-4000-8000-000000000002',false,'Setup and teardown','Disabled compatibility fixture.',1500,'{"Legacy rentals":300}'::jsonb,'{}'::jsonb)
on conflict (business_id) do update set enabled=excluded.enabled,minimum_charge_cents=excluded.minimum_charge_cents,prices_by_category=excluded.prices_by_category,product_overrides=excluded.product_overrides;

insert into public.business_billing_settings (business_id,tax_enabled,default_tax_rate_basis_points,default_billing_method)
values ('39a00000-0000-4000-8000-000000000001',true,850,'invoice_after_completion'),('39b00000-0000-4000-8000-000000000002',false,0,'invoice_after_completion')
on conflict (business_id) do update set tax_enabled=excluded.tax_enabled,default_tax_rate_basis_points=excluded.default_tax_rate_basis_points;

do $$
begin
  if (select count(*) from public.businesses where id in ('39a00000-0000-4000-8000-000000000001','39b00000-0000-4000-8000-000000000002')) <> 2 then raise exception 'ticket39 seed: tenants missing'; end if;
  if (select count(*) from public.inventory_items where business_id='39a00000-0000-4000-8000-000000000001') <> 4 then raise exception 'ticket39 seed: tenant A inventory missing'; end if;
  if not exists (select 1 from public.rental_bundles where id='39f00000-0000-4000-8000-000000000001' and status='published') then raise exception 'ticket39 seed: package missing'; end if;
  if not exists (select 1 from public.rental_setup_service_settings where business_id='39a00000-0000-4000-8000-000000000001' and enabled) then raise exception 'ticket39 seed: enabled setup missing'; end if;
  if exists (select 1 from public.rental_setup_service_settings where business_id='39b00000-0000-4000-8000-000000000002' and enabled) then raise exception 'ticket39 seed: disabled setup enabled'; end if;
end $$;
commit;
