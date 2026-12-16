-- Read-only audit of currently configured CSB rental products, setup service,
-- banners, generators, and other catalog add-ons. Safe to run in Supabase SQL Editor.
-- Historical bookings and payments are intentionally not inspected or changed.
with target_business as (
  select id, name, slug
  from public.businesses
  where lower(name) like '%copper state bounce%'
), billing as (
  select coalesce(s.business_id,b.id) as business_id,
    coalesce((to_jsonb(s)->>'tax_enabled')::boolean,false) as tax_enabled,
    coalesce(to_jsonb(s)->>'tax_calculation_method','manual') as tax_calculation_method,
    coalesce((to_jsonb(s)->>'default_invoice_item_taxable')::boolean,true) as default_invoice_item_taxable,
    nullif(to_jsonb(s)->>'default_stripe_tax_code','') as rental_default_code,
    nullif(to_jsonb(s)->>'default_addon_stripe_tax_code','') as addon_default_code,
    nullif(to_jsonb(s)->>'default_service_stripe_tax_code','') as service_default_code,
    nullif(to_jsonb(s)->>'default_delivery_stripe_tax_code','') as delivery_default_code
  from target_business b
  left join public.business_billing_settings s on b.id=s.business_id
), classifications as (
  select b.name as business_name,b.slug,'rental_product'::text as component_type,
    i.id as component_id,i.name as component_name,i.active as published,
    coalesce(i.is_taxable,bl.default_invoice_item_taxable) as taxable,
    coalesce(nullif(i.tax_code,''),nullif(to_jsonb(c)->>'tax_code',''),bl.rental_default_code) as effective_tax_code,
    case when nullif(i.tax_code,'') is not null then 'product override'
         when nullif(to_jsonb(c)->>'tax_code','') is not null then 'category default'
         when bl.rental_default_code is not null then 'tenant rental default' end as code_source,
    bl.tax_enabled,bl.tax_calculation_method
  from target_business b
  join billing bl on bl.business_id=b.id
  join public.inventory_items i on i.business_id=b.id
  left join public.rental_inventory_categories c on c.business_id=i.business_id and c.id=i.category_id

  union all

  select b.name,b.slug,'setup_service',s.business_id,s.service_name,
    coalesce(s.enabled,false),coalesce((to_jsonb(s)->>'taxable')::boolean,bl.default_invoice_item_taxable),
    coalesce(nullif(to_jsonb(s)->>'tax_code',''),bl.service_default_code),
    case when nullif(to_jsonb(s)->>'tax_code','') is not null then 'service override'
         when bl.service_default_code is not null then 'tenant service default' end,
    bl.tax_enabled,bl.tax_calculation_method
  from target_business b
  join billing bl on bl.business_id=b.id
  join public.rental_setup_service_settings s on s.business_id=b.id

  union all

  select b.name,b.slug,'delivery',d.business_id,'Delivery',coalesce(d.enabled,false),coalesce(d.delivery_taxable,false),
    bl.delivery_default_code,
    case when bl.delivery_default_code is not null then 'tenant delivery default' end,
    bl.tax_enabled,bl.tax_calculation_method
  from target_business b
  join billing bl on bl.business_id=b.id
  join public.delivery_fee_settings d on d.business_id=b.id

  union all

  select b.name,b.slug,
    case when coalesce((to_jsonb(a)->>'is_power_generator')::boolean,false) then 'generator_addon'
         when exists(select 1 from public.rental_themed_banners tb where tb.catalog_id=a.id and tb.business_id=a.business_id) then 'banner_addon'
         else 'catalog_addon' end,
    a.id,a.name,coalesce(a.is_active,false) and coalesce(a.customer_visible,false),
    coalesce(a.is_taxable,false),
    coalesce(nullif(to_jsonb(a)->>'tax_code',''),bl.addon_default_code),
    case when nullif(to_jsonb(a)->>'tax_code','') is not null then 'add-on override'
         when bl.addon_default_code is not null then 'tenant add-on default' end,
    bl.tax_enabled,bl.tax_calculation_method
  from target_business b
  join billing bl on bl.business_id=b.id
  join public.job_addon_catalog a on a.business_id=b.id
)
select business_name,slug,component_type,component_id,component_name,published,taxable,
  effective_tax_code,code_source,tax_enabled,tax_calculation_method,
  case when not taxable then 'EXPLICITLY_NON_TAXABLE'
       when effective_tax_code is not null and effective_tax_code !~ '^txcd_[A-Za-z0-9_]+$' then 'INVALID_CLASSIFICATION'
       when effective_tax_code is null and tax_enabled and tax_calculation_method='automatic' then 'BLOCKS_AUTOMATIC_TAX'
       when effective_tax_code is null then 'CLASSIFICATION_MISSING_BEFORE_AUTOMATIC_MODE'
       else 'CLASSIFIED' end as readiness
from classifications
order by component_type,component_name,component_id;
