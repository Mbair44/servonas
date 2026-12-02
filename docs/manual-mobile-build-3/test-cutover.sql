-- Disposable database only. Invoke with psql -v ON_ERROR_STOP=1 -f this file.
DO $$ BEGIN
  IF current_database() <> 'servonas_cutover_fixture' OR inet_server_addr() IS NOT NULL THEN
    RAISE EXCEPTION 'Use the disposable socket-only test database';
  END IF;
END $$;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS
  $$ SELECT '00000000-0000-0000-0000-000000000001'::uuid $$;
CREATE FUNCTION public.is_business_member(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;

CREATE TABLE public.mobile_device_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid, user_id uuid,
  expo_push_token text, is_active boolean DEFAULT true, updated_at timestamptz,
  deactivated_at timestamptz, UNIQUE(business_id,user_id,expo_push_token)
);
CREATE TABLE public.inbound_message_push_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text DEFAULT 'pending',
  updated_at timestamptz, created_at timestamptz DEFAULT now(), lease_owner text,
  lease_expires_at timestamptz, next_attempt_at timestamptz DEFAULT now(),
  delivered_at timestamptz, retry_count integer DEFAULT 0, provider_outcome jsonb
);
CREATE FUNCTION public.register_mobile_device(uuid,text) RETURNS uuid
LANGUAGE sql AS $$ SELECT '00000000-0000-0000-0000-000000000002'::uuid $$;
CREATE FUNCTION public.claim_inbound_message_push_outbox(integer,text)
RETURNS SETOF public.inbound_message_push_outbox LANGUAGE sql SECURITY DEFINER AS
  $$ SELECT * FROM public.inbound_message_push_outbox WHERE false $$;
CREATE FUNCTION public.customer_merge_assert_authorized_pair(uuid,uuid) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
CREATE FUNCTION public.customer_merge_billing_blockers(uuid,uuid,uuid) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
CREATE FUNCTION public.merge_duplicate_customer_contact(uuid,uuid) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
CREATE FUNCTION public.resolve_canonical_customer_id(uuid,uuid) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
CREATE FUNCTION public.confirm_customer_merge(uuid,uuid,jsonb,text,uuid) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
CREATE FUNCTION public.customer_merge_preview(uuid,uuid,jsonb) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, anon, service_role;
ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO authenticated, anon, service_role;

\ir 01-rpc-grants.sql
\ir 02-push-cutover.sql

DO $test$
DECLARE f regprocedure;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.claim_inbound_message_push_outbox(integer,text)'::regprocedure,
    'public.begin_inbound_message_push_submission(uuid,text,uuid)'::regprocedure,
    'public.complete_inbound_message_push_submission(uuid,text,uuid,text,jsonb)'::regprocedure,
    'public.quarantine_expired_inbound_message_push_submissions()'::regprocedure
  ] LOOP
    IF has_function_privilege('anon',f,'EXECUTE')
       OR has_function_privilege('authenticated',f,'EXECUTE')
       OR NOT has_function_privilege('service_role',f,'EXECUTE') THEN
      RAISE EXCEPTION 'Unexpected worker grant: %', f;
    END IF;
  END LOOP;
  IF has_function_privilege('anon','public.register_mobile_device(uuid,text,text)','EXECUTE')
     OR has_function_privilege('anon','public.register_mobile_device(uuid,text)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.register_mobile_device(uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Unexpected registration grant';
  END IF;
END $test$;

SET ROLE authenticated;
DO $test$
DECLARE b uuid := '00000000-0000-0000-0000-000000000003';
BEGIN
  IF public.register_mobile_device(b,'legacy') IS DISTINCT FROM
     '00000000-0000-0000-0000-000000000002'::uuid THEN
    RAISE EXCEPTION 'Legacy signature did not resolve';
  END IF;
  IF public.register_mobile_device(b,'replacement','installation') IS NULL THEN
    RAISE EXCEPTION 'New signature did not register';
  END IF;
END $test$;
RESET ROLE;

INSERT INTO public.inbound_message_push_outbox DEFAULT VALUES;
SET ROLE service_role;
DO $test$
DECLARE
  task uuid;
  token uuid := gen_random_uuid();
BEGIN
  SELECT id INTO task FROM public.claim_inbound_message_push_outbox(1,'test-worker');
  IF task IS NULL OR NOT public.begin_inbound_message_push_submission(task,'test-worker',token)
     OR NOT public.complete_inbound_message_push_submission(task,'test-worker',token,'delivered') THEN
    RAISE EXCEPTION 'Worker claim, begin or completion failed';
  END IF;
END $test$;
RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.inbound_message_push_outbox WHERE status='delivered') THEN
    RAISE EXCEPTION 'Delivery did not persist';
  END IF;
END $$;
