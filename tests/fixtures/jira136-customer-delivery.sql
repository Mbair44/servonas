\set standalone false
\if :{?draft_invoice}
\else
\set draft_invoice false
\endif
\set original_chairs 4
\set original_chair_price 250
\set reserved_chairs 16
\if :draft_invoice
\set paid 0
\set balance 4170
\else
\set paid 2085
\endif
\set balance 2085
\set revised_balance 3601
begin;
select set_config('jira136.fixture_paid', :'paid', true),set_config('jira136.fixture_balance', :'revised_balance', true);
set local search_path=public,extensions;
set local request.jwt.claim.role='service_role';
create function pg_temp.f(text) returns uuid language sql immutable as $$select md5('jira136-full:'||$1)::uuid$$;
insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,email_confirmed_at,created_at,updated_at)
 values(pg_temp.f('actor'),'jira136-fixture@example.test','{}','{}',now(),now(),now());
insert into businesses(id,name,slug,business_model,enabled_modules)
 values(pg_temp.f('business'),'Jira 136 fixture','jira136-full-fixture','rentals','["booking","payments","customers"]');
insert into business_members(business_id,user_id,role) values(pg_temp.f('business'),pg_temp.f('actor'),'owner');
insert into booking_settings(business_id,public_slug,timezone,buffer_minutes)
 values(pg_temp.f('business'),'jira136-full-fixture','America/Phoenix',60);
insert into customers(id,business_id,first_name,last_name,email,phone)
 values(pg_temp.f('customer'),pg_temp.f('business'),'Test','Customer','jira136-fixture@example.test','4805550101');
insert into jobs(id,business_id,customer_id,title,status,starts_at,ends_at,subtotal,tax_amount,booking_source,payment_status)
 values(pg_temp.f('job'),pg_temp.f('business'),pg_temp.f('customer'),'Synthetic rental','scheduled','2035-12-25 07:00Z','2035-12-26 06:59Z',55,3.20,'website','partially_paid');
insert into bookings(id,business_id,customer_id,job_id,rental_date,first_name,last_name,email,phone,address,city,zip_code,
 event_start_time,event_end_time,status,rental_starts_at,rental_ends_at,subtotal_cents,discount_cents,tax_cents,total_cents,
 amount_paid_cents,balance_due_cents,deposit_cents,assisted_pricing_snapshot,tax_snapshot,final_payment_authorized_at,balance_charge_scheduled_for)
 values(pg_temp.f('booking'),pg_temp.f('business'),pg_temp.f('customer'),pg_temp.f('job'),'2035-12-25','Test','Customer',
 'jira136-fixture@example.test','4805550101','1 Test Way','Gilbert','85234','00:00','23:59','confirmed',
 '2035-12-25 07:00Z','2035-12-26 06:59Z',5500,0,320,4170,:paid,:balance,2085,
 '{"subtotalCents":5500,"discountCents":1650,"totalCents":4170}',
 '{"version":1,"settings":{"displayMode":"exclusive","taxEnabled":true,"calculationMethod":"manual","manualTaxRateBasisPoints":800},"customerExempt":false,"lines":[{"id":"rental","amountCents":5500,"taxCents":320},{"id":"delivery","amountCents":0,"discountCents":0,"taxCents":0,"taxableBasisCents":0}]}',now(),'2035-12-26 06:59Z');
insert into inventory_items(id,business_id,name,daily_price_cents,active,allow_quantity,stock_quantity,power_outlets_required)
 values(pg_temp.f('table'),pg_temp.f('business'),'Table',1000,true,true,31,0),
 (pg_temp.f('chair'),pg_temp.f('business'),'Chair',250,true,true,210,0);
insert into rental_listing_inventory_requirements(business_id,listing_inventory_item_id,resource_inventory_item_id,quantity_required)
 values(pg_temp.f('business'),pg_temp.f('table'),pg_temp.f('table'),1),
 (pg_temp.f('business'),pg_temp.f('chair'),pg_temp.f('chair'),1) on conflict do nothing;
insert into booking_items(id,booking_id,inventory_item_id,rental_date,quantity,unit_price_cents,status)
 values(pg_temp.f('oldtable'),pg_temp.f('booking'),pg_temp.f('table'),'2035-12-25',2,2250,'confirmed'),
 (pg_temp.f('oldchair'),pg_temp.f('booking'),pg_temp.f('chair'),'2035-12-25',:original_chairs,:original_chair_price,'confirmed');
\if :standalone
\else
insert into booking_bundle_selections(business_id,booking_id,bundle_snapshot,selection_snapshot,weekday_price_cents,rental_subtotal_cents,addon_cents)
 values(pg_temp.f('business'),pg_temp.f('booking'),'{"name":"Historical package"}','{"items":[],"direct":[]}',4500,5500,1000);
\endif
insert into booking_inventory_reservations(business_id,booking_id,booking_item_id,listing_inventory_item_id,resource_inventory_item_id,
 quantity,revenue_allocation_weight,rental_starts_at,rental_ends_at)
 values(pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('oldtable'),pg_temp.f('table'),pg_temp.f('table'),2,2,'2035-12-25 07:00Z','2035-12-26 06:59Z'),
 (pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('oldchair'),pg_temp.f('chair'),pg_temp.f('chair'),:reserved_chairs,:reserved_chairs,'2035-12-25 07:00Z','2035-12-26 06:59Z');
\if :draft_invoice
insert into invoices(id,business_id,invoice_number,customer_id,job_id,status,title,currency,subtotal_cents,
 discount_total_cents,tax_total_cents,grand_total_cents,balance_due_cents)
 values(pg_temp.f('invoice'),pg_temp.f('business'),'J136-FIXTURE',pg_temp.f('customer'),pg_temp.f('job'),
 'draft','Synthetic draft','USD',5500,1650,320,4170,4170);
insert into invoice_line_items(business_id,invoice_id,name_snapshot,quantity,unit_type_snapshot,unit_price_cents,
 discount_type,discount_value,line_discount_cents,line_subtotal_cents,taxable_amount_cents,tax_amount_cents,line_total_cents)
 values(pg_temp.f('business'),pg_temp.f('invoice'),'Historical package',1,'rental',5500,'fixed',1650,1650,5500,3850,320,4170);
\else
insert into payments(business_id,booking_id,job_id,provider,provider_account_id,provider_payment_intent_id,status,amount_cents,
 refunded_amount_cents,currency,idempotency_key,net_amount_cents,paid_at)
 values(pg_temp.f('business'),pg_temp.f('booking'),pg_temp.f('job'),'stripe','acct_fixture','pi_fixture_136','succeeded',2085,0,'USD','fixture:136',2085,now());
\endif
-- Restore the agreed historical aggregate after ledger synchronization.
update bookings set subtotal_cents=5500,discount_cents=0,tax_cents=320,total_cents=4170,amount_paid_cents=:paid,
 balance_due_cents=:balance,assisted_pricing_snapshot='{"subtotalCents":5500,"discountCents":1650,"totalCents":4170}',
 final_payment_authorized_at=now(),balance_charge_scheduled_for='2035-12-26 06:59Z'
 where id=pg_temp.f('booking');
update jobs set status='scheduled' where id=pg_temp.f('job');
update rental_operations set status='scheduled' where booking_id=pg_temp.f('booking');
insert into booking_manage_tokens(business_id,booking_id,token_hash,source)
 values(pg_temp.f('business'),pg_temp.f('booking'),'jira136-synthetic-token-hash','system');

-- Canonical synthetic delivery evidence replaces the generic fixture totals.
update bookings set total_cents=5820,balance_due_cents=5820-:paid,delivery_fee_cents=0
 where id=pg_temp.f('booking');
\if :draft_invoice
update invoice_line_items set discount_type='none',discount_value=0,line_discount_cents=0,
 taxable_amount_cents=5500,line_total_cents=5820 where invoice_id=pg_temp.f('invoice');
update invoices set discount_total_cents=0,grand_total_cents=5820,balance_due_cents=5820
 where id=pg_temp.f('invoice');
\endif
select set_config('jira136.delivery_draft', :'draft_invoice',true);
create temporary table delivery_base as select updated_at from bookings where id=pg_temp.f('booking');
do $$
declare result jsonb; q jsonb; base timestamptz;
begin
 select updated_at into base from delivery_base;
 q:='{"address":{"line1":"2 Test Way","city":"Gilbert","state":"AZ","postalCode":"85234"},"feeCents":500,"taxCents":40,"taxable":true,"distanceMiles":5,"rule":{},"origin":{},"destination":{},"pricingMethod":"distance","provider":"fixture","providerMetadata":{}}';
 if current_setting('jira136.delivery_draft')='true' then
  q:=q||'{"taxCents":0,"taxable":false}'::jsonb;
 end if;
 begin
  perform commit_customer_delivery_amendment(pg_temp.f('business'),pg_temp.f('booking'),'jira136-synthetic-token-hash',base,
    q||'{"taxCents":999}'::jsonb,'delivery:bad-tax');
  raise exception 'Invalid tax accepted';
 exception when serialization_failure then null; end;
 begin
  perform commit_customer_delivery_amendment(pg_temp.f('business'),pg_temp.f('booking'),'bad-token',base,q,'delivery:fixture');
  raise exception 'Invalid token accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform commit_customer_delivery_amendment(pg_temp.f('business'),pg_temp.f('booking'),'jira136-synthetic-token-hash',base-interval '1 second',q,'delivery:fixture');
  raise exception 'Stale revision accepted';
 exception when serialization_failure then null; end;
 result:=commit_customer_delivery_amendment(pg_temp.f('business'),pg_temp.f('booking'),'jira136-synthetic-token-hash',base,q,'delivery:fixture');
 if not coalesce((result->>'committed')::boolean,false) then raise exception 'Commit failed'; end if;
 if not exists(select 1 from bookings where id=pg_temp.f('booking') and total_cents=case when current_setting('jira136.delivery_draft')='true' then 6320 else 6360 end
  and tax_cents=case when current_setting('jira136.delivery_draft')='true' then 320 else 360 end
  and balance_due_cents=case when current_setting('jira136.delivery_draft')='true' then 6320 else 4275 end and final_payment_authorized_at is null and balance_charge_scheduled_for is null
  and delivery_address='2 Test Way') then raise exception 'Booking reconciliation failed'; end if;
 if not exists(select 1 from jobs where id=pg_temp.f('job') and service_address like '2 Test Way%' and payment_status=
   case when current_setting('jira136.delivery_draft')='true' then 'unpaid' else 'partially_paid' end)
  then raise exception 'Job reconciliation failed'; end if;
 if current_setting('jira136.delivery_draft')='true' and not exists(select 1 from invoices
  where id=pg_temp.f('invoice') and grand_total_cents=6320 and fee_total_cents=500 and balance_due_cents=6320) then
  raise exception 'Draft invoice reconciliation failed'; end if;
 result:=commit_customer_delivery_amendment(pg_temp.f('business'),pg_temp.f('booking'),'jira136-synthetic-token-hash',base,q,'delivery:fixture');
 if not coalesce((result->>'idempotent')::boolean,false) then raise exception 'Replay failed'; end if;
 if (select count(*) from booking_amendment_financial_adjustments where booking_id=pg_temp.f('booking'))<>1
  then raise exception 'Duplicate adjustment'; end if;
end $$;
rollback;
