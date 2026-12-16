alter table public.rental_setup_service_settings
  add column if not exists taxable boolean,
  add column if not exists tax_code text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='rental_setup_service_tax_code_format' and conrelid='public.rental_setup_service_settings'::regclass) then
    alter table public.rental_setup_service_settings add constraint rental_setup_service_tax_code_format
      check (tax_code is null or tax_code = '' or tax_code ~ '^txcd_[A-Za-z0-9_]+$');
  end if;
end $$;

create or replace function public.save_rental_setup_service_settings(
  p_business_id uuid, p_enabled boolean, p_service_name text, p_service_description text,
  p_minimum_charge_cents bigint, p_prices_by_category jsonb,
  p_submitted_product_ids uuid[], p_submitted_product_overrides jsonb,
  p_taxable boolean, p_tax_code text
) returns public.rental_setup_service_settings
language plpgsql security definer set search_path = public, pg_catalog
as $$
declare
  current_row public.rental_setup_service_settings;
  merged_overrides jsonb;
  product_id uuid;
begin
  if auth.uid() is null
     or (not public.has_business_role(p_business_id, array['owner','admin'])
         and not public.is_servonas_platform_admin()) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if p_minimum_charge_cents < 0
     or jsonb_typeof(p_prices_by_category) <> 'object'
     or jsonb_typeof(p_submitted_product_overrides) <> 'object'
     or (p_tax_code is not null and p_tax_code <> '' and p_tax_code !~ '^txcd_[A-Za-z0-9_]+$') then
    raise exception 'invalid setup pricing or tax classification' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('rental_setup_service_settings:' || p_business_id::text, 0));
  select * into current_row from public.rental_setup_service_settings where business_id = p_business_id for update;
  merged_overrides := coalesce(current_row.product_overrides, '{}'::jsonb);
  foreach product_id in array coalesce(p_submitted_product_ids, '{}'::uuid[]) loop
    if p_submitted_product_overrides ? product_id::text then
      merged_overrides := jsonb_set(merged_overrides, array[product_id::text], p_submitted_product_overrides -> product_id::text, true);
    else
      merged_overrides := merged_overrides - product_id::text;
    end if;
  end loop;
  insert into public.rental_setup_service_settings(
    business_id, enabled, service_name, service_description, minimum_charge_cents,
    prices_by_category, product_overrides, taxable, tax_code, updated_at
  ) values (
    p_business_id, p_enabled, coalesce(nullif(trim(p_service_name), ''), 'Setup and teardown'),
    p_service_description, p_minimum_charge_cents, p_prices_by_category, merged_overrides,
    p_taxable, nullif(trim(p_tax_code), ''), now()
  ) on conflict (business_id) do update set
    enabled = excluded.enabled, service_name = excluded.service_name,
    service_description = excluded.service_description, minimum_charge_cents = excluded.minimum_charge_cents,
    prices_by_category = excluded.prices_by_category, product_overrides = excluded.product_overrides,
    taxable = excluded.taxable, tax_code = excluded.tax_code, updated_at = now();
  select * into current_row from public.rental_setup_service_settings where business_id = p_business_id;
  return current_row;
end;
$$;
revoke all on function public.save_rental_setup_service_settings(uuid,boolean,text,text,bigint,jsonb,uuid[],jsonb,boolean,text) from public;
grant execute on function public.save_rental_setup_service_settings(uuid,boolean,text,text,bigint,jsonb,uuid[],jsonb,boolean,text) to authenticated;

-- Keep defaults scoped by line type. Rental equipment, accessories, and
-- setup/teardown services can have different Stripe Tax classifications.
alter table public.business_billing_settings
  add column if not exists default_addon_stripe_tax_code text,
  add column if not exists default_service_stripe_tax_code text,
  add column if not exists default_delivery_stripe_tax_code text;

alter table public.job_addon_catalog add column if not exists tax_code text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname='business_billing_addon_tax_code_format' and conrelid='public.business_billing_settings'::regclass) then
    alter table public.business_billing_settings add constraint business_billing_addon_tax_code_format
      check (default_addon_stripe_tax_code is null or default_addon_stripe_tax_code = '' or default_addon_stripe_tax_code ~ '^txcd_[A-Za-z0-9_]+$');
  end if;
  if not exists (select 1 from pg_constraint where conname='business_billing_service_tax_code_format' and conrelid='public.business_billing_settings'::regclass) then
    alter table public.business_billing_settings add constraint business_billing_service_tax_code_format
      check (default_service_stripe_tax_code is null or default_service_stripe_tax_code = '' or default_service_stripe_tax_code ~ '^txcd_[A-Za-z0-9_]+$');
  end if;
  if not exists (select 1 from pg_constraint where conname='business_billing_delivery_tax_code_format' and conrelid='public.business_billing_settings'::regclass) then
    alter table public.business_billing_settings add constraint business_billing_delivery_tax_code_format
      check (default_delivery_stripe_tax_code is null or default_delivery_stripe_tax_code = '' or default_delivery_stripe_tax_code ~ '^txcd_[A-Za-z0-9_]+$');
  end if;
  if not exists (select 1 from pg_constraint where conname='job_addon_catalog_tax_code_format' and conrelid='public.job_addon_catalog'::regclass) then
    alter table public.job_addon_catalog add constraint job_addon_catalog_tax_code_format
      check (tax_code is null or tax_code = '' or tax_code ~ '^txcd_[A-Za-z0-9_]+$');
  end if;
end $$;

comment on column public.business_billing_settings.default_addon_stripe_tax_code is
  'Tenant default Stripe Tax classification for taxable catalog add-ons. An add-on tax_code overrides this; is_taxable=false always remains non-taxable.';
comment on column public.business_billing_settings.default_service_stripe_tax_code is
  'Tenant default Stripe Tax classification for taxable setup and teardown services. Service-specific tax_code overrides this.';
comment on column public.business_billing_settings.default_delivery_stripe_tax_code is
  'Tenant default Stripe Tax classification for taxable delivery charges. Delivery does not inherit the rental equipment classification.';
comment on column public.job_addon_catalog.tax_code is
  'Optional add-on-specific Stripe Tax classification override. Null inherits the tenant add-on default for new quotes.';
