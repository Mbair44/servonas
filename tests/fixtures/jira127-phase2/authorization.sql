\set ON_ERROR_STOP on
begin;
select set_config('test.role','service_role',true);
insert into public.businesses values
 ('00000000-0000-0000-0000-000000000001',false),
 ('00000000-0000-0000-0000-000000000002',false);
insert into public.business_members values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','owner'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012','admin'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013','manager'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000014','staff'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000013','staff');
insert into public.employees values
 ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013',true,'active',null),
 ('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000014',false,'inactive',null);
insert into public.bookings(id,business_id,total_cents,balance_due_cents) values
 ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000001',1000,1000),
 ('00000000-0000-0000-0000-000000000032','00000000-0000-0000-0000-000000000002',2000,2000);
insert into public.customers values ('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000001','Test','synthetic-customer-reference');
insert into public.jobs values ('00000000-0000-0000-0000-000000000042','00000000-0000-0000-0000-000000000001','scheduled',false,'{"discount":1250}');
insert into public.inventory_items values ('00000000-0000-0000-0000-000000000043','00000000-0000-0000-0000-000000000001','Slide',35000);
insert into public.booking_items values ('00000000-0000-0000-0000-000000000044','00000000-0000-0000-0000-000000000031',2,12500);
insert into public.booking_amendment_fulfillment_revisions values
 ('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','applied',now(),
  '{"selectedProducts":[{"inventoryItemId":"slide","quantity":2,"unitRateCents":12500}],"feeCents":25000}');
select set_config('test.role','authenticated',true);
set local role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-000000000013',true);
do $$ begin
 if exists(select 1 from public.booking_amendment_fulfillment_revisions) then raise exception 'raw fulfillment financial snapshot exposed'; end if;
 if not exists(select 1 from public.jira127_operational_fulfillment('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031')
  where fulfillment_snapshot='{"equipment":[{"inventoryItemId":"slide","quantity":2}]}'::jsonb) then raise exception 'operational fulfillment missing or unsafe'; end if;
 if exists(select 1 from public.jira127_operational_fulfillment('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000031')) then raise exception 'cross tenant fulfillment'; end if;
 if public.can_manage_ordinary_financials('00000000-0000-0000-0000-000000000001') then raise exception 'manager default allowed'; end if;
 if exists(select 1 from public.jira127_financial_bookings) then raise exception 'ungranted manager financial view'; end if;
 if exists(select 1 from public.jira127_financial_inventory_items) then raise exception 'ungranted cost view'; end if;
 if (select count(*) from public.jobs where status='scheduled')<>1 then raise exception 'operational job missing'; end if;
 begin
  perform total_cents from public.bookings;
  raise exception 'direct booking financial column exposed';
 exception when insufficient_privilege then null; end;
 begin
  perform j.discount_snapshot from public.jobs j join public.booking_items i on i.booking_id='00000000-0000-0000-0000-000000000031';
  raise exception 'nested financial column exposed';
 exception when insufficient_privilege then null; end;
 begin
  perform stripe_customer_id from public.customers;
  raise exception 'provider reference exposed';
 exception when insufficient_privilege then null; end;
 begin
  perform purchase_cost_cents from public.inventory_items;
  raise exception 'inventory cost exposed';
 exception when insufficient_privilege then null; end;
 if (select count(*) from public.operational_bookings)<>1 then raise exception 'operational projection unavailable'; end if;
 begin
  perform public.set_employee_financial_permission('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021',true);
  raise exception 'manager self elevation';
 exception when insufficient_privilege then null; end;
end $$;
-- These direct mutations must be denied before the manager grant.
do $$ declare t text; begin
 foreach t in array array['invoices','estimates','price_book_items','booking_amendment_financial_adjustments'] loop
  begin
   execute format('insert into public.%I(id,business_id) values (%L,%L)',t,
    '00000000-0000-0000-0000-000000000071','00000000-0000-0000-0000-000000000001');
   raise exception 'Unreleased manager inserted %',t;
  exception when insufficient_privilege then null; end;
 end loop;
end $$;
select set_config('test.uid','00000000-0000-0000-0000-000000000011',true);
do $$ begin
 if not public.can_manage_ordinary_financials('00000000-0000-0000-0000-000000000001') then raise exception 'owner denied'; end if;
 perform public.set_employee_financial_permission('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021',true);
end $$;
select set_config('test.uid','00000000-0000-0000-0000-000000000013',true);
do $$ begin
 if not public.can_manage_ordinary_financials('00000000-0000-0000-0000-000000000001') then raise exception 'grant denied'; end if;
 if public.can_manage_ordinary_financials('00000000-0000-0000-0000-000000000002') then raise exception 'grant crossed tenant'; end if;
 if (select total_cents from public.jira127_financial_bookings)<>1000 then raise exception 'financial booking missing'; end if;
 if (select purchase_cost_cents from public.jira127_financial_inventory_items)<>35000 then raise exception 'authorized cost missing'; end if;
 if (select unit_price_cents from public.jira127_financial_booking_items)<>12500 then raise exception 'authorized item price missing'; end if;
 if (public.financial_authorization('00000000-0000-0000-0000-000000000001')->>'subscription')::boolean then raise exception 'subscription elevation'; end if;
 if (public.financial_authorization('00000000-0000-0000-0000-000000000001')->>'permission_admin')::boolean then raise exception 'permission elevation'; end if;
 if not public.financial_dashboard_summary('00000000-0000-0000-0000-000000000001',current_date) then raise exception 'report guard denied'; end if;
 if public.record_invoice_offline_payment('00000000-0000-0000-0000-000000000001') then raise exception 'manager collection elevation'; end if;
 if has_function_privilege(current_user,'public.create_invoice_refund_request(uuid)','execute') then raise exception 'legacy refund exposed'; end if;
 if (public.financial_authorization('00000000-0000-0000-0000-000000000001')->>'refund')::boolean then raise exception 'refund elevation'; end if;
 if public.record_invoice_offline_payment('00000000-0000-0000-0000-000000000001') then raise exception 'manager collection elevation'; end if;
 if has_function_privilege(current_user,'public.create_invoice_refund_request(uuid)','execute') then raise exception 'legacy refund exposed'; end if;
 if (public.financial_authorization('00000000-0000-0000-0000-000000000001')->>'stripe')::boolean then raise exception 'stripe elevation'; end if;
end $$;
-- A granted manager may manage ordinary documents, but cannot cross tenants
-- or write provider/refund evidence.
do $$ declare t text; n integer; begin
 foreach t in array array['invoices','estimates','price_book_items'] loop
  execute format('insert into public.%I(id,business_id) values (%L,%L)',t,
   '00000000-0000-0000-0000-000000000071','00000000-0000-0000-0000-000000000001');
  execute format('update public.%I set business_id=business_id where id=%L',t,'00000000-0000-0000-0000-000000000071');
  get diagnostics n=row_count;
  if n<>1 then raise exception 'Authorized update denied for %',t; end if;
  begin
   execute format('insert into public.%I(id,business_id) values (%L,%L)',t,
    '00000000-0000-0000-0000-000000000072','00000000-0000-0000-0000-000000000002');
   raise exception 'Cross tenant insert allowed for %',t;
  exception when insufficient_privilege then null; end;
 end loop;
 foreach t in array array['payment_refunds','booking_amendment_refund_intents','business_payment_accounts',
  'business_platform_subscriptions','business_billing_settings','payments'] loop
  begin
   execute format('insert into public.%I(id,business_id) values (%L,%L)',t,
    '00000000-0000-0000-0000-000000000073','00000000-0000-0000-0000-000000000001');
   raise exception 'Manager administrative write allowed for %',t;
  exception when insufficient_privilege then null; end;
 end loop;
end $$;
-- Even ordinary financial authority cannot directly amend bookings or evidence.
do $$ declare actor text; begin
 foreach actor in array array['00000000-0000-0000-0000-000000000011',
  '00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000013'] loop
  perform set_config('test.uid',actor,true);
  begin
   update public.bookings set total_cents=2000,balance_due_cents=2000
    where id='00000000-0000-0000-0000-000000000031';
   raise exception 'Direct financial booking update allowed for %',actor;
  exception when insufficient_privilege then null; end;
  begin
   update public.booking_items set quantity=3 where id='00000000-0000-0000-0000-000000000044';
   raise exception 'Direct item change allowed for %',actor;
  exception when insufficient_privilege then null; end;
  begin
   insert into public.booking_amendment_financial_adjustments(id,business_id)
    values ('00000000-0000-0000-0000-000000000074','00000000-0000-0000-0000-000000000001');
   raise exception 'Direct amendment evidence allowed for %',actor;
  exception when insufficient_privilege then null; end;
  update public.bookings set notes='Operational update'
   where id='00000000-0000-0000-0000-000000000031';
  if not found then raise exception 'Operational update denied for %',actor; end if;
 end loop;
end $$;
select set_config('test.uid','00000000-0000-0000-0000-000000000013',true);
select set_config('test.uid','00000000-0000-0000-0000-000000000012',true);
select public.set_employee_financial_permission('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021',false);
select set_config('test.uid','00000000-0000-0000-0000-000000000013',true);
do $$ begin
 if public.can_manage_ordinary_financials('00000000-0000-0000-0000-000000000001') then raise exception 'revoked grant persisted'; end if;
 if exists(select 1 from public.jira127_financial_bookings) then raise exception 'revoked user retrieved financial booking'; end if;
end $$;
reset role;
update public.employees set is_active=false where id='00000000-0000-0000-0000-000000000021';
set local role authenticated;
select set_config('test.uid','00000000-0000-0000-0000-000000000013',true);
do $$ begin
 if public.can_manage_ordinary_financials('00000000-0000-0000-0000-000000000001') then raise exception 'inactive employee allowed'; end if;
end $$;
reset role;
do $$ begin
 if (select count(*) from public.employee_financial_permission_audit)<>2 then raise exception 'audit count'; end if;
 if not exists(select 1 from public.employee_financial_permission_audit where previous_value and not new_value) then raise exception 'missing revoke audit'; end if;
end $$;
rollback;
