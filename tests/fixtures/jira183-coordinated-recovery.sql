-- Run in the disposable full-schema database after the coordinated #127 seed.
-- All synthetic changes and claims are rolled back.
\set ON_ERROR_STOP on
\if :{?servonas_disposable}
\else
\echo 'Explicit servonas_disposable psql variable required'
\quit 3
\endif
do $$ begin
 if inet_server_addr() is null or not (inet_server_addr() <<= inet '127.0.0.0/8' or inet_server_addr()=inet '::1') then
  raise exception 'Loopback PostgreSQL required';
 end if;
end $$;
begin;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$
declare
 business uuid:=md5('jira127-full-collection:business')::uuid;
 booking uuid:=md5('jira127-full-collection:booking')::uuid;
 old_revision timestamptz; new_revision timestamptz; bad_revision timestamptz; old_due bigint; new_due bigint; claim uuid;
begin
 select updated_at,balance_due_cents into strict old_revision,old_due from bookings where id=booking;
 -- Model a committed amendment in the disposable fixture, preserving payments.
 update bookings set total_cents=total_cents+1000,subtotal_cents=subtotal_cents+1000,
  balance_due_cents=balance_due_cents+1000,updated_at=clock_timestamp() where id=booking;
 select updated_at,balance_due_cents into strict new_revision,new_due from bookings where id=booking;
 if new_due<>old_due+1000 then raise exception 'Revised balance missing'; end if;
 begin
  perform claim_jira183_booking_checkout(business,booking,old_due,'stale-amendment',old_revision);
  raise exception 'Stale amendment accepted';
 exception when object_not_in_prerequisite_state then null; end;
 -- A matching booking balance with inconsistent ledger evidence must be blocked.
 begin
  update bookings set amount_paid_cents=amount_paid_cents+1,balance_due_cents=balance_due_cents-1 where id=booking;
  select updated_at into bad_revision from bookings where id=booking;
  perform claim_jira183_booking_checkout(business,booking,new_due-1,'bad-evidence',bad_revision);
  raise exception 'Inconsistent payment evidence accepted';
 exception when object_not_in_prerequisite_state then null; end;
 begin
  perform claim_jira183_booking_checkout(business,booking,new_due,'stale-invoice',new_revision);
  raise exception 'Unreconciled invoice accepted';
 exception when object_not_in_prerequisite_state then null; end;
 update invoices set grand_total_cents=grand_total_cents+1000,balance_due_cents=balance_due_cents+1000
  where business_id=business and job_id=(select job_id from bookings where id=booking);
 claim:=claim_jira183_booking_checkout(business,booking,new_due,'revised-amendment',new_revision);
 if claim is null then raise exception 'Reconciled revised balance rejected'; end if;
 if claim_jira183_booking_checkout(business,booking,new_due,'revised-amendment',new_revision)<>claim
 then raise exception 'Revised claim replay duplicated'; end if;
 begin
  perform claim_jira183_booking_checkout(business,booking,new_due,'second-amendment',new_revision);
  raise exception 'Concurrent claim accepted';
 exception when object_not_in_prerequisite_state then null; end;
end $$;
rollback;
