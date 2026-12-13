-- Jira #39 Phase 5 production preflight.
-- READ ONLY. Matthew must review this package before any migration execution.
-- Do not run against production from an unattended job.

-- 1. Confirm the expected migration files are present in the release artifact.
select version, name
from supabase_migrations.schema_migrations
where version in ('20260918000300','20261210000600','20261210000700','20261210000800')
order by version;

-- 2. Confirm the prerequisite lifecycle, evidence, and commit relations exist.
select table_schema, table_name
from information_schema.tables
where table_schema='public'
  and table_name in (
    'booking_amendment_revisions',
    'booking_amendment_acceptances',
    'booking_amendment_financial_snapshots',
    'booking_amendment_financial_adjustments',
    'booking_amendment_refund_intents',
    'booking_amendment_fulfillment_revisions',
    'booking_change_audit'
  )
order by table_name;

-- 3. Confirm the guarded RPC signature and service-role-only exposure.
select n.nspname as schema_name, p.proname,
       pg_get_function_identity_arguments(p.oid) as arguments,
       has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') as service_role_execute
from pg_proc p
join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public'
  and p.proname='commit_booking_amendment_setup';

-- 4. Fail-closed checks for previously accepted financial evidence.
select count(*) as invalidated_or_mutated_evidence
from public.booking_amendment_financial_snapshots s
where s.financial_fingerprint is null
   or s.accepted_at is null;

-- 5. Check for duplicate committed revisions and refund intents before activation.
select business_id, revision_id, count(*)
from public.booking_amendment_financial_adjustments
group by business_id, revision_id
having count(*) > 1;

select business_id, revision_id, payment_id, count(*)
from public.booking_amendment_refund_intents
group by business_id, revision_id, payment_id
having count(*) > 1;

-- 6. Verify no committed amendment has an unresolved tax state.
select id, business_id, amendment_id, revision_id, tax_reconciliation_status
from public.booking_amendment_financial_adjustments
where tax_reconciliation_status <> 'verified';

-- 7. Post-migration integrity check: effective booking balance cannot be
-- negative and must not exceed the effective total.
select id, business_id, total_cents, balance_due_cents
from public.bookings
where balance_due_cents < 0
   or balance_due_cents > total_cents;

-- 8. Rollback guidance (descriptive only; do not execute automatically):
-- Restore the prior application release, disable the Phase 5 feature gate, and
-- preserve all amendment evidence. Never delete accepted snapshots, committed
-- adjustments, audit rows, refund intents, or historical fulfillment revisions.
