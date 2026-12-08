-- Read-only verification for the three manual #99 migrations.
select jsonb_build_object(
  'record_rental_stripe_payment',
    to_regprocedure(
      'public.record_rental_stripe_payment(uuid,uuid,uuid,uuid,uuid,text,text,text,text,bigint,bigint,bigint,bigint,text,text,timestamptz,text,text)'
    ) is not null,
  'guard_automatic_rental_collection',
    to_regprocedure('public.guard_automatic_rental_collection(uuid,uuid,uuid)') is not null,
  'resolve_rental_payment_reconciliation',
    to_regprocedure('public.resolve_rental_payment_reconciliation(uuid,uuid,uuid,jsonb)') is not null,
  'reconcile_booking_after_payment',
    to_regprocedure('public.reconcile_booking_after_payment()') is not null,
  'reconcile_booking_after_payment_trigger',
    exists (
      select 1
      from pg_trigger
      where tgrelid = to_regclass('public.payments')
        and tgname = 'reconcile_booking_after_payment_trigger'
        and not tgisinternal
    ),
  'payments_booking_intent_unique',
    exists (
      select 1
      from pg_indexes
      where schemaname = 'public'
        and tablename = 'payments'
        and indexname = 'payments_booking_intent_unique'
    ),
  'booking_reconciliation_columns',
    (
      exists (
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'bookings'
          and column_name = 'payment_reconciliation_status'
      )
      and exists (
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'bookings'
          and column_name = 'payment_reconciliation_reason'
      )
    ),
  'overall_status',
    case
      when to_regprocedure(
        'public.record_rental_stripe_payment(uuid,uuid,uuid,uuid,uuid,text,text,text,text,bigint,bigint,bigint,bigint,text,text,timestamptz,text,text)'
      ) is not null
      and to_regprocedure('public.guard_automatic_rental_collection(uuid,uuid,uuid)') is not null
      and to_regprocedure('public.resolve_rental_payment_reconciliation(uuid,uuid,uuid,jsonb)') is not null
      and to_regprocedure('public.reconcile_booking_after_payment()') is not null
      and exists (
        select 1 from pg_trigger
        where tgrelid = to_regclass('public.payments')
          and tgname = 'reconcile_booking_after_payment_trigger'
          and not tgisinternal
      )
      and exists (
        select 1 from pg_indexes
        where schemaname = 'public'
          and tablename = 'payments'
          and indexname = 'payments_booking_intent_unique'
      )
      and exists (
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'bookings'
          and column_name = 'payment_reconciliation_status'
      )
      and exists (
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'bookings'
          and column_name = 'payment_reconciliation_reason'
      )
        then 'PASS'
      else 'STOP'
    end
) as issue_99_post_install_verification;
