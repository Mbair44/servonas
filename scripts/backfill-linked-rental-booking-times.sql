-- One-time repair for linked rental bookings whose job schedule is already
-- correct but bookings.event_start_time/event_end_time are stale.
-- Review the affected rows first, then run the UPDATE in a transaction.

begin;

-- Preview rows that will change:
select b.id as booking_id, b.booking_number, b.job_id,
  b.event_start_time as booking_start, b.event_end_time as booking_end,
  (j.starts_at at time zone coalesce(bs.timezone, 'America/Phoenix'))::time as job_start,
  (j.ends_at at time zone coalesce(bs.timezone, 'America/Phoenix'))::time as job_end
from public.bookings b
join public.jobs j on j.id = b.job_id and j.business_id = b.business_id
left join public.booking_settings bs on bs.business_id = b.business_id
where b.job_id is not null
  and j.starts_at is not null
  and j.ends_at is not null
  and b.status not in ('cancelled', 'canceled', 'expired', 'refunded')
  and (b.event_start_time is distinct from (j.starts_at at time zone coalesce(bs.timezone, 'America/Phoenix'))::time
    or b.event_end_time is distinct from (j.ends_at at time zone coalesce(bs.timezone, 'America/Phoenix'))::time);

-- Apply the repair. This changes only the customer-facing wall-clock fields;
-- it does not change pricing, payments, or rental reservations.
update public.bookings b
set event_start_time = (j.starts_at at time zone coalesce(bs.timezone, 'America/Phoenix'))::time,
    event_end_time = (j.ends_at at time zone coalesce(bs.timezone, 'America/Phoenix'))::time,
    updated_at = now()
from public.jobs j
left join public.booking_settings bs on bs.business_id = j.business_id
where j.id = b.job_id
  and j.business_id = b.business_id
  and j.starts_at is not null
  and j.ends_at is not null
  and b.status not in ('cancelled', 'canceled', 'expired', 'refunded')
  and (b.event_start_time is distinct from (j.starts_at at time zone coalesce(bs.timezone, 'America/Phoenix'))::time
    or b.event_end_time is distinct from (j.ends_at at time zone coalesce(bs.timezone, 'America/Phoenix'))::time);

-- Inspect the result, then COMMIT. Use ROLLBACK instead if the preview was not expected.
select b.id as booking_id, b.booking_number, b.event_start_time, b.event_end_time
from public.bookings b
where b.updated_at >= now() - interval '1 minute'
  and b.job_id is not null;

commit;
