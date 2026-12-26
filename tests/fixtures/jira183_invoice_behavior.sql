-- Exercise the production invoice reconciliation RPC on a separate synthetic booking.
alter table invoices add column grand_total_cents bigint,add column amount_refunded_cents bigint default 0,
 add column paid_at timestamptz;
alter table payments add column provider_receipt_url text,add column canceled_at timestamptz;
create table invoice_events(business_id uuid,invoice_id uuid,event_type text,metadata jsonb);
insert into jobs(id,business_id,status) values
 ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000001','completed');
insert into bookings(id,business_id,job_id,status,total_cents,amount_paid_cents,balance_due_cents)
 values('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000021','completed',18500,0,18500);
insert into invoices(id,business_id,job_id,status,grand_total_cents,amount_paid_cents,balance_due_cents)
 values('00000000-0000-0000-0000-000000000023','00000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000021','partially_paid',18500,9250,9250);
insert into payments(id,business_id,booking_id,job_id,invoice_id,provider,provider_account_id,amount_cents,status)
 values('00000000-0000-0000-0000-000000000024','00000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000021',
 '00000000-0000-0000-0000-000000000023','stripe','acct_fixture',9250,'succeeded');
insert into payments(id,business_id,booking_id,job_id,invoice_id,provider,provider_account_id,amount_cents,status)
 values('00000000-0000-0000-0000-000000000025','00000000-0000-0000-0000-000000000001',
 '00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000021',
 '00000000-0000-0000-0000-000000000023','stripe','acct_fixture',9250,'pending');
do $$
declare b uuid:='00000000-0000-0000-0000-000000000001';
 p uuid:='00000000-0000-0000-0000-000000000025';
 i uuid:='00000000-0000-0000-0000-000000000023';
 j uuid:='00000000-0000-0000-0000-000000000021';
 k uuid:='00000000-0000-0000-0000-000000000022';
begin
 perform reconcile_invoice_online_payment(b,p,'succeeded','pi_invoice_fixture','ch_invoice_fixture','card',null,null,null,now());
 perform reconcile_invoice_online_payment(b,p,'succeeded','pi_invoice_fixture','ch_invoice_fixture','card',null,null,null,now());
 if (select status from invoices where id=i)<>'paid' or (select balance_due_cents from invoices where id=i)<>0
  or (select amount_paid_cents from invoices where id=i)<>18500
  or (select balance_due_cents from bookings where id=k)<>0
  or (select payment_status from jobs where id=j)<>'paid' or (select status from jobs where id=j)<>'completed'
  or (select count(*) from invoice_events where invoice_id=i)<>1
 then raise exception 'Invoice replay or synchronization failed'; end if;
 begin
  perform reconcile_invoice_online_payment('00000000-0000-0000-0000-000000000099',p,'succeeded',null,null,null,null,null,null,now());
  raise exception 'Cross-tenant invoice accepted';
 exception when no_data_found then null; end;
end $$;
