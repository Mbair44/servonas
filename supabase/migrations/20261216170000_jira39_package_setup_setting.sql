-- Existing tenants retain package eligibility. Copper State Bounce retains its
-- existing package restriction until its owner enables the setting explicitly.
alter table public.rental_setup_service_settings
  add column if not exists allow_package_setup boolean not null default true;

insert into public.rental_setup_service_settings (business_id, allow_package_setup)
select id, false from public.businesses
where id = 'cb25acc0-3623-4c06-9041-89a88f4ad6ed'::uuid
on conflict (business_id) do update set allow_package_setup = false;

-- Keep the previous signature callable during rollout. The new signature saves
-- package eligibility in the same transaction as the existing authorized save.
create or replace function public.save_rental_setup_service_settings(
  p_business_id uuid, p_enabled boolean, p_service_name text, p_service_description text,
  p_minimum_charge_cents bigint, p_prices_by_category jsonb,
  p_submitted_product_ids uuid[], p_submitted_product_overrides jsonb,
  p_taxable boolean, p_tax_code text, p_allow_package_setup boolean
) returns public.rental_setup_service_settings
language plpgsql security definer set search_path = public, pg_catalog
as $$
declare saved public.rental_setup_service_settings;
begin
  if p_allow_package_setup is null then
    raise exception 'invalid package setup eligibility' using errcode = '22023';
  end if;
  -- The existing save enforces owner/admin authorization, tenant scope, input
  -- validation and a row lock. Any subsequent failure rolls back both writes.
  saved := public.save_rental_setup_service_settings(
    p_business_id, p_enabled, p_service_name, p_service_description,
    p_minimum_charge_cents, p_prices_by_category, p_submitted_product_ids,
    p_submitted_product_overrides, p_taxable, p_tax_code
  );
  update public.rental_setup_service_settings
     set allow_package_setup = p_allow_package_setup, updated_at = now()
   where business_id = p_business_id
   returning * into saved;
  return saved;
end;
$$;
revoke all on function public.save_rental_setup_service_settings(uuid,boolean,text,text,bigint,jsonb,uuid[],jsonb,boolean,text,boolean) from public;
grant execute on function public.save_rental_setup_service_settings(uuid,boolean,text,text,bigint,jsonb,uuid[],jsonb,boolean,text,boolean) to authenticated;
