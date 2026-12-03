# Bug #9 safe rescheduling deployment

This delivery enables the safe scheduling-only option: **Keep existing pricing**. It intentionally does not enable catalog repricing or manual rental-price overrides, because the current date-price preview has no authoritative tax calculation. Applying either option would risk changing financial totals without a valid tax snapshot.

## Apply order

Apply `supabase/migrations/20261203000200_safe_rental_reschedule_keep_pricing.sql` in the Supabase SQL Editor after the existing booking, shared-inventory, smart-upsell, and reschedule migrations. It is forward-only and replaces the prior reschedule trigger with a `BEFORE` trigger.

## Preflight

```sql
select to_regclass('public.bookings') as bookings,
       to_regclass('public.booking_inventory_reservations') as reservations,
       to_regclass('public.booking_change_audit') as booking_audit,
       to_regclass('public.smart_upsell_offers') as smart_upsell_offers;

select tgname, pg_get_triggerdef(oid)
from pg_trigger
where tgrelid='public.jobs'::regclass and not tgisinternal
  and tgname='reschedule_linked_booking_operations';
```

All returned relations must be non-null. The old trigger may be present; the migration replaces it.

## Postflight

```sql
select tgname, pg_get_triggerdef(oid)
from pg_trigger
where tgrelid='public.jobs'::regclass and not tgisinternal
  and tgname='reschedule_linked_booking_operations';

select routine_name
from information_schema.routines
where routine_schema='public' and routine_name='reschedule_linked_booking_operations';
```

The trigger definition must say `BEFORE UPDATE OF starts_at, ends_at`. Test using a disposable booking only: move a linked job to an available window, then verify the booking and `booking_inventory_reservations` have the same new rental window, while `total_cents`, `tax_cents`, `amount_paid_cents`, and `balance_due_cents` have not changed. Confirm an audit row with change type `rental_rescheduled_keep_existing_pricing` was written.

## Safe forward recovery

If application fails, do not manually alter reservations. Reapply the migration after correcting the database prerequisite, then retry the office update. A rejected update is transactional and leaves the old job, booking, and reservations unchanged.
