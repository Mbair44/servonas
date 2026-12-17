\set ON_ERROR_STOP on
begin;
insert into public.business_members values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','owner'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012','manager'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013','staff'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000014','owner');
insert into public.employees values
 ('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012',true),
 ('00000000-0000-0000-0000-000000000023','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013',true);
insert into public.jobs(id,business_id,status) values
 ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000001','scheduled'),
 ('00000000-0000-0000-0000-000000000032','00000000-0000-0000-0000-000000000002','scheduled');
insert into public.bookings(id,business_id,job_id,status) values
 ('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','confirmed');
insert into public.rental_operations values
 ('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000041');
insert into public.invoices(id,business_id,job_id,status,balance_due_cents,grand_total_cents) values
 ('00000000-0000-0000-0000-000000000061','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','sent',1000,1000);
insert into public.payments(id,business_id,invoice_id,provider,status,amount_cents) values
 ('00000000-0000-0000-0000-000000000071','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000061','stripe','pending',1000);
-- Test the same owner-executed trigger context used by rental operation events.
create table public.fixture_events(operation_id uuid);
create function public.fixture_event_trigger() returns trigger language plpgsql security definer set search_path=public as $$
begin perform public.reconcile_rental_parent_after_operation_v1(new.operation_id); return new; end $$;
create trigger fixture_event after insert on public.fixture_events for each row execute function public.fixture_event_trigger();
grant insert on public.fixture_events to authenticated;

set local role anon;
do $$ begin
  begin perform public.reconcile_rental_parent_after_operation_v1('00000000-0000-0000-0000-000000000051'); raise exception 'anonymous parent call allowed'; exception when insufficient_privilege then null; end;
  begin perform public.reconcile_invoice_online_payment('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000071','succeeded',null,null,null,null,null,null,now()); raise exception 'anonymous payment call allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000013',true);
do $$ begin
  begin perform public.reconcile_rental_parent_after_operation_v1('00000000-0000-0000-0000-000000000051'); raise exception 'authenticated parent call allowed'; exception when insufficient_privilege then null; end;
  begin perform public.reconcile_invoice_online_payment('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000071','succeeded',null,null,null,null,null,null,now()); raise exception 'authenticated payment call allowed'; exception when insufficient_privilege then null; end;
end $$;
insert into public.fixture_events values ('00000000-0000-0000-0000-000000000051');
reset role;
do $$ begin
  if (select status from public.jobs where id='00000000-0000-0000-0000-000000000031') <> 'completed' then raise exception 'internal trigger failed'; end if;
end $$;
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select * from public.reconcile_invoice_online_payment('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000071','succeeded','pi_fixture',null,'card',null,null,null,now());
select * from public.reconcile_invoice_online_payment('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000071','succeeded','pi_fixture',null,'card',null,null,null,now());
reset role;
do $$ begin
  if (select amount_paid_cents from public.invoices where id='00000000-0000-0000-0000-000000000061') <> 1000 then raise exception 'replay applied twice'; end if;
end $$;
rollback;
select 'PASS: P0 lifecycle authorization boundaries' as result;
