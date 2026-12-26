\set ON_ERROR_STOP on
begin;
do $$ begin
 if has_table_privilege('authenticated','public.booking_manage_tokens','select')
 or has_any_column_privilege('authenticated','public.booking_manage_tokens','select')
 or has_function_privilege('authenticated','public.swap_booking_rental_item(uuid,uuid,uuid,uuid)','execute')
 or has_function_privilege('service_role','public.swap_booking_rental_item(uuid,uuid,uuid,uuid)','execute')
 then raise exception 'legacy entry point remains accessible'; end if;
end $$;
select set_config('test.role','service_role',true);
insert into public.businesses values ('00000000-0000-0000-0000-000000000001',false);
insert into public.business_members values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','owner');
insert into public.jobs(id,business_id,status,is_deleted) values ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000001','scheduled',false);
insert into public.bookings(id,business_id,job_id,total_cents,balance_due_cents,status)
 values ('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031',1000,1000,'confirmed');
insert into public.invoices(id,business_id,job_id,status,is_deleted,balance_due_cents,grand_total_cents,amount_paid_cents,currency,deposit_required_cents)
 values ('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','sent',false,1000,1000,0,'USD',1000);
select set_config('test.uid','00000000-0000-0000-0000-000000000011',true);
create function pg_temp.expect_state(expected text) returns void language plpgsql as $$
declare actual text;
begin
 actual:=public.technician_operational_payment_summary_v2('00000000-0000-0000-0000-000000000031')->>'payment_state';
 if actual is distinct from expected then raise exception 'Expected %, got %',expected,actual; end if;
end $$;
select pg_temp.expect_state('payment_required_before_delivery');
insert into public.payment_attempts(id,business_id,invoice_id,status)
 values ('00000000-0000-0000-0000-000000000071','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000051','failed');
select pg_temp.expect_state('office_attention_required');
delete from public.payment_attempts;
update public.invoices set balance_due_cents=600,amount_paid_cents=400;
update public.bookings set balance_due_cents=600;
insert into public.payments values ('00000000-0000-0000-0000-000000000061','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000051',400,0,'succeeded','USD');
select pg_temp.expect_state('payment_required_before_delivery');
update public.jobs set status='completed';
select pg_temp.expect_state('outstanding_balance');
update public.invoices set balance_due_cents=0,amount_paid_cents=1000,status='paid';
select pg_temp.expect_state('financial_state_unavailable');
update public.bookings set balance_due_cents=0;
select pg_temp.expect_state('financial_state_unavailable');
update public.payments set amount_cents=1000;
select pg_temp.expect_state('fully_paid');
update public.payments set refunded_amount_cents=1000;
select pg_temp.expect_state('office_attention_required');
delete from public.payments;
update public.invoices set balance_due_cents=null;
select pg_temp.expect_state('financial_state_unavailable');
update public.invoices set balance_due_cents=0,grand_total_cents=0,amount_paid_cents=0,status='paid';
update public.bookings set total_cents=0,balance_due_cents=0;
select pg_temp.expect_state('no_payment_required');
-- Historical Job 150 analogue: paid job flag and zero booking balance without ledger evidence.
update public.invoices set grand_total_cents=1000,amount_paid_cents=1000;
update public.bookings set total_cents=1000;
select pg_temp.expect_state('financial_state_unavailable');
delete from public.invoices;
select pg_temp.expect_state('office_attention_required');
rollback;
