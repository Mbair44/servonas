select jsonb_agg(to_jsonb(r) order by r.updated_at desc) as copper_state_delivery_rules
from public.rental_delivery_rules r
where r.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed';
