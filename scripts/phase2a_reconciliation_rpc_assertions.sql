-- Live migrated-schema coverage for the guard and reconciliation resolution RPCs.
-- Runs only against disposable fixture identities.
begin;
set local statement_timeout='30s';
set local search_path=public;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000009917',true);

do $$
declare
  before_schedule timestamptz;
  guard_a jsonb;
  guard_b jsonb;
  cancel_a jsonb;
  exception_a uuid;
  exception_b uuid;
  audit_before integer;
  audit_after integer;
  failed boolean;
begin
  select balance_charge_scheduled_for into before_schedule from bookings where id='00000000-0000-0000-0000-000000001117';

  -- An incomplete historical reconciliation cannot clear the safeguard.
  failed:=false;
  begin
    perform repair_booking_from_paid_invoice_ledger('cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000001117','pi_issue99_missing');
  exception when others then failed:=sqlerrm='successful_payment_intent_not_found'; end;
  if not failed or (select balance_charge_scheduled_for from bookings where id='00000000-0000-0000-0000-000000001117') is distinct from before_schedule then
    raise exception 'incomplete guard request changed collection safeguard';
  end if;

  -- A fully validated historical ledger repair clears the safeguard.
  guard_a:=repair_booking_from_paid_invoice_ledger('cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000001117','pi_issue99_guard');
  audit_before:=(select count(*) from billing_audit_events where payment_id='00000000-0000-0000-0000-000000004117' and event_type='historical_paid_ledger_repaired');
  guard_b:=repair_booking_from_paid_invoice_ledger('cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000001117','pi_issue99_guard');
  audit_after:=(select count(*) from billing_audit_events where payment_id='00000000-0000-0000-0000-000000004117' and event_type='historical_paid_ledger_repaired');
  if guard_a<>guard_b or audit_before<>1 or audit_after<>1 or
     (select amount_paid_cents from bookings where id='00000000-0000-0000-0000-000000001117')<>5000 or
     (select balance_due_cents from bookings where id='00000000-0000-0000-0000-000000001117')<>0 or
     (select balance_charge_scheduled_for from bookings where id='00000000-0000-0000-0000-000000001117') is not null then
    raise exception 'guard RPC validation/idempotency failed: a=% b=% audit_before=% audit_after=% booking=%/% schedule=%',guard_a,guard_b,audit_before,audit_after,(select amount_paid_cents from bookings where id='00000000-0000-0000-0000-000000001117'),(select balance_due_cents from bookings where id='00000000-0000-0000-0000-000000001117'),(select balance_charge_scheduled_for from bookings where id='00000000-0000-0000-0000-000000001117');
  end if;

  -- Unauthorized and cross-tenant resolution requests are rejected.
  select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000009918',true);
  failed:=false;
  begin
    perform resolve_reconciliation_booking_cancellation('cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000001217','test_booking','unauthorized');
  exception when others then failed:=sqlerrm='not_authorized'; end;
  if not failed then raise exception 'unauthorized resolution was accepted'; end if;
  select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000009917',true);
  failed:=false;
  begin
    perform resolve_reconciliation_booking_cancellation('dd25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000000999','test_booking','cross tenant');
  exception when others then failed:=sqlerrm='not_authorized'; end;
  if not failed then raise exception 'cross-tenant resolution was accepted'; end if;

  -- Authorized cancellation clears only the future receivable and writes both audits.
  audit_before:=(select count(*) from reconciliation_resolution_audit where booking_id='00000000-0000-0000-0000-000000001217');
  cancel_a:=resolve_reconciliation_booking_cancellation('cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000001217','test_booking','issue99 disposable resolution',true,'historical_reconciliation');
  failed:=false;
  begin
    perform resolve_reconciliation_booking_cancellation('cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000001217','test_booking','issue99 disposable resolution',true,'historical_reconciliation');
  exception when others then failed:=sqlerrm='booking_is_not_cancellable'; end;
  audit_after:=(select count(*) from reconciliation_resolution_audit where booking_id='00000000-0000-0000-0000-000000001217');
  if not failed or audit_before<>0 or audit_after<>1 or (select status from bookings where id='00000000-0000-0000-0000-000000001217')<>'cancelled' or (select balance_due_cents from bookings where id='00000000-0000-0000-0000-000000001217')<>0 then
    raise exception 'resolution RPC validation/idempotency failed';
  end if;

  -- Exception documentation is idempotent for the same validated request.
  exception_a:=document_reconciliation_exception('cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000001217',null,null,'historical_reconciliation','issue99 exception','disposable evidence',0);
  exception_b:=document_reconciliation_exception('cb25acc0-3623-4c06-9041-89a88f4ad6ed','00000000-0000-0000-0000-000000001217',null,null,'historical_reconciliation','issue99 exception','disposable evidence',0);
  if exception_a<>exception_b or (select count(*) from reconciliation_resolution_audit where booking_id='00000000-0000-0000-0000-000000001217' and action='document_exception')<>1 then
    raise exception 'exception resolution duplicated audit history';
  end if;
  raise notice 'Phase 2A live reconciliation RPC assertions: PASS';
end $$;
rollback;
