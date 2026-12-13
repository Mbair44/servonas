-- Atomically replaces settings and every Smart Upsell target list for one tenant.
create or replace function public.replace_smart_upsell_settings_atomic(
 p_business_id uuid,p_enabled boolean,p_send_before_event_hours integer,p_discount_basis_points integer,p_deposit_basis_points integer,p_offer_expiration_hours integer,p_max_offers_per_booking integer,p_minimum_discounted_price_cents integer,p_sms_send_window_start_hour integer,p_sms_send_window_end_hour integer,p_eligible_inventory_item_ids uuid[] default '{}'::uuid[],p_excluded_inventory_item_ids uuid[] default '{}'::uuid[],p_eligible_package_ids uuid[] default '{}'::uuid[],p_trigger_categories text[] default '{}'::text[]
) returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.role()<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
 if exists(select 1 from unnest(coalesce(p_eligible_package_ids,'{}'::uuid[])) as selected(id) left join rental_bundles b on b.id=selected.id and b.business_id=p_business_id and b.status='published' and b.customer_visible is not false and b.checkout_upsell_eligible where b.id is null) then raise exception 'Only published, customer-visible, checkout-eligible packages can be recommended.' using errcode='22023'; end if;
 if exists(select 1 from unnest(coalesce(p_trigger_categories,'{}'::text[])) as selected(category) left join rental_inventory_categories r on r.name=selected.category and r.business_id=p_business_id where r.id is null) then raise exception 'A selected trigger category is unavailable in this workspace.' using errcode='22023'; end if;
 perform public.replace_smart_upsell_settings(p_business_id,p_enabled,p_send_before_event_hours,p_discount_basis_points,p_deposit_basis_points,p_offer_expiration_hours,p_max_offers_per_booking,p_minimum_discounted_price_cents,p_sms_send_window_start_hour,p_sms_send_window_end_hour,p_eligible_inventory_item_ids,p_excluded_inventory_item_ids);
 delete from smart_upsell_eligible_packages where business_id=p_business_id;
 insert into smart_upsell_eligible_packages(business_id,rental_bundle_id,display_order,active) select p_business_id,id,ord-1,true from unnest(coalesce(p_eligible_package_ids,'{}'::uuid[])) with ordinality as target(id,ord);
 delete from smart_upsell_trigger_categories where business_id=p_business_id;
 insert into smart_upsell_trigger_categories(business_id,category,active) select p_business_id,c,true from unnest(coalesce(p_trigger_categories,'{}'::text[])) c;
end $$;
revoke all on function public.replace_smart_upsell_settings_atomic(uuid,boolean,integer,integer,integer,integer,integer,integer,integer,integer,uuid[],uuid[],uuid[],text[]) from public;
grant execute on function public.replace_smart_upsell_settings_atomic(uuid,boolean,integer,integer,integer,integer,integer,integer,integer,integer,uuid[],uuid[],uuid[],text[]) to service_role;
