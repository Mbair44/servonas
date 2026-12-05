-- Phase 3 production reconciliation artifact
-- Read/review only. Do not run without owner approval.
-- Forward-only, fail-closed, and independent of the historical migration ledger.
begin;
set lock_timeout='2s';
set statement_timeout='15s';

do $$
begin
  if to_regclass('public.rental_delivery_rules') is null
     or to_regclass('public.rental_bundles') is null
     or to_regclass('public.rental_setup_service_settings') is null then
    raise exception 'Phase 3 precondition failed: required rental tables are missing' using errcode='42P01';
  end if;
  if to_regprocedure('public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text)') is null
     or to_regprocedure('public.register_mobile_device(uuid,text,text)') is null then
    raise exception 'Phase 3 precondition failed: existing production safety RPCs are missing' using errcode='42883';
  end if;
  if to_regclass('public.rental_package_mutation_receipts') is null
     or to_regclass('public.booking_bundle_selections') is null then
    raise exception 'Phase 3 precondition failed: package lifecycle receipt/history tables are missing' using errcode='42P01';
  end if;
end $$;

-- #38. Safe because the owner verified this column is absent. Existing rows
-- receive the documented inherit-pricing value.
alter table public.rental_delivery_rules
  add column if not exists city_overrides jsonb not null default '{}'::jsonb;
comment on column public.rental_delivery_rules.city_overrides is
  'Lowercase city name to delivery fee in cents; only furniture-only rentals use this override, and absent cities inherit mileage pricing.';

-- #39. The validated final RPC, including explicit auth, advisory locking,
-- SECURITY DEFINER, and caller-safe grants.
create or replace function public.save_rental_setup_service_settings(
  p_business_id uuid, p_enabled boolean, p_service_name text,
  p_service_description text, p_minimum_charge_cents bigint,
  p_prices_by_category jsonb, p_submitted_product_ids uuid[],
  p_submitted_product_overrides jsonb
) returns public.rental_setup_service_settings
language plpgsql security definer set search_path=public,pg_catalog as $$
declare current_row public.rental_setup_service_settings;
  merged_overrides jsonb; product_id uuid;
begin
  if auth.uid() is null
     or (not public.has_business_role(p_business_id,array['owner','admin'])
         and not public.is_servonas_platform_admin()) then
    raise exception 'permission denied' using errcode='42501';
  end if;
  if p_minimum_charge_cents<0
     or jsonb_typeof(p_prices_by_category)<>'object'
     or jsonb_typeof(p_submitted_product_overrides)<>'object' then
    raise exception 'invalid setup pricing' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('rental_setup_service_settings:'||p_business_id::text,0));
  select * into current_row from public.rental_setup_service_settings
   where business_id=p_business_id for update;
  merged_overrides:=coalesce(current_row.product_overrides,'{}'::jsonb);
  foreach product_id in array coalesce(p_submitted_product_ids,'{}'::uuid[]) loop
    if p_submitted_product_overrides ? product_id::text then
      merged_overrides:=jsonb_set(merged_overrides,array[product_id::text],p_submitted_product_overrides->product_id::text,true);
    else
      merged_overrides:=merged_overrides-product_id::text;
    end if;
  end loop;
  insert into public.rental_setup_service_settings(
    business_id,enabled,service_name,service_description,minimum_charge_cents,
    prices_by_category,product_overrides,updated_at
  ) values (
    p_business_id,p_enabled,coalesce(nullif(trim(p_service_name),''),'Setup and teardown'),
    p_service_description,p_minimum_charge_cents,p_prices_by_category,merged_overrides,now()
  ) on conflict (business_id) do update set
    enabled=excluded.enabled,service_name=excluded.service_name,
    service_description=excluded.service_description,
    minimum_charge_cents=excluded.minimum_charge_cents,
    prices_by_category=excluded.prices_by_category,
    product_overrides=excluded.product_overrides,updated_at=excluded.updated_at;
  select * into current_row from public.rental_setup_service_settings
   where business_id=p_business_id;
  return current_row;
end; $$;
revoke all on function public.save_rental_setup_service_settings(uuid,boolean,text,text,bigint,jsonb,uuid[],jsonb) from public;
grant execute on function public.save_rental_setup_service_settings(uuid,boolean,text,text,bigint,jsonb,uuid[],jsonb) to authenticated;

-- #36. Install only the validated lifecycle RPC; no package prices or rows are
-- changed by this artifact.
create or replace function public.mutate_rental_package_lifecycle(
  p_business uuid,p_actor uuid,p_id uuid,p_operation text,p_request uuid,
  p_revision timestamptz
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare b public.rental_bundles%rowtype; payload jsonb; answer jsonb;
begin
  if p_business is null or p_actor is null or p_id is null or p_request is null
     or p_operation not in ('restore','delete') then
    raise exception 'Invalid package lifecycle request.' using errcode='22023';
  end if;
  payload:=jsonb_build_array(p_actor,p_id,p_operation,p_revision);
  perform pg_advisory_xact_lock(hashtextextended(p_business::text||':'||p_request::text,0));
  select result into answer from public.rental_package_mutation_receipts
   where business_id=p_business and request_id=p_request and request=payload;
  if answer is not null then return answer; end if;
  select * into b from public.rental_bundles where id=p_id and business_id=p_business for update;
  if not found then raise exception 'Package not found in this workspace.' using errcode='22023'; end if;
  if p_revision is not null and b.updated_at is distinct from p_revision then
    raise exception 'This package changed. Reopen it before retrying.' using errcode='40001';
  end if;
  if p_operation='restore' then
    if b.status<>'archived' then raise exception 'Only archived packages can be restored.' using errcode='22023'; end if;
    update public.rental_bundles set status='draft',updated_at=clock_timestamp(),updated_by=p_actor where id=p_id returning * into b;
  else
    if b.status<>'draft' then raise exception 'Only unused draft packages can be deleted.' using errcode='22023'; end if;
    if exists(select 1 from public.booking_bundle_selections where business_id=p_business and bundle_id=p_id) then
      raise exception 'This package is associated with booking history and cannot be deleted.' using errcode='23514';
    end if;
    delete from public.rental_bundles where id=p_id and business_id=p_business;
    answer:=jsonb_build_object('id',p_id,'deleted',true);
    insert into public.rental_package_mutation_receipts values(p_business,p_request,payload,answer);
    return answer;
  end if;
  answer:=to_jsonb(b); insert into public.rental_package_mutation_receipts values(p_business,p_request,payload,answer); return answer;
end; $$;
revoke all on function public.mutate_rental_package_lifecycle(uuid,uuid,uuid,text,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.mutate_rental_package_lifecycle(uuid,uuid,uuid,text,uuid,timestamptz) to service_role;

commit;
