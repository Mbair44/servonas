\set ON_ERROR_STOP on
set request.jwt.claim.sub='a0000000-0000-4000-8000-000000000011';
select set_config('phase2d.business', :'business', false);
select set_config('phase2d.item', :'item', false);
select set_config('phase2d.business_e', :'business_e', false);
select secure_test.ok(public.provision_customer_onboarding('Native Rentals','new')=:'business'::uuid,
 'provisioning retry returns original workspace');
select secure_test.ok((select count(*)=1 from public.business_members where business_id=:'business' and user_id=auth.uid() and role='owner'),
 'one owner membership');
select secure_test.ok((select count(*)=1 from public.business_entitlements where business_id=:'business' and status='active' and entitlement_key='starter'),
 'one active Starter entitlement');
select secure_test.ok((select count(*)=1 from public.inventory_items where business_id=:'business'),
 'concurrent rental submission creates one item');
select secure_test.denied(format('insert into public.inventory_items(business_id,name,slug,daily_price_cents,stock_quantity,active) values(%L,%L,%L,100,1,true)',
 :'business','Unreviewed','unreviewed-native'),'direct active inventory insert rejected');
create trigger fail_rental_draft before insert on public.customer_rental_drafts
 for each row execute function secure_test.fail_onboarding();
select secure_test.denied(format('select public.phase2c_create_rental(%L,%L,%L,%L,100,1)', :'business',
 '55555555-5555-4555-8555-555555555555','Rollback item','Rollback category'),
 'rental failure rejected','P0001');
drop trigger fail_rental_draft on public.customer_rental_drafts;
select secure_test.ok((select count(*)=1 from public.inventory_items where business_id=:'business')
 and not exists(select 1 from public.rental_inventory_categories where business_id=:'business' and name='Rollback category'),
 'failed rental leaves no item or category');
-- Catalog publication works before any operations or payment setup.
select secure_test.denied(format('select public.phase2d_publish_website(%L,false,%L)', :'business','native-rentals'),
 'publication requires confirmation','22023');
select public.phase2d_publish_website(:'business',true,'native-rentals');
select secure_test.ok((select status='published' and guided_launch from public.business_website_settings where business_id=:'business')
 and not exists(select 1 from public.booking_settings where business_id=:'business' and enabled)
 and not exists(select 1 from public.business_payment_accounts where business_id=:'business'),
 'catalog published without booking or Stripe');
select secure_test.denied(format('select public.phase2d_edit_website(%L,%L,%L,%L,false)', :'business','Heading','',''),
 'live editing requires confirmation','22023');
select public.phase2d_edit_website(:'business','Native rentals','Welcome','About our rentals',true);
select secure_test.ok((select current_step=2 from public.customer_onboarding where business_id=:'business'),
 'initial resume state persisted');
select public.phase2c_progress(:'business',4,array['logo']);
select secure_test.ok((select current_step=4 and 'logo'=any(skipped_tasks) from public.customer_onboarding where business_id=:'business'),
 'progress and skips persisted');
select secure_test.denied(format('select public.phase2c_enable_booking(%L,true)', :'business'),
 'incomplete booking rejected','22023');
select secure_test.denied(format('select public.phase2c_save_operations(%L,%L)', :'business','{}'),
 'unconfirmed operations rejected','22023');
select public.phase2c_review_rental(:'business',:'item',0,true,false);
select public.phase2c_save_operations(:'business','{"timezone":"America/Phoenix","payment":"manual","period":"calendar_day","additional":"full_price","deposit":0,"taxEnabled":false,"taxRate":0,"delivery":true,"pickup":false,"opens":"08:00","closes":"20:00","address":"123 Main","city":"Phoenix","state":"AZ","zip":"85001","maxMiles":25,"mileRate":200,"agreement":"none","confirmOperations":true,"confirmTax":true,"confirmAgreement":true,"confirmPayment":true,"confirmTimezone":true}');
select secure_test.ok(not (select enabled from public.booking_settings where business_id=:'business'),
 'publication does not enable bookings');
select secure_test.ok((select label='native-rentals' from public.platform_website_subdomains where business_id=:'business'),
 'unique platform address reserved');
select secure_test.ok(not public.phase2d_address_available(:'business','admin'),
 'reserved platform hostname unavailable');
select secure_test.denied(format('select public.phase2d_reserve_address(%L,%L)', :'business','admin'),
 'reserved platform hostname cannot be reserved','22023');
select public.phase2c_enable_booking(:'business',true);
select secure_test.ok((select enabled from public.booking_settings where business_id=:'business'),
 'confirmed manual zero-deposit booking enabled');
set request.jwt.claim.sub='a0000000-0000-4000-8000-000000000012';
select secure_test.denied(format('select public.phase2d_publish_website(%L,true,%L)', :'business','other-rentals'),
 'cross-tenant publication rejected');
select secure_test.denied(format('select public.phase2c_create_rental(%L,%L,%L,%L,100,1)', :'business',
 '44444444-4444-4444-8444-444444444444','Bad','Bad'),'cross-tenant inventory rejected');
set role authenticated;
do $$ begin
 if exists(select 1 from public.platform_website_subdomains where business_id=current_setting('phase2d.business')::uuid)
 or exists(select 1 from public.customer_rental_drafts where business_id=current_setting('phase2d.business')::uuid)
 then raise exception 'Cross-tenant RLS disclosure'; end if;
end $$;
reset role;
select secure_test.ok((select count(*)=1 from public.platform_website_subdomains where label='shared-native-address'),
 'conflicting hostname has one owner');
set request.jwt.claim.sub='a0000000-0000-4000-8000-000000000016';
set role authenticated;
do $$ begin
 if exists(select 1 from public.business_website_settings where business_id=current_setting('phase2d.business_e')::uuid)
 then raise exception 'Private website preview disclosed'; end if;
end $$;
reset role;
set request.jwt.claim.sub='a0000000-0000-4000-8000-000000000015';
select public.phase2c_create_rental(:'business_e','66666666-6666-4666-8666-666666666666','Pickup rental','Pickup',100,1) as pickup_item \gset
select public.phase2c_review_rental(:'business_e',:'pickup_item',0,true,false);
select public.phase2c_save_operations(:'business_e','{"timezone":"America/Phoenix","payment":"manual","period":"calendar_day","additional":"full_price","deposit":0,"taxEnabled":false,"taxRate":0,"delivery":false,"pickup":true,"opens":"08:00","closes":"20:00","agreement":"none","confirmOperations":true,"confirmTax":true,"confirmAgreement":true,"confirmPayment":true,"confirmTimezone":true}');
select public.phase2d_publish_website(:'business_e',true,'pickup-rentals');
select secure_test.ok((select status='published' from public.business_website_settings where business_id=:'business_e'),
 'pickup-only catalog can publish');
select secure_test.denied(format('select public.phase2c_enable_booking(%L,true)', :'business_e'),
 'pickup-only online booking stays disabled','22023');
set request.jwt.claim.sub='a0000000-0000-4000-8000-000000000012';
select public.provision_customer_onboarding('External Rentals','external') as external_business \gset
select secure_test.ok(not exists(select 1 from public.business_website_settings where business_id=:'external_business')
 and exists(select 1 from public.business_members where business_id=:'external_business' and user_id=auth.uid() and role='owner'),
 'external journey creates owner without website');
select secure_test.ok(not exists(
 select 1 from secure_test.phase2_members old where not exists(select 1 from public.business_members m where to_jsonb(m)=old.row)
 ) and not exists(
 select 1 from secure_test.phase2_entitlements old where not exists(select 1 from public.business_entitlements e where to_jsonb(e)=old.row)
 ),'existing memberships and entitlements unchanged');
select count(*) as total_assertions_including_phase1 from secure_test.assertions;
