-- Internal maintenance, attribution and workforce helpers are not client RPCs.
revoke all on function public.capture_completed_job_workforce_metrics(uuid) from public, anon, authenticated;
grant execute on function public.capture_completed_job_workforce_metrics(uuid) to service_role;
revoke all on function public.ensure_pilot_entitlement(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.ensure_pilot_entitlement(uuid,uuid,text) to service_role;
revoke all on function public.expire_customer_import_raw_data(integer) from public, anon, authenticated;
grant execute on function public.expire_customer_import_raw_data(integer) to service_role;
revoke all on function public.finalize_promotion_redemption(uuid,uuid,uuid,uuid,integer) from public, anon, authenticated;
grant execute on function public.finalize_promotion_redemption(uuid,uuid,uuid,uuid,integer) to service_role;
revoke all on function public.mark_route_plan_stale(uuid,date) from public, anon, authenticated;
grant execute on function public.mark_route_plan_stale(uuid,date) to service_role;
revoke all on function public.record_marketing_content_click(text) from public, anon, authenticated;
grant execute on function public.record_marketing_content_click(text) to service_role;
revoke all on function public.record_marketing_content_signup(text,uuid) from public, anon, authenticated;
grant execute on function public.record_marketing_content_signup(text,uuid) to service_role;
revoke all on function public.record_marketing_visitor_event(uuid,uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.record_marketing_visitor_event(uuid,uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,jsonb) to service_role;
revoke all on function public.seed_default_workforce_roles(uuid) from public, anon, authenticated;
grant execute on function public.seed_default_workforce_roles(uuid) to service_role;
revoke all on function public.sync_employee_qualifications_to_technician(uuid,uuid) from public, anon, authenticated;
grant execute on function public.sync_employee_qualifications_to_technician(uuid,uuid) to service_role;
revoke all on function public.sync_employee_territories_to_technician(uuid,uuid) from public, anon, authenticated;
grant execute on function public.sync_employee_territories_to_technician(uuid,uuid) to service_role;
revoke all on function public.upsert_booking_attribution_session(uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.upsert_booking_attribution_session(uuid,uuid,jsonb) to service_role;
revoke all on function public.resolve_territory_default_technician(uuid,uuid) from public, anon, authenticated;
grant execute on function public.resolve_territory_default_technician(uuid,uuid) to service_role;

create or replace function public.customer_merge_feature_enabled(p_business_id uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $function$
  select case when auth.role() = 'service_role' or coalesce(
    public.has_active_financial_identity() and
    (public.is_servonas_platform_admin() or public.has_business_role(p_business_id,array['owner','admin','manager'])), false
  ) then coalesce((select enabled from public.business_customer_merge_features where business_id=p_business_id),false)
  else false end
$function$;
revoke all on function public.customer_merge_feature_enabled(uuid) from public, anon, authenticated;
grant execute on function public.customer_merge_feature_enabled(uuid) to authenticated, service_role;

create or replace function public.timeline_actor_name(p_user_id uuid)
returns text language sql stable security definer
set search_path = pg_catalog, public, pg_temp
as $function$
  select case when auth.role() = 'service_role' or coalesce(
    public.has_active_financial_identity() and (
      p_user_id=auth.uid() or public.is_servonas_platform_admin() or exists (
        select 1 from public.business_members a
        join public.business_members b on b.business_id=a.business_id
        join public.businesses business on business.id=a.business_id and not business.is_deleted
        where a.user_id=auth.uid() and b.user_id=p_user_id
      )
    ),false
  ) then coalesce((select nullif(trim(full_name),'') from public.profiles where id=p_user_id),'Team member')
    else 'Team member' end
$function$;
revoke all on function public.timeline_actor_name(uuid) from public, anon, authenticated;
grant execute on function public.timeline_actor_name(uuid) to authenticated, service_role;
