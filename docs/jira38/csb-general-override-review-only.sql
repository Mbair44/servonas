-- REVIEW ONLY. Do not execute without separate Matthew authorization.
-- The final ROLLBACK is intentional. Any future commit requires explicit approval.
-- Deploy and verify the mileage resolver before considering this correction.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '10s';
DO $review$
DECLARE
  tenant constant uuid := 'cb25acc0-3623-4c06-9041-89a88f4ad6ed';
  rule_id constant uuid := '27559910-5244-4c19-ba17-43e1ffb800a9';
  changed integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.booking_settings
    WHERE business_id=tenant AND public_slug='copper-state-bounce'
  ) THEN RAISE EXCEPTION 'Tenant identity changed'; END IF;
  IF (SELECT count(*) FROM public.rental_delivery_rules WHERE business_id=tenant AND active)<>1
    THEN RAISE EXCEPTION 'Active rule count changed'; END IF;
  UPDATE public.rental_delivery_rules
  SET delivery_fee_override_cents=NULL,updated_at=now()
  WHERE id=rule_id AND business_id=tenant AND active
    AND minimum_rental_subtotal_cents=4000 AND delivery_fee_override_cents=0
    AND categories=ARRAY['Tables & Chairs']::text[]
    AND zone_overrides='{"20":2500,"30":5000,"40":10000,"50":15000,"75":20000}'::jsonb;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed<>1 THEN RAISE EXCEPTION 'Rule values changed; review again'; END IF;
END;
$review$;
SELECT id,active,minimum_rental_subtotal_cents,delivery_fee_override_cents,zone_overrides
FROM public.rental_delivery_rules
WHERE business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'::uuid
 AND id='27559910-5244-4c19-ba17-43e1ffb800a9'::uuid;
ROLLBACK;
