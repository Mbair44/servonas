-- Rental parent reconciliation completes the operational booking after the
-- job and pickup lifecycle finish. Keep this additive so the existing
-- migration remains immutable while the status contract matches production
-- reporting and inventory-release behavior.
begin;

alter table public.bookings drop constraint if exists bookings_status_check;
alter table public.bookings add constraint bookings_status_check
  check (status in ('pending_payment','paid','confirmed','completed','cancelled','expired','refunded'));

comment on constraint bookings_status_check on public.bookings is
  'Completed is the terminal status for a fulfilled rental booking; active inventory queries intentionally exclude it.';

commit;
