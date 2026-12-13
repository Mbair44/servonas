-- Guarded correction for review only. Do not execute until the retained rule ID
-- is confirmed from ticket38-copper-state-rules-readonly.sql.
-- This transaction is intentionally rolled back; remove the final ROLLBACK only
-- after explicit approval and replacing :authoritative_rule_id/:duplicate_rule_ids.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '10s';

do $$
declare
  tenant uuid := 'cb25acc0-3623-4c06-9041-89a88f4ad6ed';
  authoritative uuid := null; -- replace after read-only review
begin
  if authoritative is null then raise exception 'Review gate: set authoritative rule ID before execution'; end if;
  if not exists (select 1 from public.rental_delivery_rules where id=authoritative and business_id=tenant) then raise exception 'Rule is not owned by Copper State Bounce'; end if;
  update public.rental_delivery_rules
  set active = (id=authoritative),
      minimum_rental_subtotal_cents = 7500,
      delivery_fee_override_cents = null,
      zone_overrides = '{}'::jsonb,
      updated_at = now()
  where business_id=tenant and (id=authoritative or active=true);
end $$;

select id, active, minimum_rental_subtotal_cents, delivery_fee_override_cents, zone_overrides
from public.rental_delivery_rules
where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'::uuid;
rollback;
