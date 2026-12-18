-- Phase 2C: additive setup state; existing businesses are not backfilled.
create or replace function public.provision_customer_onboarding(p_name text,p_journey text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid();
 verified_email text;
 existing uuid;
 b public.businesses%rowtype;
 new_slug text;
 pilot_id uuid; starter_id uuid;
begin
 if uid is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select email into verified_email from auth.users where id=uid and email_confirmed_at is not null;
 if verified_email is null then raise exception 'Verified email required' using errcode='42501'; end if;
 if p_name is null or length(btrim(p_name)) not between 2 and 120
  or p_journey is null or p_journey not in ('new','migrate','external') then
  raise exception 'Invalid business setup' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,2402));
 select business_id into existing from public.customer_onboarding where initial_user_id=uid;
 if found then
  if not exists(select 1 from public.business_members where business_id=existing and user_id=uid and role='owner') then
   raise exception 'Workspace ownership changed' using errcode='42501';
  end if;
  return existing;
 end if;
 if exists(select 1 from public.business_members where user_id=uid)
  or exists(select 1 from public.businesses where owner_user_id=uid and is_deleted=false) then
  raise exception 'Choose an existing workspace to opt in' using errcode='42501';
 end if;
 if not exists(select 1 from public.secure_foundation_rollout_control where id=true and paused=false) then
  raise exception 'Workspace setup temporarily paused' using errcode='42501';
 end if;
 new_slug:=trim(both '-' from left(regexp_replace(lower(btrim(p_name)),'[^a-z0-9]+','-','g'),40));
 if new_slug='' then new_slug:='rental'; end if;
 new_slug:=new_slug||'-'||left(replace(gen_random_uuid()::text,'-',''),20);
 -- Reuse the existing workspace provisioner, including its membership,
 -- onboarding state, entitlement and audit records, in this transaction.
 select * into b from public.create_business_workspace(btrim(p_name),new_slug,lower(verified_email),
  'rentals','#2563eb','["inventory","customers"]'::jsonb);
 -- Only the workspace created in this transaction receives Starter.
 select id into strict pilot_id from public.business_entitlements
 where business_id=b.id and entitlement_key='pilot' and status='active' and source='pilot';
 update public.business_entitlements set status='superseded',version=version+1,updated_at=now(),updated_by=uid
 where id=pilot_id;
 insert into public.business_entitlements(business_id,entitlement_key,status,source,metadata,created_by,updated_by)
 values(b.id,'starter','active','system','{"provisioned_by":"self_service"}',uid,uid) returning id into starter_id;
 update public.business_entitlements set superseded_by_entitlement_id=starter_id where id=pilot_id;
 insert into public.business_entitlement_audit_events(business_id,entitlement_id,event_type,actor_user_id,entitlement_key,status,metadata)
 values(b.id,pilot_id,'superseded',uid,'pilot','superseded','{"reason":"new_self_service_workspace"}'),
 (b.id,starter_id,'provisioned',uid,'starter','active','{"provisioned_by":"self_service"}');
 update public.businesses set display_name=btrim(p_name),industry_profile='party_rental',operating_model='rental_inventory' where id=b.id;
 if p_journey<>'external' then
  insert into public.business_website_settings(business_id,public_slug,status,template_key,hero_heading,request_service_enabled,booking_enabled,updated_by)
  values(b.id,b.slug,'draft','modern',b.name,false,false,uid);
 end if;
 insert into public.customer_onboarding(business_id,initial_user_id,journey,current_step)
 values(b.id,uid,p_journey,case when p_journey='external' then 4 else 2 end);
 return b.id;
end $$;

-- Only the new self-service provisioner sets the rental industry.
-- Existing workspaces and their entitlements are never rewritten.
alter table public.business_website_settings add column typography_style text check(typography_style in ('sans','serif'));

create table public.customer_rental_setup (
 business_id uuid primary key references public.businesses(id) on delete cascade,
 operations_confirmed_at timestamptz,
 tax_confirmed_at timestamptz,
 agreement_confirmed_at timestamptz,
 payment_mode text check(payment_mode in ('manual','stripe','later')),
 timezone_confirmed_at timestamptz,
 pickup_preference boolean,
 agreement_choice text check(agreement_choice in ('none','existing')),
 updated_at timestamptz not null default now()
);
create table public.customer_rental_drafts (
 item_id uuid primary key references public.inventory_items(id) on delete cascade,
 business_id uuid not null references public.businesses(id) on delete cascade,
 request_id uuid not null,
 reviewed_at timestamptz,
 unique(business_id,request_id)
);
alter table public.customer_rental_setup enable row level security;
alter table public.customer_rental_drafts enable row level security;
revoke all on public.customer_rental_setup,public.customer_rental_drafts from public,anon,authenticated;
grant select on public.customer_rental_setup,public.customer_rental_drafts to authenticated;
create policy rental_setup_read on public.customer_rental_setup for select to authenticated
 using(public.is_business_member(business_id));
create policy rental_drafts_read on public.customer_rental_drafts for select to authenticated
 using(public.is_business_member(business_id));

create function public.phase2c_require_manager(p_business uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null)
 or not public.has_business_role(p_business,array['owner','admin'])
 or not exists(select 1 from public.customer_onboarding where business_id=p_business) then
  raise exception 'Workspace setup access required' using errcode='42501';
 end if;
end $$;
revoke all on function public.phase2c_require_manager(uuid) from public,anon,authenticated;

create function public.phase2c_create_rental(p_business uuid,p_request uuid,p_name text,p_category text,p_price integer,p_quantity integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare item uuid; category uuid;
begin
 perform public.phase2c_require_manager(p_business);
 if p_request is null or p_name is null or length(btrim(p_name)) not between 1 and 120
 or p_category is null or length(btrim(p_category)) not between 1 and 80
 or p_price is null or p_price not between 0 and 10000000 or p_quantity is null or p_quantity not between 1 and 10000 then
  raise exception 'Invalid rental details' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business::text||p_request::text,2423));
 select item_id into item from public.customer_rental_drafts where business_id=p_business and request_id=p_request;
 if found then return item; end if;
 insert into public.rental_inventory_categories(business_id,name) values(p_business,btrim(p_category))
 on conflict(business_id,lower(btrim(name))) do nothing;
 select id into strict category from public.rental_inventory_categories
 where business_id=p_business and lower(btrim(name))=lower(btrim(p_category));
 insert into public.inventory_items(business_id,name,slug,category_id,category,daily_price_cents,stock_quantity,active,power_outlets_required)
 values(p_business,btrim(p_name),'rental-'||replace(p_request::text,'-',''),category,btrim(p_category),p_price,p_quantity,false,null)
 returning id into item;
 insert into public.customer_rental_drafts(item_id,business_id,request_id) values(item,p_business,p_request);
 return item;
end $$;

-- Prevent activation of an onboarding item through another inventory editor until reviewed.
create function public.phase2c_guard_rental_activation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.active and exists(select 1 from public.customer_rental_drafts
   where item_id=new.id and (business_id<>new.business_id or reviewed_at is null or new.power_outlets_required is null)) then
  raise exception 'Review rental safety and booking details first' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function public.phase2c_guard_rental_activation() from public,anon,authenticated;
create trigger phase2c_guard_rental_activation before update of active,business_id on public.inventory_items
 for each row execute function public.phase2c_guard_rental_activation();

create function public.phase2c_review_rental(p_business uuid,p_item uuid,p_outlets integer,p_confirm boolean,p_operator boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.phase2c_require_manager(p_business);
 if p_confirm is distinct from true or p_operator is null or p_outlets is null or p_outlets not between 0 and 100 then
  raise exception 'Confirm safety details and electrical requirements' using errcode='22023';
 end if;
 if p_operator and not exists(select 1 from public.inventory_items where business_id=p_business and id=p_item
  and operator_mode='required' and operator_hourly_rate_cents is not null) then
  raise exception 'Configure the required operator and rate in rental inventory first' using errcode='22023'; end if;
 if not p_operator and exists(select 1 from public.inventory_items where business_id=p_business and id=p_item and operator_mode='required') then
  raise exception 'Review the configured operator requirement' using errcode='22023'; end if;
 update public.customer_rental_drafts set reviewed_at=now() where business_id=p_business and item_id=p_item;
 if not found then raise exception 'Rental not found' using errcode='42501'; end if;
 update public.inventory_items set power_outlets_required=p_outlets,active=true where business_id=p_business and id=p_item;
 if not found then raise exception 'Rental not found' using errcode='42501'; end if;
 update public.customer_onboarding set skipped_tasks=array_remove(skipped_tasks,'inventory'),updated_at=now() where business_id=p_business;
end $$;

create function public.phase2c_save_branding(p_business uuid,p_name text,p_template text,p_primary text,p_secondary text,p_typography text)
returns void language plpgsql security definer set search_path='' as $$
declare old_name text;
begin
 perform public.phase2c_require_manager(p_business);
 if length(btrim(p_name)) not between 2 and 120 or p_name is null
 or p_template is null or p_template not in ('modern','traditional','bold')
 or p_typography is null or p_typography not in ('sans','serif')
 or p_primary is null or p_secondary is null or p_primary !~ '^#[0-9A-Fa-f]{6}$' or p_secondary !~ '^#[0-9A-Fa-f]{6}$'
 then raise exception 'Invalid branding' using errcode='22023'; end if;
 select name into old_name from public.businesses where id=p_business;
 update public.business_website_settings set hero_heading=case when hero_heading=old_name then btrim(p_name) else hero_heading end,template_key=p_template,primary_color=p_primary,
 secondary_color=p_secondary,typography_style=p_typography,updated_by=auth.uid(),updated_at=now()
 where business_id=p_business and status='draft';
 if not found then raise exception 'Only draft websites can be edited in setup' using errcode='42501'; end if;
 update public.businesses set name=btrim(p_name),display_name=btrim(p_name) where id=p_business;
end $$;

-- Persist explicit confirmations separately from suggestions and skipped tasks.
create function public.phase2c_save_operations(p_business uuid,p jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare tz text:=p->>'timezone'; mode text:=p->>'payment'; dep numeric; rate integer;
 delivery boolean; pickup boolean; max_miles numeric; mile_rate integer; d integer;
begin
 perform public.phase2c_require_manager(p_business);
 if p->>'confirmOperations' is distinct from 'true' or p->>'confirmTax' is distinct from 'true'
 or p->>'confirmAgreement' is distinct from 'true' or p->>'confirmPayment' is distinct from 'true'
 or p->>'confirmTimezone' is distinct from 'true' then
  raise exception 'Confirm each policy before saving' using errcode='22023';
 end if;
 if p->>'agreement' not in ('none','existing') or p->>'agreement' is null
 or (p->>'agreement'='existing' and not exists(select 1 from public.business_website_settings
   where business_id=p_business and nullif(btrim(rental_waiver_policy_text),'') is not null)) then
  raise exception 'Choose an existing website waiver or explicitly confirm none is required' using errcode='22023'; end if;
 if tz is null or not exists(select 1 from pg_catalog.pg_timezone_names where name=tz)
 or mode is null or mode not in ('manual','stripe','later')
 or p->>'period' is distinct from 'calendar_day'
 or p->>'additional' is distinct from 'full_price' then
  raise exception 'Invalid operations settings' using errcode='22023'; end if;
 dep:=(p->>'deposit')::numeric; rate:=(p->>'taxRate')::integer;
 delivery:=(p->>'delivery')::boolean; pickup:=(p->>'pickup')::boolean;
 if dep is null or dep not between 0 and 100 or rate is null or rate not between 0 and 10000
 or delivery is null or pickup is null or not (delivery or pickup)
 or (mode='manual' and dep<>0) then raise exception 'Invalid payment or fulfillment settings' using errcode='22023'; end if;
 if p->>'opens' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or p->>'closes' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
 or p->>'opens' is null or p->>'closes' is null or (p->>'opens')::time >= (p->>'closes')::time then
  raise exception 'Invalid hours' using errcode='22023'; end if;
 if delivery then
  max_miles:=(p->>'maxMiles')::numeric; mile_rate:=(p->>'mileRate')::integer;
  if coalesce(length(btrim(p->>'address')),0)<3 or coalesce(length(btrim(p->>'city')),0)<2
  or coalesce(p->>'state','') !~ '^[A-Z]{2}$' or coalesce(p->>'zip','') !~ '^[0-9]{5}(-[0-9]{4})?$'
  or max_miles is null or max_miles<=0 or mile_rate is null or mile_rate<0 then
   raise exception 'Enter a delivery origin and service area' using errcode='22023'; end if;
 end if;
 if coalesce(p->>'region','')<>'' and (p->>'region') !~ '^[A-Za-z]{2}$' then
  raise exception 'Invalid state' using errcode='22023'; end if;
 update public.businesses set timezone=tz,
 city=coalesce(nullif(btrim(p->>'businessCity'),''),city),
 state=coalesce(nullif(upper(btrim(p->>'region')),''),state) where id=p_business;
 insert into public.booking_settings(business_id,public_slug,timezone,rental_deposit_percent,standard_rental_hours,allow_multi_day_rentals,additional_day_pricing_type)
 select id,slug,tz,dep,24,true,'full_price' from public.businesses where id=p_business
 on conflict(business_id) do update set timezone=excluded.timezone,rental_deposit_percent=excluded.rental_deposit_percent,
 standard_rental_hours=24,allow_multi_day_rentals=true,additional_day_pricing_type='full_price',updated_at=now(),updated_by=auth.uid();
 delete from public.booking_availability where business_id=p_business;
 for d in 0..6 loop
  insert into public.booking_availability(business_id,weekday,start_time,end_time,active)
  values(p_business,d,(p->>'opens')::time,(p->>'closes')::time,true);
 end loop;
 if exists(select 1 from public.business_billing_settings where business_id=p_business and tax_calculation_method='automatic') then
  raise exception 'Review automatic tax settings in the existing tax settings screen' using errcode='22023'; end if;
 insert into public.business_billing_settings(business_id,tax_enabled,default_tax_rate_basis_points,tax_calculation_method)
 values(p_business,(p->>'taxEnabled')::boolean,rate,'manual')
 on conflict(business_id) do update set tax_enabled=excluded.tax_enabled,
 default_tax_rate_basis_points=excluded.default_tax_rate_basis_points,tax_calculation_method='manual';
 insert into public.delivery_fee_settings(business_id,enabled,origin_address_line1,origin_city,origin_state,origin_postal_code,
 pricing_method,per_mile_rate_cents,maximum_distance_miles,outside_area_action,updated_by)
 values(p_business,delivery,nullif(p->>'address',''),nullif(p->>'city',''),nullif(p->>'state',''),nullif(p->>'zip',''),
 'per_mile',coalesce(mile_rate,0),max_miles,'request_quote',auth.uid())
 on conflict(business_id) do update set enabled=excluded.enabled,origin_address_line1=excluded.origin_address_line1,
 origin_city=excluded.origin_city,origin_state=excluded.origin_state,origin_postal_code=excluded.origin_postal_code,
 origin_place_id=null,origin_latitude=null,origin_longitude=null,pricing_method='per_mile',
 per_mile_rate_cents=excluded.per_mile_rate_cents,maximum_distance_miles=excluded.maximum_distance_miles,
 outside_area_action='request_quote',updated_at=now(),updated_by=auth.uid();
 insert into public.customer_rental_setup(business_id,operations_confirmed_at,tax_confirmed_at,agreement_confirmed_at,
 payment_mode,timezone_confirmed_at,pickup_preference,agreement_choice)
 values(p_business,now(),now(),now(),mode,now(),pickup,p->>'agreement')
 on conflict(business_id) do update set operations_confirmed_at=now(),tax_confirmed_at=now(),agreement_confirmed_at=now(),
 payment_mode=excluded.payment_mode,agreement_choice=excluded.agreement_choice,timezone_confirmed_at=now(),pickup_preference=excluded.pickup_preference,updated_at=now();
 update public.customer_onboarding set skipped_tasks=array_remove(array_remove(skipped_tasks,'operations'),'payments'),updated_at=now() where business_id=p_business;
end $$;

revoke all on function public.phase2c_create_rental(uuid,uuid,text,text,integer,integer),
 public.phase2c_review_rental(uuid,uuid,integer,boolean,boolean),public.phase2c_save_branding(uuid,text,text,text,text,text),
 public.phase2c_save_operations(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.phase2c_create_rental(uuid,uuid,text,text,integer,integer),
 public.phase2c_review_rental(uuid,uuid,integer,boolean,boolean),public.phase2c_save_branding(uuid,text,text,text,text,text),
 public.phase2c_save_operations(uuid,jsonb) to authenticated;

create function public.phase2c_progress(p_business uuid,p_step integer,p_skipped text[])
returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.phase2c_require_manager(p_business);
 if p_step is null or p_step not between 2 and 5 or p_skipped is null
 or not(p_skipped <@ array['logo','domain','payments','inventory','operations']::text[]) then
  raise exception 'Invalid setup progress' using errcode='22023'; end if;
 update public.customer_onboarding set current_step=p_step,skipped_tasks=array(select distinct unnest(skipped_tasks||p_skipped)),updated_at=now()
 where business_id=p_business and (journey<>'external' or p_step>=4);
 if not found then raise exception 'Invalid setup step' using errcode='22023'; end if;
end $$;
alter table public.customer_onboarding drop constraint customer_onboarding_skipped_tasks_check;
alter table public.customer_onboarding add constraint customer_onboarding_skipped_tasks_check
 check(skipped_tasks <@ array['logo','domain','payments','inventory','operations']::text[]);
revoke all on function public.phase2c_progress(uuid,integer,text[]) from public,anon,authenticated;
grant execute on function public.phase2c_progress(uuid,integer,text[]) to authenticated;

create function public.phase2c_publish(p_business uuid,p_confirm boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.phase2c_require_manager(p_business);
 if p_confirm is distinct from true or not exists(select 1 from public.customer_onboarding
  where business_id=p_business and journey<>'external') then
  raise exception 'Website confirmation required' using errcode='42501'; end if;
 update public.business_website_settings set status='published',published_at=now(),updated_at=now(),updated_by=auth.uid()
 where business_id=p_business and status='draft';
 if not found then raise exception 'Draft website not found' using errcode='22023'; end if;
end $$;

-- Booking activation is separate from website publishing.
create function public.phase2c_enable_booking(p_business uuid,p_confirm boolean)
returns void language plpgsql security definer set search_path='' as $$
declare mode text; dep numeric;
begin
 perform public.phase2c_require_manager(p_business);
 select payment_mode into mode from public.customer_rental_setup where business_id=p_business
 and operations_confirmed_at is not null and tax_confirmed_at is not null
 and agreement_confirmed_at is not null and timezone_confirmed_at is not null;
 select rental_deposit_percent into dep from public.booking_settings where business_id=p_business;
 if p_confirm is distinct from true or mode is null or dep is null
 or not exists(select 1 from public.inventory_items where business_id=p_business and active)
 or not exists(select 1 from public.delivery_fee_settings where business_id=p_business and enabled)
 or mode='later' or (mode='manual' and dep<>0)
 or (mode='stripe' and dep>0 and not exists(select 1 from public.business_payment_accounts
 where business_id=p_business and provider='stripe' and onboarding_status='complete' and charges_enabled and payouts_enabled))
 then raise exception 'Booking requirements are incomplete' using errcode='22023'; end if;
 update public.booking_settings set enabled=true,updated_at=now(),updated_by=auth.uid() where business_id=p_business;
 update public.business_website_settings set booking_enabled=true,updated_at=now(),updated_by=auth.uid()
 where business_id=p_business;
end $$;
revoke all on function public.phase2c_publish(uuid,boolean),public.phase2c_enable_booking(uuid,boolean) from public,anon,authenticated;
grant execute on function public.phase2c_publish(uuid,boolean),public.phase2c_enable_booking(uuid,boolean) to authenticated;
