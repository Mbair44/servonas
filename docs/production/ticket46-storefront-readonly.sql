select jsonb_build_object(
 'business',(select jsonb_agg(jsonb_build_object('id',id,'name',name,'slug',slug) order by id) from public.businesses where lower(name) like '%copper state bounce%'),
 'packages',(select jsonb_agg(to_jsonb(b) order by b.display_order,b.id) from public.rental_bundles b where b.business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed'),
 'inventory',(select jsonb_agg(jsonb_build_object('id',id,'name',name,'category',category,'active',active,'stock_quantity',stock_quantity,'allow_quantity',allow_quantity,'image_url',image_url) order by name) from public.inventory_items where business_id='cb25acc0-3623-4c06-9041-89a88f4ad6ed' and category='Tables & Chairs')
) as ticket46_storefront_state;
