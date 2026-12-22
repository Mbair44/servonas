begin;
-- Preserve the current messaging role checks and enforce the consolidated
-- subscription capability for direct reads, storage and RPCs using this gate.
create or replace function public.can_access_customer_messaging(p_business_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null
 and exists(select 1 from public.businesses b where b.id=p_business_id and not b.is_deleted
   and (b.owner_user_id=auth.uid() or public.has_business_role(p_business_id,array['owner','admin','manager'])))
 and not exists(select 1 from public.employees e where e.business_id=p_business_id
   and e.auth_user_id=auth.uid() and not e.is_active)
 and coalesce(public.p0_effective_entitlement_plan(p_business_id) in ('pilot','growth','scale'),false);
$$;
revoke all on function public.can_access_customer_messaging(uuid) from public,anon;
grant execute on function public.can_access_customer_messaging(uuid) to authenticated,service_role;
commit;
