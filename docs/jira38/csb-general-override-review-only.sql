-- REVIEW ONLY. No production execution is authorized.
-- ROLLBACK is intentional. See configuration-release-and-rollback.md.
-- Review trigger definitions and external side effects before any authorized use.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '10s';

-- Read-only trigger inventory, including enabled state and function identity.
SELECT t.tgname, t.tgenabled, pg_get_triggerdef(t.oid) AS definition,
       t.tgfoid::regprocedure AS trigger_function
FROM pg_trigger t
WHERE t.tgrelid='public.rental_delivery_rules'::regclass AND NOT t.tgisinternal
ORDER BY t.tgname;

-- Explicit pre-change evidence. Retain in the approved change record.
SELECT id,business_id,active,minimum_rental_subtotal_cents,categories,
       delivery_fee_override_cents,zone_overrides,updated_at
FROM public.rental_delivery_rules
WHERE business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'::uuid
  AND id='27559910-5244-4c19-ba17-43e1ffb800a9'::uuid;

DO $review$
DECLARE
  tenant constant uuid := 'cb25acc0-3623-4c06-9041-89a88f4ad6ed';
  rule_id constant uuid := '27559910-5244-4c19-ba17-43e1ffb800a9';
  before_row public.rental_delivery_rules%ROWTYPE;
  after_row public.rental_delivery_rules%ROWTYPE;
  changed integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.booking_settings
    WHERE business_id=tenant AND public_slug='copper-state-bounce')
    THEN RAISE EXCEPTION 'Tenant identity changed'; END IF;
  IF (SELECT count(*) FROM public.rental_delivery_rules WHERE business_id=tenant AND active)<>1
    THEN RAISE EXCEPTION 'Active rule count changed'; END IF;
  SELECT * INTO STRICT before_row FROM public.rental_delivery_rules
    WHERE id=rule_id AND business_id=tenant FOR UPDATE;
  IF before_row.active IS DISTINCT FROM true
    OR before_row.minimum_rental_subtotal_cents IS DISTINCT FROM 4000
    OR before_row.delivery_fee_override_cents IS DISTINCT FROM 0
    OR before_row.categories IS DISTINCT FROM ARRAY['Tables & Chairs']::text[]
    OR before_row.zone_overrides IS DISTINCT FROM '{"20":2500,"30":5000,"40":10000,"50":15000,"75":20000}'::jsonb
    THEN RAISE EXCEPTION 'Rule values changed; review again'; END IF;
  UPDATE public.rental_delivery_rules SET delivery_fee_override_cents=NULL,updated_at=now()
    WHERE id=rule_id AND business_id=tenant AND active AND delivery_fee_override_cents=0;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed<>1 THEN RAISE EXCEPTION 'Unexpected update count'; END IF;
  SELECT * INTO STRICT after_row FROM public.rental_delivery_rules
    WHERE id=rule_id AND business_id=tenant;
  IF after_row.delivery_fee_override_cents IS NOT NULL
    OR after_row.minimum_rental_subtotal_cents IS DISTINCT FROM before_row.minimum_rental_subtotal_cents
    OR after_row.categories IS DISTINCT FROM before_row.categories
    OR after_row.active IS DISTINCT FROM before_row.active
    OR after_row.zone_overrides IS DISTINCT FROM before_row.zone_overrides
    OR (to_jsonb(after_row)-'delivery_fee_override_cents'-'updated_at')
       IS DISTINCT FROM (to_jsonb(before_row)-'delivery_fee_override_cents'-'updated_at')
    THEN RAISE EXCEPTION 'Post-update rule differs from approved change'; END IF;
END;
$review$;

SELECT id,business_id,active,minimum_rental_subtotal_cents,categories,
       delivery_fee_override_cents,zone_overrides,updated_at
FROM public.rental_delivery_rules
WHERE business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'::uuid
  AND id='27559910-5244-4c19-ba17-43e1ffb800a9'::uuid;
ROLLBACK;
