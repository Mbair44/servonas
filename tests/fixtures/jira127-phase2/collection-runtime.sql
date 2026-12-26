\set ON_ERROR_STOP on
begin;
-- Extend the synthetic schema with the columns used by the real collection RPC.
alter table public.bookings add column payment_reconciliation_status text;
alter table public.invoices add column customer_id uuid,add column paid_at timestamptz,add column updated_by uuid;
alter table public.payments alter column id set default gen_random_uuid(),
 add column customer_id uuid,add column job_id uuid,add column booking_id uuid,add column provider text,
 add column idempotency_key text,add column payment_method_type text,add column net_amount_cents bigint,
 add column paid_at timestamptz,add column received_at timestamptz,add column offline_reference text,add column recorded_by uuid;
alter table public.invoice_events alter column id set default gen_random_uuid(),add column invoice_id uuid,add column event_type text,
 add column actor_user_id uuid,add column metadata jsonb;
create table public.p0_booking_checkout_claims(business_id uuid,booking_id uuid,status text);
create table public.completed_job_payment_operations(business_id uuid,job_id uuid,status text);
select set_config('test.role','service_role',true);
insert into public.businesses values ('00000000-0000-0000-0000-000000000001',false);
insert into public.business_members values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000015','staff');
insert into public.business_members values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','owner');
insert into public.employees values ('00000000-0000-0000-0000-000000000071','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000015',true,'active',null);
insert into public.technician_profiles values ('00000000-0000-0000-0000-000000000072','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000071','00000000-0000-0000-0000-000000000015',true,true,true,false);
select set_config('test.uid','00000000-0000-0000-0000-000000000011',true);
update public.technician_profiles set can_collect_cash_check=true;
insert into public.jobs(id,business_id,status,is_deleted) values ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000001','scheduled',false);
insert into public.job_assignments values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000072',true,'primary');
insert into public.bookings(id,business_id,job_id,total_cents,balance_due_cents) values
 ('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031',10000,10000);
insert into public.invoices(id,business_id,job_id,status,is_deleted,balance_due_cents,grand_total_cents,amount_paid_cents,currency,allow_partial_payments,minimum_partial_payment_cents)
 values ('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','sent',false,10000,10000,0,'USD',true,100);
select set_config('test.role','authenticated',true);
select set_config('test.uid','00000000-0000-0000-0000-000000000015',true);
do $$ begin
 begin
  update public.invoices set grand_total_cents=10001 where id='00000000-0000-0000-0000-000000000051';
  perform public.technician_record_job_payment('00000000-0000-0000-0000-000000000031',4000,'cash',now(),null,'invalid-total');
  raise exception 'Inconsistent invoice accepted';
 exception when check_violation then null; end;
 -- The expected rejection rolled back the synthetic invoice change.
end $$;
set local role authenticated;
do $$ declare first_id uuid; replay_id uuid; begin
 first_id:=public.technician_record_job_payment('00000000-0000-0000-0000-000000000031',4000,'cash',now(),'synthetic','collection-1');
 replay_id:=public.technician_record_job_payment('00000000-0000-0000-0000-000000000031',4000,'cash',now(),'synthetic','collection-1');
 if first_id is distinct from replay_id then raise exception 'Collection replay duplicated'; end if;
 begin
  perform public.technician_record_job_payment('00000000-0000-0000-0000-000000000031',4001,'cash',now(),null,'collection-1');
  raise exception 'Mismatched idempotency key accepted';
 exception when unique_violation then null; end;
end $$;
reset role;
-- The production reconciliation trigger updates the booking projection.
select set_config('test.role','service_role',true);
update public.bookings set balance_due_cents=6000 where id='00000000-0000-0000-0000-000000000041';
select set_config('test.role','authenticated',true);
set local role authenticated;
do $$ begin
 begin
  perform public.technician_record_job_payment('00000000-0000-0000-0000-000000000031',6001,'check',now(),null,'over');
  raise exception 'Overcollection accepted';
 exception when check_violation then null; end;
 perform public.technician_record_job_payment('00000000-0000-0000-0000-000000000031',6000,'check',now(),'check-ref','collection-2');
end $$;
reset role;
do $$ begin
 if (select balance_due_cents from public.invoices where id='00000000-0000-0000-0000-000000000051')<>0
  or (select count(*) from public.payments)<>2
  or exists(select 1 from public.payments where recorded_by is distinct from '00000000-0000-0000-0000-000000000015'::uuid or received_at is null)
 then raise exception 'Collection attribution or balance failed'; end if;
end $$;
update auth.users set banned_until=now()+interval '1 day' where id='00000000-0000-0000-0000-000000000015';
set local role authenticated;
do $$ begin
 if public.can_collect_assigned_job_payment('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031')
 then raise exception 'Banned identity still authorized'; end if;
end $$;
reset role;
update auth.users set banned_until=null where id='00000000-0000-0000-0000-000000000015';
delete from public.business_members where user_id='00000000-0000-0000-0000-000000000015';
set local role authenticated;
do $$ begin
 if public.can_collect_assigned_job_payment('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031')
 then raise exception 'Revoked membership still authorized'; end if;
end $$;
rollback;
