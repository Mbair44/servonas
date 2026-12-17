-- Financial commits use these two guarded transitions. The original lifecycle
-- constraint predates the commit RPC and omitted both states.
begin;
alter table public.booking_amendment_revisions
 drop constraint booking_amendment_revisions_status_check;
alter table public.booking_amendment_revisions
 add constraint booking_amendment_revisions_status_check
 check(status in ('draft','previewed','awaiting_acceptance','ready_to_commit',
  'committing','committed','recovery_required','rejected','expired','cancelled'));
commit;
