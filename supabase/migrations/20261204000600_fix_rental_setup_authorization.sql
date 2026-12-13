create or replace function public.save_rental_setup_service_settings(
  p_business_id uuid, p_enabled boolean, p_service_name text, p_service_description text,
  p_minimum_charge_cents bigint, p_prices_by_category jsonb,
  p_submitted_product_ids uuid[], p_submitted_product_overrides jsonb
) returns public.rental_setup_service_settings
language plpgsql security invoker set search_path = public
as $$
declare current_row public.rental_setup_service_settings; merged_overrides jsonb; product_id uuid;
begin
  if not public.has_business_role(p_business_id,array['owner','admin'])
     and not public.is_servonas_platform_admin() then
    raise exception 'permission denied' using errcode='42501';
  end if;
  if p_minimum_charge_cents<0 or jsonb_typeof(p_prices_by_category)<>'object'
     or jsonb_typeof(p_submitted_product_overrides)<>'object' then
    raise exception 'invalid setup pricing' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('rental_setup_service_settings:'||p_business_id::text,0));
  select * into current_row from public.rental_setup_service_settings where business_id=p_business_id for update;
  merged_overrides:=coalesce(current_row.product_overrides,'{}'::jsonb);
  foreach product_id in array coalesce(p_submitted_product_ids,'{}'::uuid[]) loop
    if p_submitted_product_overrides ? product_id::text then
      merged_overrides:=jsonb_set(merged_overrides,array[product_id::text],p_submitted_product_overrides->product_id::text,true);
    else merged_overrides:=merged_overrides-product_id::text;
    end if;
  end loop;
  insert into public.rental_setup_service_settings(business_id,enabled,service_name,service_description,minimum_charge_cents,prices_by_category,product_overrides,updated_at)
  values(p_business_id,p_enabled,coalesce(nullif(trim(p_service_name),''),'Setup and teardown'),p_service_description,p_minimum_charge_cents,p_prices_by_category,merged_overrides,now())
  on conflict(business_id) do update set enabled=excluded.enabled,service_name=excluded.service_name,service_description=excluded.service_description,minimum_charge_cents=excluded.minimum_charge_cents,prices_by_category=excluded.prices_by_category,product_overrides=excluded.product_overrides,updated_at=excluded.updated_at;
  select * into current_row from public.rental_setup_service_settings where business_id=p_business_id;
  return current_row;
end; $$;
revoke all on function public.save_rental_setup_service_settings(uuid,boolean,text,text,bigint,jsonb,uuid[],jsonb) from public;
grant execute on function public.save_rental_setup_service_settings(uuid,boolean,text,text,bigint,jsonb,uuid[],jsonb) to authenticated;

drop policy if exists "members view setup settings" on public.rental_setup_service_settings;
create policy "members view setup settings" on public.rental_setup_service_settings for select to authenticated
using (public.is_business_member(business_id) or public.is_servonas_platform_admin());
drop policy if exists "owners manage setup settings" on public.rental_setup_service_settings;
create policy "owners manage setup settings" on public.rental_setup_service_settings for all to authenticated
using (public.has_business_role(business_id,array['owner','admin']) or public.is_servonas_platform_admin())
with check (public.has_business_role(business_id,array['owner','admin']) or public.is_servonas_platform_admin());
