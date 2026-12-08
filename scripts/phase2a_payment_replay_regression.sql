-- Disposable-database regression for the #99 replay correction.
begin;
set local role service_role;
do $$
declare n integer; paid integer; due integer; after_paid integer; after_due integer;
begin
  select amount_paid_cents,balance_due_cents into paid,due from bookings where id='00000000-0000-0000-0000-000000000117';
  perform public.record_rental_stripe_payment('cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000000117','00000000-0000-0000-0000-000000000017','00000000-0000-0000-0000-000000000217','00000000-0000-0000-0000-000000000317','acct_fixture_csb','pi_3UeiW9F1apbWeAN21Gh1tJBB',null,'ch_3UeiW9F1apbWeAN21XhqWuJi',9250,298,0,8952,'USD','card','2035-11-22 21:41:51+00','deposit','issue99:reservation117:deposit');
  select count(*) into n from payments where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed' and provider_payment_intent_id='pi_3UeiW9F1apbWeAN21Gh1tJBB';
  select amount_paid_cents,balance_due_cents into after_paid,after_due from bookings where id='00000000-0000-0000-0000-000000000117';
  if n<>1 or paid<>9250 or due<>9250 or after_paid<>18500 or after_due<>0 then raise exception 'deposit recovery or aggregate adjustment failed'; end if;
  begin
    perform public.record_rental_stripe_payment('cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000000117','00000000-0000-0000-0000-000000000017','00000000-0000-0000-0000-000000000217','00000000-0000-0000-0000-000000000317','acct_fixture_csb','pi_3UeiW9F1apbWeAN21Gh1tJBB',null,'ch_3UeiW9F1apbWeAN21XhqWuJi',9251,298,0,8953,'USD','card','2035-11-22 21:41:51+00','deposit','issue99:reservation117:deposit');
    raise exception 'conflicting replay accepted';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.record_rental_stripe_payment('cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000000117','00000000-0000-0000-0000-000000000017','00000000-0000-0000-0000-000000000217','00000000-0000-0000-0000-000000000317','acct_fixture_csb','pi_unrelated_unique',null,'ch_unrelated',9250,298,0,8952,'USD','card',now(),'deposit','issue99:reservation117:deposit');
    raise exception 'unrelated unique violation swallowed';
  exception when sqlstate '23505' then null; end;
  begin
    perform public.record_rental_stripe_payment('dd25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000000117',null,null,null,'acct_fixture_other','pi_cross',null,'ch_cross',100,0,0,100,'USD','card',now(),'deposit','issue99:cross');
    raise exception 'cross tenant accepted';
  exception when sqlstate 'P0002' then null; end;
  if not exists(select 1 from payments where provider_payment_intent_id='pi_3UeiW9F1apbWeAN21Gh1tJBB' and platform_fee_cents=0) then raise exception 'historical fee changed'; end if;
end $$;
rollback;
select 'phase2a_payment_replay_regression: PASS' as result;
