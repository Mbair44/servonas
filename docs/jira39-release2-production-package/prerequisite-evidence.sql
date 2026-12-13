-- READ ONLY. Targeted evidence for colliding Release 2 prerequisite bodies.
-- Returns one JSON result and never directly selects from an absent relation.
with checks(category,object_name,status,detail) as (
 select '00600-table',x.name,case when to_regclass('public.'||x.name) is null then 'MISSING' else 'PASS' end,'Ticket39 00600 object evidence'
 from (values ('booking_amendment_financial_snapshots'),('booking_amendment_refund_intents'),('booking_amendment_fulfillment_revisions')) x(name)
 union all
 select '00700-function',x.signature,case when to_regprocedure(x.signature) is null then 'MISSING' else 'PASS' end,'Ticket39 00700 exact function identity'
 from (values
  ('public.persist_booking_amendment_financial_snapshot(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text)'),
  ('public.create_booking_amendment_refund_intent(uuid,uuid,uuid,uuid,uuid,bigint,text,text)'),
  ('public.persist_booking_amendment_fulfillment_revision(uuid,uuid,uuid,uuid,jsonb)')
 ) x(signature)
 union all
 select '00600-column',x.table_name||'.'||x.column_name,case when c.column_name is null then 'MISSING' else 'PASS' end,coalesce(c.data_type,'Column absent')
 from (values
  ('booking_amendment_financial_snapshots','business_id'),('booking_amendment_financial_snapshots','amendment_id'),('booking_amendment_financial_snapshots','revision_id'),('booking_amendment_financial_snapshots','booking_id'),('booking_amendment_financial_snapshots','financial_fingerprint'),
  ('booking_amendment_refund_intents','business_id'),('booking_amendment_refund_intents','amendment_id'),('booking_amendment_refund_intents','revision_id'),('booking_amendment_refund_intents','booking_id'),('booking_amendment_refund_intents','payment_id'),('booking_amendment_refund_intents','allocation_cents'),('booking_amendment_refund_intents','provider'),('booking_amendment_refund_intents','provider_idempotency_key'),('booking_amendment_refund_intents','status'),
  ('booking_amendment_fulfillment_revisions','business_id'),('booking_amendment_fulfillment_revisions','amendment_id'),('booking_amendment_fulfillment_revisions','revision_id'),('booking_amendment_fulfillment_revisions','booking_id'),('booking_amendment_fulfillment_revisions','fulfillment_snapshot'),('booking_amendment_fulfillment_revisions','status')
 ) x(table_name,column_name) left join information_schema.columns c on c.table_schema='public' and c.table_name=x.table_name and c.column_name=x.column_name
 union all
 select '00700-permission',x.signature,case when p.oid is null then 'MISSING' when has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE') or not has_function_privilege('service_role',p.oid,'EXECUTE') then 'MISMATCH' else 'PASS' end,'Expected service_role-only write path'
 from (values
  ('public.persist_booking_amendment_financial_snapshot(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text)'),
  ('public.create_booking_amendment_refund_intent(uuid,uuid,uuid,uuid,uuid,bigint,text,text)'),
  ('public.persist_booking_amendment_fulfillment_revision(uuid,uuid,uuid,uuid,jsonb)')
 ) x(signature) left join lateral (select to_regprocedure(x.signature) oid) q on true left join pg_proc p on p.oid=q.oid
 union all
 select 'provenance','20261210000600 / 20261210000700','UNRESOLVED','These timestamps collide with Jira126 files; object evidence identifies bodies but cannot prove historical filename execution'
), summary as (select count(*) filter(where status='PASS') pass_count,count(*) filter(where status='MISSING') missing_count,count(*) filter(where status='MISMATCH') mismatch_count,count(*) filter(where status='UNRESOLVED') unresolved_count,jsonb_agg(jsonb_build_object('category',category,'object',object_name,'status',status,'detail',detail) order by category,object_name) checks from checks)
select jsonb_build_object('read_only',true,'summary',jsonb_build_object('pass_count',pass_count,'missing_count',missing_count,'mismatch_count',mismatch_count,'unresolved_count',unresolved_count),'checks',checks) as ticket39_prerequisite_evidence from summary;
