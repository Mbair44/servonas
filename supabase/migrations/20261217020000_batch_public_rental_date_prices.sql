-- Batch transport for the canonical price function. Keep its rule ordering and
-- tenant authorization in one place. Public callers use the server route.
create function public.resolve_rental_date_prices(
 p_business_id uuid, p_rental_item_ids uuid[], p_rental_date date
) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare result jsonb;
begin
 if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Not authorized'; end if;
 if p_rental_item_ids is null or cardinality(p_rental_item_ids) not between 1 and 50
    or cardinality(p_rental_item_ids) <> (select count(distinct id) from unnest(p_rental_item_ids) id)
    or p_rental_date is null or not isfinite(p_rental_date) then
  raise exception 'Invalid rental price request.';
 end if;
 if (select count(*) from public.inventory_items
     where business_id=p_business_id and active and id=any(p_rental_item_ids)) <> cardinality(p_rental_item_ids) then
  raise exception 'Rental item not found in this business.';
 end if;
 select jsonb_agg(jsonb_build_object('rentalItemId',id,'price',
   public.resolve_rental_date_price(p_business_id,id,p_rental_date)) order by ordinal)
 into result from unnest(p_rental_item_ids) with ordinality as requested(id,ordinal);
 return result;
end;
$$;
revoke all on function public.resolve_rental_date_prices(uuid,uuid[],date) from public,anon,authenticated;
grant execute on function public.resolve_rental_date_prices(uuid,uuid[],date) to service_role;
