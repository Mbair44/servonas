-- One invocation is run in each of two independent psql sessions by CI.
select public.record_rental_stripe_payment(
  'cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000000117',
  '00000000-0000-0000-0000-000000000017','00000000-0000-0000-0000-000000000217',
  '00000000-0000-0000-0000-000000000317','acct_fixture_csb',
  'pi_3UeiW9F1apbWeAN21Gh1tJBB',null,'ch_3UeiW9F1apbWeAN21XhqWuJi',9250,298,0,8952,
  'USD','card','2035-11-22 21:41:51+00','deposit','issue99:reservation117:deposit');
