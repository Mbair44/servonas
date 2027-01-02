\set ON_ERROR_STOP on
begin;
select set_config('test.role','service_role',true);
insert into public.businesses values
 ('00000000-0000-0000-0000-000000000001',false),
 ('00000000-0000-0000-0000-000000000002',false);
insert into public.business_members values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','owner'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013','manager'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000014','staff');
insert into public.employees values
 ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013',true,'active',null);
insert into public.inventory_items(id,business_id,name,purchase_cost_cents,daily_price_cents) values
 ('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000002','Other',100,200);
select set_config('test.role','authenticated',true);
set local role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-000000000011',true);
do $$ begin
 if not public.can_manage_ordinary_financials('00000000-0000-0000-0000-000000000001') then raise exception 'owner denied'; end if;
 if exists(select 1 from public.jira127_financial_inventory_items) then raise exception 'cross tenant view'; end if;
 begin perform daily_price_cents from public.inventory_items; raise exception 'raw price exposed'; exception when insufficient_privilege then null; end;
 begin perform acquisition_cost_cents from public.rental_themed_banners; raise exception 'raw cost exposed'; exception when insufficient_privilege then null; end;
end $$;
insert into public.inventory_items(id,business_id,name,purchase_cost_cents,daily_price_cents)
 values ('00000000-0000-0000-0000-000000000042','00000000-0000-0000-0000-000000000001','Slide',100,200);
insert into public.job_addon_catalog(id,business_id,default_unit_price_cents,name)
 values ('00000000-0000-0000-0000-000000000043','00000000-0000-0000-0000-000000000001',300,'Banner');
insert into public.rental_themed_banners(business_id,acquisition_cost_cents)
 values ('00000000-0000-0000-0000-000000000001',100);
update public.inventory_items set daily_price_cents=250 where id='00000000-0000-0000-0000-000000000042';
update public.rental_themed_banners set physical_quantity=2 where business_id='00000000-0000-0000-0000-000000000001';
update public.job_addon_catalog set default_unit_price_cents=350 where id='00000000-0000-0000-0000-000000000043';
do $$ begin
 if not exists(select 1 from public.jira127_financial_inventory_items where daily_price_cents=250) then raise exception 'owner view missing'; end if;
 if not exists(select 1 from public.jira127_financial_rental_themed_banners where physical_quantity=2) then raise exception 'banner view missing'; end if;
 begin
  insert into public.inventory_items(id,business_id,name,daily_price_cents) values(gen_random_uuid(),'00000000-0000-0000-0000-000000000002','Bad',1);
  raise exception 'cross tenant insert';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('test.uid','00000000-0000-0000-0000-000000000013',true);
do $$ begin
 if exists(select 1 from public.jira127_financial_inventory_items) then raise exception 'manager default exposure'; end if;
 begin update public.inventory_items set daily_price_cents=999 where id='00000000-0000-0000-0000-000000000042';
 raise exception 'manager financial write'; exception when insufficient_privilege then null; end;
end $$;
select set_config('test.uid','00000000-0000-0000-0000-000000000011',true);
select public.set_employee_financial_permission('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021',true);
select set_config('test.uid','00000000-0000-0000-0000-000000000013',true);
do $$ begin
 if not exists(select 1 from public.jira127_financial_inventory_items where daily_price_cents=250) then raise exception 'granted manager denied'; end if;
 if exists(select 1 from public.jira127_financial_inventory_items where business_id='00000000-0000-0000-0000-000000000002') then raise exception 'cross tenant grant'; end if;
end $$;
select set_config('test.uid','00000000-0000-0000-0000-000000000011',true);
select public.set_employee_financial_permission('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021',false);
select set_config('test.uid','00000000-0000-0000-0000-000000000013',true);
do $$ begin if exists(select 1 from public.jira127_financial_rental_themed_banners) then raise exception 'revocation failed'; end if; end $$;
select set_config('test.uid','00000000-0000-0000-0000-000000000014',true);
do $$ begin
 if exists(select 1 from public.jira127_financial_inventory_items) then raise exception 'staff exposure'; end if;
 begin perform purchase_cost_cents from public.inventory_items; raise exception 'staff raw cost'; exception when insufficient_privilege then null; end;
end $$;
rollback;
