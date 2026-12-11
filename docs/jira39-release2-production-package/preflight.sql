-- Jira #39 Release 2 production preflight.
-- READ ONLY. Returns one JSON row. No writes and no supabase_migrations ledger.
with
checks(category,object_name,status,detail) as (
  /* Existing production prerequisites. */
  select 'existing-prerequisite','public.'||x.name,
    case when to_regclass('public.'||x.name) is null then 'MISSING' else 'PASS' end,
    'Relation must already exist before Release 2'
  from (values
    ('bookings'),('booking_amendment_revisions'),('booking_amendment_acceptances'),
    ('booking_change_audit'),('payments'),('payment_refunds'),
    ('booking_inventory_reservations'),('booking_settings'),('inventory_items')
  ) x(name)

  union all
  select 'existing-prerequisite-column',x.table_name||'.'||x.column_name,
    case when c.column_name is null then 'MISSING' else 'PASS' end,
    coalesce(c.data_type,'Column is absent')
  from (values
    ('booking_inventory_reservations','business_id'),('booking_inventory_reservations','booking_id'),
    ('booking_inventory_reservations','booking_item_id'),('booking_inventory_reservations','listing_inventory_item_id'),
    ('booking_inventory_reservations','resource_inventory_item_id'),('booking_inventory_reservations','quantity'),
    ('booking_inventory_reservations','rental_starts_at'),('booking_inventory_reservations','rental_ends_at'),
    ('payments','id'),('payments','business_id'),('payments','job_id'),('payments','amount_cents'),
    ('payments','refunded_amount_cents'),('payments','status'),('payments','provider'),
    ('payment_refunds','id'),('payment_refunds','business_id'),('payment_refunds','payment_id'),
    ('payment_refunds','amount_cents'),('payment_refunds','status'),
    ('bookings','id'),('bookings','business_id'),('bookings','job_id'),('bookings','total_cents'),('bookings','balance_due_cents')
  ) x(table_name,column_name)
  left join information_schema.columns c
    on c.table_schema='public' and c.table_name=x.table_name and c.column_name=x.column_name

  union all
  select 'existing-prerequisite-function','public.has_business_role(uuid,text[])',
    case when to_regprocedure('public.has_business_role(uuid,text[])') is null then 'MISSING' else 'PASS' end,
    'Required by tenant RLS policies'

  union all
  select 'existing-prerequisite-index','public.booking_inventory_reservations_capacity_idx',
    case when to_regclass('public.booking_inventory_reservations_capacity_idx') is null then 'MISSING' else 'PASS' end,
    'Existing resource/date availability index'

  /* Evidence that 00600 and 00700 are already represented. */
  union all
  select '00600-evidence','ticket39 evidence tables',
    case when to_regclass('public.booking_amendment_financial_snapshots') is not null
       and to_regclass('public.booking_amendment_refund_intents') is not null
       and to_regclass('public.booking_amendment_fulfillment_revisions') is not null
      then 'PASS' else 'MISSING' end,
    'Presence of all three objects attributable to Ticket39 00600'

  union all
  select '00700-evidence','ticket39 evidence write functions',
    case when to_regprocedure('public.persist_booking_amendment_financial_snapshot(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text)') is not null
       and to_regprocedure('public.create_booking_amendment_refund_intent(uuid,uuid,uuid,uuid,uuid,bigint,text,text)') is not null
       and to_regprocedure('public.persist_booking_amendment_fulfillment_revision(uuid,uuid,uuid,uuid,jsonb)') is not null
      then 'PASS' else 'MISSING' end,
    'Presence of Ticket39 00700 write paths'

  union all
  select '00700-provenance','timestamp 20261210000700',
    'UNRESOLVED',
    'Repository has distinct Ticket39 and Jira126 files with this timestamp; production object evidence cannot prove filename provenance'

  /* Upcoming objects: absence is expected before the atomic bundle executes. */
  union all
  select 'upcoming-00800','booking_amendment_financial_adjustments',
    case when to_regclass('public.booking_amendment_financial_adjustments') is null then 'NOT_APPLIED' else 'PRESENT' end,
    'Introduced by 00800; not a preflight failure'
  union all
  select 'upcoming-01300','ticket39_apply_inventory_delta trigger',
    case when exists(select 1 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='booking_amendment_financial_adjustments' and t.tgname='ticket39_apply_inventory_delta' and not t.tgisinternal) then 'PRESENT' else 'NOT_APPLIED' end,
    'Introduced by 01300; not a preflight failure'

  /* Exact functions being replaced or introduced. */
  union all
  select 'function',x.display_name,
    case when f.oid is null then 'MISSING' else 'PASS' end,
    case when f.oid is null then 'Exact function identity absent' else jsonb_build_object(
      'identity',pg_get_function_identity_arguments(f.oid),
      'owner',r.rolname,
      'security_definer',f.prosecdef,
      'acl',coalesce(f.proacl::text,'PUBLIC_DEFAULT'),
      'definition_md5',md5(pg_get_functiondef(f.oid))
    )::text end
  from (values
    ('public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text)'),
    ('public.claim_booking_amendment_refund_intent(uuid,uuid)'),
    ('public.commit_booking_amendment_setup(uuid,uuid,uuid,uuid,bigint,bigint,bigint,bigint,bigint,jsonb,text,jsonb,jsonb,bigint,bigint,bigint,bigint,bigint,bigint,bigint,text,text,uuid)'),
    ('public.commit_booking_amendment_setup_derived(uuid,uuid,uuid,uuid)'),
    ('public.lock_booking_financial_operations(uuid,uuid)')
  ) x(display_name)
  left join lateral (select to_regprocedure(x.display_name) as oid) q on true
  left join pg_proc f on f.oid=q.oid
  left join pg_roles r on r.oid=f.proowner

  union all
  select 'function-permission',x.display_name,
    case when f.oid is null then 'MISSING'
      when has_function_privilege('anon',f.oid,'EXECUTE')
        or has_function_privilege('authenticated',f.oid,'EXECUTE')
        or not has_function_privilege('service_role',f.oid,'EXECUTE')
        then 'MISMATCH' else 'PASS' end,
    'Expected service_role-only execution'
  from (values
    ('public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text)'),
    ('public.claim_booking_amendment_refund_intent(uuid,uuid)'),
    ('public.commit_booking_amendment_setup(uuid,uuid,uuid,uuid,bigint,bigint,bigint,bigint,bigint,jsonb,text,jsonb,jsonb,bigint,bigint,bigint,bigint,bigint,bigint,bigint,text,text,uuid)'),
    ('public.commit_booking_amendment_setup_derived(uuid,uuid,uuid,uuid)'),
    ('public.lock_booking_financial_operations(uuid,uuid)')
  ) x(display_name)
  left join lateral (select to_regprocedure(x.display_name) as oid) q on true
  left join pg_proc f on f.oid=q.oid

  union all
  select 'post-migration','pgcrypto digest(text,text)',
    case when to_regprocedure('digest(text,text)') is null then 'MISSING' else 'PASS' end,
    'Definition hashes use built-in md5; digest availability is reported separately'

  union all
  select 'post-migration','function ACL/definition capture',
    case when count(q.oid)=5 then 'PASS' else 'MISMATCH' end,
    'Five replaced/introduced financial functions must return owner, security_definer, ACL and definition_md5'
  from (values
    ('public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text)'),
    ('public.claim_booking_amendment_refund_intent(uuid,uuid)'),
    ('public.commit_booking_amendment_setup(uuid,uuid,uuid,uuid,bigint,bigint,bigint,bigint,bigint,jsonb,text,jsonb,jsonb,bigint,bigint,bigint,bigint,bigint,text,text,uuid)'),
    ('public.commit_booking_amendment_setup_derived(uuid,uuid,uuid,uuid)'),
    ('public.lock_booking_financial_operations(uuid,uuid)')
  ) x(display_name)
  left join lateral (select to_regprocedure(x.display_name) as oid) q on true
),
summary as (
 select
   count(*) filter(where status='PASS') as pass_count,
   count(*) filter(where status='MISSING') as missing_count,
   count(*) filter(where status='MISMATCH') as mismatch_count,
   count(*) filter(where status='UNRESOLVED') as unresolved_count,
   jsonb_agg(jsonb_build_object('category',category,'object',object_name,'status',status,'detail',detail) order by category,object_name) as checks
 from checks
)
select jsonb_build_object(
 'read_only',true,
 'ledger_used',false,
 'candidate','008a864921b12e8fb9d849eb54d4aba68418da1a',
 'decision_matrix',jsonb_build_array(
   jsonb_build_object('condition','MISSING or MISMATCH in existing-prerequisite or existing function checks','decision','BLOCKED','action','Do not execute combined.sql'),
   jsonb_build_object('condition','00600/00700 evidence MISSING or UNRESOLVED','decision','PROVENANCE_REQUIRED','action','Resolve object provenance before execution'),
   jsonb_build_object('condition','Only upcoming objects are NOT_APPLIED','decision','ELIGIBLE_FOR_MANUAL_REVIEW','action','Review combined.sql and backup outputs'),
   jsonb_build_object('condition','Any post-migration check fails','decision','RECOVERY_REQUIRED','action','Keep feature gates disabled and use reviewed forward recovery')
 ),
 'summary',jsonb_build_object('pass_count',pass_count,'missing_count',missing_count,'mismatch_count',mismatch_count,'unresolved_count',unresolved_count),
 'checks',checks
) as jira39_preflight
from summary;
