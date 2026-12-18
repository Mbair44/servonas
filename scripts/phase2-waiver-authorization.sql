\set ON_ERROR_STOP on
-- Disposable local Supabase only. All fixture changes are rolled back.
begin;
update public.secure_foundation_rollout_control set paused=false where id=true;
insert into auth.users(id,email,email_confirmed_at) values
 ('b0000000-0000-4000-8000-000000000011','waiver-owner@example.com',now()),
 ('b0000000-0000-4000-8000-000000000012','waiver-other@example.com',now());
set local request.jwt.claim.sub='b0000000-0000-4000-8000-000000000011';
set local role authenticated;
select public.provision_customer_onboarding('Waiver owner','new') as own_id \gset
set local request.jwt.claim.sub='b0000000-0000-4000-8000-000000000012';
select public.provision_customer_onboarding('Waiver other','new') as other_id \gset
reset role;
update public.business_website_settings set rental_waiver_policy_text='' where business_id=:'own_id';
update public.business_website_settings set rental_waiver_policy_text='Other tenant waiver' where business_id=:'other_id';
select set_config('phase2_test.own', :'own_id', true);
select set_config('phase2_test.other', :'other_id', true);
select set_config('phase2_test.ops', '{"timezone":"America/Phoenix","payment":"manual","period":"calendar_day","additional":"full_price","deposit":0,"taxEnabled":false,"taxRate":0,"delivery":false,"pickup":true,"opens":"08:00","closes":"20:00","agreement":"existing","confirmOperations":true,"confirmTax":true,"confirmAgreement":true,"confirmPayment":true,"confirmTimezone":true}', true);
set local request.jwt.claim.sub='b0000000-0000-4000-8000-000000000011';
set local role authenticated;
do $$
declare p jsonb:=current_setting('phase2_test.ops')::jsonb;
begin
 begin
  perform public.phase2c_save_operations(current_setting('phase2_test.own')::uuid,p);
  raise exception 'Another tenant waiver was accepted';
 exception when invalid_parameter_value then null; end;
 begin
  perform public.phase2c_save_operations(current_setting('phase2_test.own')::uuid,p||'{"agreement":"none","confirmAgreement":false}'::jsonb);
  raise exception 'Unconfirmed agreement was accepted';
 exception when invalid_parameter_value then null; end;
 begin
  perform public.phase2c_save_operations(current_setting('phase2_test.own')::uuid,p||'{"agreement":"none","confirmTax":false}'::jsonb);
  raise exception 'Unconfirmed tax was accepted';
 exception when invalid_parameter_value then null; end;
 begin
  perform public.phase2c_save_operations(current_setting('phase2_test.other')::uuid,p||'{"agreement":"none"}'::jsonb);
  raise exception 'Cross-tenant update was accepted';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.business_website_settings set rental_waiver_policy_text='Owner waiver' where business_id=:'own_id';
set local role authenticated;
select public.phase2c_save_operations(:'own_id',current_setting('phase2_test.ops')::jsonb);
reset role;
do $$ begin
 if not exists(select 1 from public.business_website_settings where business_id=current_setting('phase2_test.own')::uuid and rental_waiver_policy_text='Owner waiver')
 or not exists(select 1 from public.business_website_settings where business_id=current_setting('phase2_test.other')::uuid and rental_waiver_policy_text='Other tenant waiver')
 or not exists(select 1 from public.customer_rental_setup where business_id=current_setting('phase2_test.own')::uuid and agreement_choice='existing' and agreement_confirmed_at is not null)
 then raise exception 'Waiver persistence or tenant isolation failed'; end if;
end $$;
rollback;
\echo 'PASS: waiver scope, explicit confirmations and cross-tenant authorization'
