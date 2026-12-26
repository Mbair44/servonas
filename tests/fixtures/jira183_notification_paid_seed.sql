-- The booking already reflects this deposit before the recovery starts.
insert into payments(business_id,booking_id,job_id,provider,provider_account_id,amount_cents,status)
 values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003',
 '00000000-0000-0000-0000-000000000002','stripe','acct_test',9250,'succeeded');
