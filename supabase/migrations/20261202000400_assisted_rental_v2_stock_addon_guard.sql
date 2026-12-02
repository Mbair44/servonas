begin;

-- Match the public catalog path's eligibility rule until stock-backed add-ons
-- can participate in the canonical rental resource lock and reservation.
do $migration$
declare
  definition text := pg_get_functiondef('public.create_assisted_rental_booking_v2(uuid,uuid,jsonb,jsonb)'::regprocedure);
  eligibility text := 'where c.is_active and c.customer_visible and c.visibility=''public_future''';
begin
  if strpos(definition, eligibility)=0 then
    raise exception 'Unexpected V2 add-on eligibility definition.';
  end if;
  execute replace(definition, eligibility, eligibility || ' and c.inventory_item_id is null');
end $migration$;

notify pgrst,'reload schema';
commit;
