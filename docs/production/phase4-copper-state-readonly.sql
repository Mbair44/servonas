-- Aggregate Copper State configuration inspection. Read-only only.
select jsonb_build_object(
 'businesses',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name),'[]'::jsonb)
   from public.businesses where lower(name) like '%copper state bounce%'),
 'business_count',(select count(*) from public.businesses where lower(name) like '%copper state bounce%')
) as copper_state_identity;

select jsonb_build_object(
 'furniture_inventory',(select jsonb_build_object('total',count(*),'active',count(*) filter(where active),'quantity_enabled',count(*) filter(where allow_quantity),'stock_units',coalesce(sum(stock_quantity),0)) from public.inventory_items where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed' and lower(coalesce(category,'')) in ('furniture','tables','chairs','seating')),
 'packages',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'status',status,'customer_visible',customer_visible,'weekday_price_cents',weekday_price_cents,'weekend_price_cents',weekend_price_cents,'display_order',display_order) order by display_order,name),'[]'::jsonb) from public.rental_bundles where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'),
 'delivery_rules',(select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) from public.rental_delivery_rules r where r.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'),
 'setup',(select coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb) from public.rental_setup_service_settings s where s.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'),
 'billing',(select coalesce(jsonb_agg(jsonb_build_object('tax_enabled',tax_enabled,'tax_calculation_method',tax_calculation_method,'tax_display_mode',tax_display_mode,'default_tax_rate_basis_points',default_tax_rate_basis_points)),'[]'::jsonb) from public.business_billing_settings where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed')
) as copper_state_configuration;
