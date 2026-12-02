BEGIN;
REVOKE EXECUTE ON FUNCTION public.claim_inbound_message_push_outbox(integer,text),
  public.customer_merge_assert_authorized_pair(uuid,uuid),
  public.customer_merge_billing_blockers(uuid,uuid,uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_inbound_message_push_outbox(integer,text) TO service_role;

REVOKE EXECUTE ON FUNCTION public.merge_duplicate_customer_contact(uuid,uuid),
  public.resolve_canonical_customer_id(uuid,uuid),
  public.confirm_customer_merge(uuid,uuid,jsonb,text,uuid),
  public.customer_merge_preview(uuid,uuid,jsonb),
  public.register_mobile_device(uuid,text) FROM PUBLIC, anon;

DO $verify$
DECLARE f regprocedure;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.claim_inbound_message_push_outbox(integer,text)'::regprocedure,
    'public.customer_merge_assert_authorized_pair(uuid,uuid)'::regprocedure,
    'public.customer_merge_billing_blockers(uuid,uuid,uuid)'::regprocedure
  ] LOOP
    IF has_function_privilege('anon', f, 'EXECUTE') OR
       has_function_privilege('authenticated', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'Unexpected client execution grant on %', f;
    END IF;
  END LOOP;
END $verify$;
NOTIFY pgrst,'reload schema';
COMMIT;
