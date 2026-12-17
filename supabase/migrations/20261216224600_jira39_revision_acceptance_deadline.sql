-- Revision acceptance cannot outlive its immutable preview. The accepted
-- evidence row has its own, potentially earlier, expiry and is checked by the
-- commit RPC under the booking lock.
begin;
alter table public.booking_amendment_revisions
 add column acceptance_expires_at timestamptz
 generated always as (preview_expires_at) stored;
commit;
