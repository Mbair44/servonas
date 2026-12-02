-- Run before approval and again after the apply sequence. No RPC is invoked.
BEGIN READ ONLY;

WITH signatures(sig) AS (VALUES
  ('public.register_mobile_device(uuid,text)'),
  ('public.register_mobile_device(uuid,text,text)'),
  ('public.claim_inbound_message_push_outbox(integer,text)'),
  ('public.reconcile_recent_inbound_message_push_intents(integer)'),
  ('public.begin_inbound_message_push_submission(uuid,text,uuid)'),
  ('public.complete_inbound_message_push_submission(uuid,text,uuid,text,jsonb)'),
  ('public.quarantine_expired_inbound_message_push_submissions()'),
  ('public.create_assisted_rental_booking(uuid,uuid,jsonb,jsonb)'),
  ('public.create_assisted_rental_booking_v2(uuid,uuid,jsonb,jsonb)'),
  ('public.claim_manual_booking_allowance(uuid,text,uuid)'),
  ('public.finalize_manual_booking_allowance(uuid,uuid,boolean)'),
  ('public.merge_duplicate_customer_contact(uuid,uuid)'),
  ('public.resolve_canonical_customer_id(uuid,uuid)'),
  ('public.confirm_customer_merge(uuid,uuid,jsonb,text,uuid)'),
  ('public.customer_merge_preview(uuid,uuid,jsonb)'),
  ('public.customer_merge_assert_authorized_pair(uuid,uuid)'),
  ('public.customer_merge_billing_blockers(uuid,uuid,uuid)')
)
SELECT sig, p.oid IS NOT NULL AS present, p.pronargdefaults AS defaults,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') AS service_execute,
       pg_get_functiondef(p.oid) AS ddl
FROM signatures LEFT JOIN pg_proc p ON p.oid=to_regprocedure(sig)
ORDER BY sig;

SELECT tablename,indexname,indexdef
FROM pg_indexes
WHERE schemaname='public' AND tablename IN ('mobile_device_registrations','inbound_message_push_outbox')
ORDER BY tablename,indexname;

SELECT conname,convalidated,pg_get_constraintdef(oid,true) AS definition
FROM pg_constraint
WHERE conrelid=to_regclass('public.inbound_message_push_outbox')
ORDER BY conname;

SELECT table_name,column_name,data_type
FROM information_schema.columns
WHERE table_schema='public'
  AND (table_name,column_name) IN (
    ('mobile_device_registrations','installation_id'),
    ('inbound_message_push_outbox','submission_started_at'),
    ('inbound_message_push_outbox','submission_token')
  )
ORDER BY table_name,column_name;

ROLLBACK;
