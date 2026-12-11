-- Read-only catalog inventory for Jira #39 evidence and financial objects.
-- Run as a read-only operator against each production project. Compare the
-- returned definition fingerprints/predicates with a rehearsal of the
-- approved package. Migration history is informational only: production
-- changes have been manually applied and filenames do not prove object state.
begin transaction read only;
with expected_migrations(path,sha256,dependency_order) as (values
 ('migrations/20261211000100_ticket39_setup_amendment_evidence.sql','985c9fd066a6a52416add89169c6a43b540097dbb32c6303e22f617831a2308d',1),
 ('migrations/20261211000200_ticket39_amendment_evidence_write_paths.sql','4d185fd06ecd457e86ba717e9be42a2f9c15b869251c820d49bedb7aa83ec44d',2),
 ('migrations/20261210000800_ticket39_atomic_setup_amendment_commit.sql','74a5072b252d6154d4d851015b92a152714da91ba4ea46d4654d3e6217017409',3),
 ('migrations/20261210000900_ticket39_amendment_inventory_revalidation.sql','1a25b4e58990b180acb49510a96a860c1fc5cbae5ac38a7347c7ed019024b449',4),
 ('migrations/20261210001000_ticket39_shared_financial_lock.sql','6c4426b55b2fc769942443d39ba361abfe43c697021eef7bbb6f0828d63e9127',5),
 ('migrations/20261210001100_ticket39_refund_claim_and_payment_lock.sql','4bc65f4cd693aba3429a3a3e05f11e2190c7caec5b45738032dad57b44dc8d69',6),
 ('migrations/20261210001200_ticket39_server_derived_amendment_commit.sql','4f31e47a0a3d227f6e158f4beb59dec0f15522b28d4a68c7fc5d34b9e942539c',7),
 ('migrations/20261210001300_ticket39_production_compatibility_remediation.sql','45a43c897ae41583021a29aba6d17236736f673abe3bd1974ce741a45c51f99c',8)
), expected_relations(name) as (values
 ('booking_amendment_financial_snapshots'),('booking_amendment_refund_intents'),
 ('booking_amendment_fulfillment_revisions'),('booking_amendment_financial_adjustments')
), expected_columns(table_name,column_name) as (values
 ('booking_amendment_financial_snapshots','business_id'),('booking_amendment_financial_snapshots','amendment_id'),('booking_amendment_financial_snapshots','revision_id'),('booking_amendment_financial_snapshots','booking_id'),('booking_amendment_financial_snapshots','financial_fingerprint'),('booking_amendment_financial_snapshots','original_setup_snapshot'),('booking_amendment_financial_snapshots','proposed_setup_snapshot'),('booking_amendment_financial_snapshots','original_financial_snapshot'),('booking_amendment_financial_snapshots','proposed_financial_snapshot'),('booking_amendment_financial_snapshots','tax_snapshot'),
 ('booking_amendment_refund_intents','business_id'),('booking_amendment_refund_intents','amendment_id'),('booking_amendment_refund_intents','revision_id'),('booking_amendment_refund_intents','booking_id'),('booking_amendment_refund_intents','payment_id'),('booking_amendment_refund_intents','allocation_cents'),('booking_amendment_refund_intents','provider'),('booking_amendment_refund_intents','provider_idempotency_key'),('booking_amendment_refund_intents','status'),
 ('booking_amendment_fulfillment_revisions','business_id'),('booking_amendment_fulfillment_revisions','amendment_id'),('booking_amendment_fulfillment_revisions','revision_id'),('booking_amendment_fulfillment_revisions','booking_id'),('booking_amendment_fulfillment_revisions','fulfillment_snapshot'),('booking_amendment_fulfillment_revisions','status'),
 ('booking_amendment_financial_adjustments','business_id'),('booking_amendment_financial_adjustments','amendment_id'),('booking_amendment_financial_adjustments','revision_id'),('booking_amendment_financial_adjustments','booking_id'),('booking_amendment_financial_adjustments','additional_amount_due_cents'),('booking_amendment_financial_adjustments','collected_overpayment_cents'),('booking_amendment_financial_adjustments','adjustment_snapshot')
), expected_policies(table_name,policy_name,predicate) as (values
 ('booking_amendment_financial_snapshots','amendment financial evidence staff read','public.has_business_role(business_id,array[''owner'',''admin'',''manager''])'),
 ('booking_amendment_refund_intents','amendment refund evidence staff read','public.has_business_role(business_id,array[''owner'',''admin'',''manager''])'),
 ('booking_amendment_fulfillment_revisions','amendment fulfillment evidence staff read','public.has_business_role(business_id,array[''owner'',''admin'',''manager''])'),
 ('booking_amendment_financial_adjustments','amendment adjustments staff read','public.has_business_role(business_id,array[''owner'',''admin'',''manager''])')
), expected_functions(identity) as (values
 ('public.persist_booking_amendment_financial_snapshot(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text)'),
 ('public.create_booking_amendment_refund_intent(uuid,uuid,uuid,uuid,uuid,bigint,text,text)'),
 ('public.persist_booking_amendment_fulfillment_revision(uuid,uuid,uuid,uuid,jsonb)'),
 ('public.commit_booking_amendment_setup_derived(uuid,uuid,uuid,uuid)'),
 ('public.claim_booking_amendment_refund_intent(uuid,uuid)'),
 ('public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text)'),
 ('public.lock_booking_financial_operations(uuid,uuid)')
), expected_triggers(table_name,trigger_name,trigger_function) as (values
 ('booking_amendment_financial_adjustments','booking_amendment_inventory_revalidation','validate_booking_amendment_inventory'),
 ('booking_amendment_fulfillment_revisions','ticket39_apply_committed_fulfillment','apply_ticket39_committed_fulfillment_revision'),
 ('booking_amendment_financial_adjustments','ticket39_apply_inventory_delta','apply_ticket39_inventory_delta')
)
select 'approved-package-migration' as kind, path as object_name,
       jsonb_build_object('sha256',sha256,'dependency_order',dependency_order) as observed,
       'Compare file bytes with approved local package; this is not migration-history evidence' as note
from expected_migrations
union all
select 'evidence-relation', 'public.'||e.name,
       jsonb_build_object('exists',c.oid is not null,'rls_enabled',coalesce(c.relrowsecurity,false),'force_rls',coalesce(c.relforcerowsecurity,false)),
       'Presence and RLS state'
from expected_relations e left join pg_class c on c.oid=to_regclass('public.'||e.name)
union all
select 'evidence-column','public.'||e.table_name||'.'||e.column_name,
       jsonb_build_object('present',c.column_name is not null,'data_type',c.data_type,'nullable',c.is_nullable,'default',c.column_default),
       'Required evidence column and actual catalog definition'
from expected_columns e left join information_schema.columns c
  on c.table_schema='public' and c.table_name=e.table_name and c.column_name=e.column_name
union all
select 'evidence-constraint','public.'||r.relname||'.'||con.conname,
       jsonb_build_object('type',con.contype,'definition',pg_get_constraintdef(con.oid)),
       'Compare keys, checks and FK targets with approved package'
from pg_constraint con join pg_class r on r.oid=con.conrelid join pg_namespace n on n.oid=r.relnamespace
where n.nspname='public' and r.relname in(select name from expected_relations)
union all
select 'evidence-required-fk','public.'||e.name,
       jsonb_build_object('exists',count(con.oid)>0,'definitions',coalesce(jsonb_agg(pg_get_constraintdef(con.oid)) filter(where con.oid is not null),'[]'::jsonb)),
       'Required tenant-scoped FK to booking_amendment_revisions'
from expected_relations e left join pg_class r on r.oid=to_regclass('public.'||e.name)
left join pg_constraint con on con.conrelid=r.oid and con.contype='f'
  and pg_get_constraintdef(con.oid) like 'FOREIGN KEY (business_id, amendment_id, revision_id, booking_id) REFERENCES %booking_amendment_revisions(business_id, amendment_id, id, booking_id)%'
group by e.name
union all
select 'evidence-policy','public.'||e.table_name||'.'||e.policy_name,
       jsonb_build_object('exists',p.oid is not null,'command',p.polcmd,'roles',coalesce(array(select rolname from pg_roles where oid=any(p.polroles)),array[]::name[]),
         'predicate',pg_get_expr(p.polqual,p.polrelid),'matches_approved_predicate',
         regexp_replace(replace(replace(replace(lower(coalesce(pg_get_expr(p.polqual,p.polrelid),'')),'public.',''),'::text[]',''),'::text',''),'[[:space:]()]','','g')=
         regexp_replace(replace(lower(e.predicate),'public.',''),'[[:space:]()]','','g')),
       'Expected authenticated SELECT and tenant staff role predicate'
from expected_policies e left join pg_policy p on p.polname=e.policy_name and p.polrelid=to_regclass('public.'||e.table_name)
union all
select 'evidence-function',e.identity,
       jsonb_build_object('exists',p.oid is not null,'definition_md5',case when p.oid is null then null else md5(pg_get_functiondef(p.oid)) end,
         'definition',case when p.oid is null then null else pg_get_functiondef(p.oid) end,
         'security_definer',p.prosecdef,'owner',r.rolname,'acl',p.proacl,
         'anon_execute',case when p.oid is null then null else has_function_privilege('anon',p.oid,'EXECUTE') end,
         'authenticated_execute',case when p.oid is null then null else has_function_privilege('authenticated',p.oid,'EXECUTE') end,
         'service_role_execute',case when p.oid is null then null else has_function_privilege('service_role',p.oid,'EXECUTE') end),
       'Compare definition_md5 and ACL with exact-bundle rehearsal; sensitive writes must stay service-role only'
from expected_functions e left join pg_proc p on p.oid=to_regprocedure(e.identity) left join pg_roles r on r.oid=p.proowner
union all
select 'evidence-trigger','public.'||e.table_name||'.'||e.trigger_name,
       jsonb_build_object('exists',t.oid is not null,'definition',case when t.oid is null then null else pg_get_triggerdef(t.oid) end,
         'matches_expected_function',t.oid is not null and position(e.trigger_function in pg_get_triggerdef(t.oid))>0),
       'Required trigger definition and handler'
from expected_triggers e left join pg_trigger t on t.tgrelid=to_regclass('public.'||e.table_name) and t.tgname=e.trigger_name and not t.tgisinternal
union all
select 'migration-history','supabase_migrations.schema_migrations',
       jsonb_build_object('present',to_regclass('supabase_migrations.schema_migrations') is not null),
       'Informational only; manual production changes mean history cannot establish installed objects'
order by kind,object_name;
commit;
