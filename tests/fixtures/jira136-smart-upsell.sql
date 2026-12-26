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
 '{"subtotalCents":5500,"discountCents":0,"totalCents":5820}',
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
 balance_due_cents=:balance,assisted_pricing_snapshot='{"subtotalCents":5500,"discountCents":0,"totalCents":5820}',
 final_payment_authorized_at=now(),balance_charge_scheduled_for='2035-12-26 06:59Z'
 where id=pg_temp.f('booking');
update jobs set status='scheduled' where id=pg_temp.f('job');
update rental_operations set status='scheduled' where booking_id=pg_temp.f('booking');
insert into booking_manage_tokens(business_id,booking_id,token_hash,source)
 values(pg_temp.f('business'),pg_temp.f('booking'),'jira136-synthetic-token-hash','system');


update bookings set total_cents=5820,balance_due_cents=5820-:paid,delivery_fee_cents=0
 where id=pg_temp.f('booking');
insert into business_payment_accounts(business_id,provider,provider_account_id,charges_enabled)
 values(pg_temp.f('business'),'stripe','acct_smart_fixture',true);
insert into smart_upsell_offers(id,business_id,booking_id,customer_id,inventory_item_id,event_date,rental_starts_at,
 rental_ends_at,status,request_key,token_hash,original_price_cents,discount_basis_points,discount_cents,
 discounted_price_cents,tax_cents,deposit_cents,remaining_balance_increment_cents,expires_at)
 select pg_temp.f('offer'),business_id,id,customer_id,pg_temp.f('table'),rental_date,rental_starts_at,
 rental_ends_at,'sent','fixture-smart',repeat('b',64),1000,3000,300,700,56,378,378,now()+interval '2 hours'
 from bookings where id=pg_temp.f('booking');
create temporary table smart_quote as
 select jsonb_build_object('baseRevision',b.updated_at,
 'original',jsonb_build_object('subtotalCents',5500,'discountCents',0,'taxCents',320,'totalCents',5820,'paidCents',:paid,'refundedCents',0),
 'plan',jsonb_build_object('grossCents',700,'discountCents',0,'lines',jsonb_build_array(
 jsonb_build_object('inventoryItemId',pg_temp.f('table'),'quantity',1,'unitPriceCents',700,'grossCents',700,'discountCents',0,'netCents',700))),
 'revised',jsonb_build_object('subtotalCents',6200,'discountCents',0,'taxCents',376,'totalCents',6576,'balanceDueCents',6576-:paid,'additionalTaxCents',56),
 'taxSnapshot',jsonb_build_object('version',2,'settings',jsonb_build_object('displayMode','exclusive'),'lines','[]'::jsonb),
 'deltaTaxLines',jsonb_build_array(jsonb_build_object('id','rental_amendment:fixture:'||pg_temp.f('table')::text,'amountCents',700,'taxCents',56,'taxable',true,'taxableBasisCents',700)),
 'taxEvidence',jsonb_build_object('defaultCode',null,'connectedAccountId',null,'categories','[]'::jsonb),
 'inventoryDemand',jsonb_build_array(jsonb_build_object('resourceInventoryItemId',pg_temp.f('table'),'quantity',3),
 jsonb_build_object('resourceInventoryItemId',pg_temp.f('chair'),'quantity',:reserved_chairs)),
 'priceEvidence',jsonb_build_object('settings','{}'::jsonb,'items',jsonb_build_array(
 jsonb_build_object('id',pg_temp.f('table'),'datePrice',resolve_rental_date_price(pg_temp.f('business'),pg_temp.f('table'),'2035-12-25'),'configuration','{}'::jsonb)))
 ) q from bookings b where id=pg_temp.f('booking');
do $$
declare staged jsonb; result jsonb; evidence jsonb; amendment uuid;
begin
 select stage_smart_upsell_revision(pg_temp.f('offer'),repeat('b',64),(q->>'baseRevision')::timestamptz,q,now()+interval '45 minutes')
 into staged from smart_quote;
 amendment:=(staged->>'amendmentId')::uuid;
 update booking_amendments set stripe_checkout_session_id='cs_smart_fixture' where id=amendment;
 evidence:=jsonb_build_object('accountId','acct_smart_fixture','sessionId','cs_smart_fixture','intentId','pi_smart_fixture',
 'chargeId','ch_smart_fixture','amountCents',378,'currency','USD','processingFeeCents',0,'platformFeeCents',0,
 'netAmountCents',378,'method','card','occurredAt',now());
 begin
  perform finalize_smart_upsell_revision(pg_temp.f('business'),amendment,evidence||'{"accountId":"acct_wrong"}'::jsonb);
  raise exception 'Wrong account accepted';
 exception when insufficient_privilege then null; end;
 begin
  update bookings set updated_at=updated_at+interval '1 second' where id=pg_temp.f('booking');
  perform finalize_smart_upsell_revision(pg_temp.f('business'),amendment,evidence);
  raise exception 'Stale revision accepted';
 exception when serialization_failure then null; end;
 result:=finalize_smart_upsell_revision(pg_temp.f('business'),amendment,evidence);
 if not (result->>'committed')::boolean then raise exception 'Commit failed'; end if;
 result:=finalize_smart_upsell_revision(pg_temp.f('business'),amendment,evidence);
 if not (result->>'idempotent')::boolean then raise exception 'Replay failed'; end if;
 if not exists(select 1 from bookings where id=pg_temp.f('booking') and total_cents=6576
  and amount_paid_cents=2463 and balance_due_cents=4113 and final_payment_authorized_at is null)
  or not exists(select 1 from smart_upsell_offers where id=pg_temp.f('offer') and status='accepted')
  then raise exception 'Financial reconciliation failed'; end if;
 if (select count(*) from business_notifications where business_id=pg_temp.f('business')
  and dedupe_key='smart-upsell-accepted:'||pg_temp.f('offer')::text)<>1 then
  raise exception 'Durable notification missing or duplicated'; end if;
end $$;
rollback;
