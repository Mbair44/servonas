begin;
-- Electrical configuration is optional. Existing inventory remains unchanged.
create table public.rental_power_profiles (
 business_id uuid not null references public.businesses(id) on delete cascade,
 inventory_item_id uuid not null references public.inventory_items(id) on delete cascade,
 state text not null check(state in ('unknown','nonpowered','powered')),
 devices jsonb not null default '[]' check(jsonb_typeof(devices)='array'),
 customer_instructions text, internal_instructions text,
 updated_at timestamptz not null default now(),
 primary key(business_id,inventory_item_id)
);
create table public.rental_generator_profiles (
 business_id uuid not null references public.businesses(id) on delete cascade,
 catalog_id uuid not null references public.job_addon_catalog(id) on delete cascade,
 running_watts integer check(running_watts>0), surge_watts integer check(surge_watts>0),
 voltage integer check(voltage>0), circuits jsonb not null default '[]' check(jsonb_typeof(circuits)='array'),
 updated_at timestamptz not null default now(), primary key(business_id,catalog_id)
);
create function public.check_rental_power_profile_tenant() returns trigger
language plpgsql set search_path=public as $$
begin
 if tg_table_name='rental_power_profiles' then
  if not exists(select 1 from public.inventory_items where id=new.inventory_item_id and business_id=new.business_id)
   then raise exception 'Inventory tenant mismatch'; end if;
 else
  if not exists(select 1 from public.job_addon_catalog where id=new.catalog_id and business_id=new.business_id and is_power_generator)
   then raise exception 'Generator tenant mismatch'; end if;
 end if;
 return new;
end $$;
create trigger rental_power_profile_tenant before insert or update on public.rental_power_profiles
 for each row execute function public.check_rental_power_profile_tenant();
create trigger rental_generator_profile_tenant before insert or update on public.rental_generator_profiles
 for each row execute function public.check_rental_power_profile_tenant();
alter table public.rental_power_profiles enable row level security;
alter table public.rental_generator_profiles enable row level security;
create policy power_profile_manage on public.rental_power_profiles for all to authenticated
 using(public.has_business_role(business_id,array['owner','admin','manager']))
 with check(public.has_business_role(business_id,array['owner','admin','manager']));
create policy generator_profile_manage on public.rental_generator_profiles for all to authenticated
 using(public.has_business_role(business_id,array['owner','admin','manager']))
 with check(public.has_business_role(business_id,array['owner','admin','manager']));
alter table public.bookings add column if not exists electrical_snapshot jsonb;
-- Snapshot writes are performed by trusted booking services; direct clients cannot
-- approve coverage. Approval is exposed through a tenant-authorized function.
create function public.approve_booking_generator_coverage(p_business uuid,p_booking uuid)
returns void language plpgsql security definer set search_path=public as $$
declare s jsonb;
begin
 if auth.uid() is null or not coalesce(public.has_business_role(p_business,array['owner','admin','manager']),false)
 then raise exception 'Permission denied' using errcode='42501'; end if;
 select electrical_snapshot into s from public.bookings where id=p_booking and business_id=p_business for update;
 if s is null or s->>'assessment' is distinct from 'sufficient' or s->>'generatorSelected' is distinct from 'true'
 then raise exception 'Verified sufficient generator coverage is required'; end if;
 update public.bookings set generator_coverage_confirmed=true,
 electrical_snapshot=jsonb_set(jsonb_set(s,'{officeReview}','false'::jsonb,true),'{approval}',jsonb_build_object('userId',auth.uid(),'at',now()),true)
 where id=p_booking and business_id=p_business;
end $$;
revoke all on function public.approve_booking_generator_coverage(uuid,uuid) from public;
grant execute on function public.approve_booking_generator_coverage(uuid,uuid) to authenticated;
alter table public.job_addon_catalog add column if not exists public_description text;
-- Copy accepted mixed checkout requirements when the reservation is created.
-- Internal instructions are resolved within the tenant and never returned by
-- public quote endpoints.
create function public.store_mixed_electrical_snapshot() returns trigger
language plpgsql security definer set search_path=public as $$
declare s jsonb; enriched jsonb;
begin
 s:=new.accepted_quote->'electrical';
 if s is null or s='null'::jsonb then return new; end if;
 select jsonb_agg(x||jsonb_build_object('internalInstructions',p.internal_instructions) order by n)
 into enriched from jsonb_array_elements(s->'items') with ordinality a(x,n)
 left join public.rental_power_profiles p on p.business_id=new.business_id and p.inventory_item_id=(x->>'id')::uuid;
 update public.bookings set electrical_snapshot=jsonb_set(s,'{items}',coalesce(enriched,'[]'::jsonb))
 where id=new.booking_id and business_id=new.business_id;
 return new;
end $$;
create trigger mixed_electrical_snapshot after insert on public.mixed_checkout_payment_state
 for each row execute function public.store_mixed_electrical_snapshot();
create function public.protect_booking_electrical_snapshot() returns trigger
language plpgsql set search_path=public as $$
begin
 if new.electrical_snapshot is distinct from old.electrical_snapshot
    and current_user not in ('postgres','service_role','supabase_admin')
 then raise exception 'Electrical snapshot is managed by booking services' using errcode='42501'; end if;
 return new;
end $$;
create trigger protect_booking_electrical_snapshot before update of electrical_snapshot on public.bookings
 for each row execute function public.protect_booking_electrical_snapshot();
-- Validate the shape at the database boundary as well as in the editor.
create function public.valid_electrical_devices(value jsonb) returns boolean
language sql immutable set search_path=public as $$
 select case when jsonb_typeof(value)<>'array' then false else
 jsonb_array_length(value)<=50 and not exists(
  select 1 from jsonb_array_elements(value) d
  where jsonb_typeof(d)<>'object' or jsonb_typeof(d->'count') is distinct from 'number' or not coalesce((d->>'count') ~ '^[1-9][0-9]{0,8}$',false)
   or exists(select 1 from unnest(array['voltage','amps','runningWatts','startingWatts','startingAmps']) k
    where d->k is not null and d->k<>'null'::jsonb and
      (jsonb_typeof(d->k)<>'number' or not coalesce((d->>k) ~ '^[0-9]+([.][0-9]+)?$',false) or
       case when (d->>k) ~ '^[0-9]+([.][0-9]+)?$' then (d->>k)::numeric<=0 else true end))
 ) end;
$$;
alter table public.rental_power_profiles add constraint valid_device_specs check(public.valid_electrical_devices(devices));
alter table public.rental_power_profiles add constraint powered_devices_only check(state='powered' or devices='[]'::jsonb);
-- Link a generator offer to the existing physical rental inventory.
alter table public.rental_generator_profiles add column inventory_item_id uuid references public.inventory_items(id) on delete restrict;
create function public.check_generator_inventory_tenant() returns trigger
language plpgsql set search_path=public as $$
begin
 if new.inventory_item_id is not null and not exists(select 1 from public.inventory_items
  where id=new.inventory_item_id and business_id=new.business_id and active)
 then raise exception 'Generator inventory tenant mismatch'; end if;
 return new;
end $$;
create trigger generator_inventory_tenant before insert or update on public.rental_generator_profiles
 for each row execute function public.check_generator_inventory_tenant();

-- Extend the existing reservation ledger to hold add-on resources as well.
alter table public.booking_inventory_reservations alter column booking_item_id drop not null;
alter table public.booking_inventory_reservations add column job_addon_id uuid references public.job_addons(id) on delete cascade;
alter table public.booking_inventory_reservations add constraint reservation_owner
 check((booking_item_id is not null)<>(job_addon_id is not null));
create unique index booking_inventory_addon_resource on public.booking_inventory_reservations(job_addon_id,resource_inventory_item_id)
 where job_addon_id is not null;

-- The same resource locks, overlap windows, buffers and amendment-hold
-- triggers used for rental items protect generator stock.
create function public.reserve_customer_generator_inventory() returns trigger
language plpgsql security definer set search_path=public as $$
declare b public.bookings%rowtype; listing uuid; r record; reserved bigint; buffer_minutes integer;
begin
 if new.origin is distinct from 'customer_checkout' or not exists(select 1 from public.job_addon_catalog
  where id=new.catalog_id and business_id=new.business_id and is_power_generator)
 then return new; end if;
 select inventory_item_id into listing from public.rental_generator_profiles
  where business_id=new.business_id and catalog_id=new.catalog_id;
 if listing is null or not exists(select 1 from public.inventory_items where id=listing and business_id=new.business_id and active)
 then raise exception 'Generator inventory is not configured'; end if;
 select * into strict b from public.bookings where id=new.booking_id and business_id=new.business_id for update;
 if b.status not in ('pending_payment','paid','confirmed') or b.rental_starts_at is null or b.rental_ends_at is null
 then raise exception 'Generator booking window is unavailable'; end if;
 select coalesce(s.buffer_minutes,60) into buffer_minutes from public.booking_settings s where s.business_id=new.business_id;
 buffer_minutes:=coalesce(buffer_minutes,60);
 if not exists(select 1 from public.rental_listing_inventory_requirements where business_id=new.business_id and listing_inventory_item_id=listing)
 then raise exception 'Generator physical inventory is not configured'; end if;
 for r in select q.resource_inventory_item_id,q.quantity_required,i.stock_quantity,i.active
  from public.rental_listing_inventory_requirements q join public.inventory_items i
   on i.id=q.resource_inventory_item_id and i.business_id=q.business_id
  where q.business_id=new.business_id and q.listing_inventory_item_id=listing
  order by q.resource_inventory_item_id
 loop
  perform pg_advisory_xact_lock(hashtextextended(r.resource_inventory_item_id::text,0));
  if not r.active or exists(select 1 from public.blocked_dates d where d.inventory_item_id=r.resource_inventory_item_id
   and d.blocked_date between (b.rental_starts_at at time zone coalesce((select timezone from public.booking_settings where business_id=new.business_id),'America/Phoenix'))::date
   and (b.rental_ends_at at time zone coalesce((select timezone from public.booking_settings where business_id=new.business_id),'America/Phoenix'))::date)
  then raise exception 'Generator inventory is blocked'; end if;
  select coalesce(sum(x.quantity),0) into reserved from public.booking_inventory_reservations x
   join public.bookings other on other.id=x.booking_id and other.business_id=x.business_id
   where x.business_id=new.business_id and x.resource_inventory_item_id=r.resource_inventory_item_id
    and other.status in ('pending_payment','paid','confirmed')
    and x.rental_starts_at<b.rental_ends_at+make_interval(mins=>buffer_minutes)
    and x.rental_ends_at+make_interval(mins=>buffer_minutes)>b.rental_starts_at;
  if exists(select 1 from public.booking_amendment_inventory_holds h
    join public.booking_amendments a on a.id=h.amendment_id and a.business_id=new.business_id
    where h.business_id=new.business_id and h.resource_inventory_item_id=r.resource_inventory_item_id
     and a.status in ('pending_payment','payment_processing') and a.expires_at>clock_timestamp()
     and h.rental_starts_at<b.rental_ends_at+make_interval(mins=>buffer_minutes)
     and h.rental_ends_at+make_interval(mins=>buffer_minutes)>b.rental_starts_at)
  then raise exception 'Generator inventory is held for an active amendment'; end if;
  if reserved+r.quantity_required*new.quantity>r.stock_quantity then raise exception 'Generator is already reserved'; end if;
  insert into public.booking_inventory_reservations(business_id,booking_id,job_addon_id,listing_inventory_item_id,
   resource_inventory_item_id,quantity,revenue_allocation_weight,rental_starts_at,rental_ends_at)
  values(new.business_id,b.id,new.id,listing,r.resource_inventory_item_id,r.quantity_required*new.quantity,
   1,b.rental_starts_at,b.rental_ends_at);
 end loop;
 return new;
end $$;
create trigger reserve_customer_generator_inventory after insert on public.job_addons
 for each row execute function public.reserve_customer_generator_inventory();
-- Customer checkout snapshots use explicitly public copy. Internal catalog
-- descriptions remain available to staff and unchanged on the catalog.
create function public.public_checkout_addon_description() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if new.origin='customer_checkout' then
  select public_description into new.description_snapshot from public.job_addon_catalog
   where id=new.catalog_id and business_id=new.business_id;
 end if;
 return new;
end $$;
create trigger public_checkout_addon_description before insert on public.job_addons
 for each row execute function public.public_checkout_addon_description();
create function public.public_checkout_charge_description() returns trigger
language plpgsql security definer set search_path=public as $$
declare description text;
begin
 if new.job_addon_id is not null then
  select a.description_snapshot into description from public.job_addons a
   where a.id=new.job_addon_id and a.booking_id=new.booking_id and a.business_id=new.business_id
    and a.origin='customer_checkout';
  if found then new.description_snapshot:=description; end if;
 end if;
 return new;
end $$;
create trigger public_checkout_charge_description before insert on public.booking_charge_lines
 for each row execute function public.public_checkout_charge_description();
-- Refresh pending rental reminders when accepted electrical details or the
-- booking window changes. Sent and in-flight events remain untouched.
create function public.refresh_pending_electrical_reminders() returns trigger
language plpgsql security definer set search_path=public as $$
declare s jsonb; instruction text; business_name text; rental_day text; item_names text;
begin
 if new.job_id is null or new.electrical_snapshot is null or
  (new.electrical_snapshot is not distinct from old.electrical_snapshot and
   new.rental_starts_at is not distinct from old.rental_starts_at and
   new.rental_ends_at is not distinct from old.rental_ends_at) then return new; end if;
 s:=new.electrical_snapshot;
 if s->>'state'='nonpowered' or
  (s->>'generatorSelected'='true' and s->>'assessment'='sufficient' and s ? 'approval') then instruction:='';
 elsif s->>'generatorSelected'='true' or s->>'state'='unknown' or
  exists(select 1 from jsonb_array_elements(s->'items') i where i->>'state'='unknown')
 then instruction:='Our office will confirm electrical requirements and generator coverage before your event.';
 else
  select string_agg(distinct i->>'customerInstructions',' ') into instruction
   from jsonb_array_elements(s->'items') i where i->>'state'='powered' and nullif(i->>'customerInstructions','') is not null;
  instruction:=coalesce(instruction,'Please confirm suitable electrical power with our office before your event.');
 end if;
 select name into business_name from public.businesses where id=new.business_id;
 select to_char(new.rental_starts_at at time zone coalesce(timezone,'America/Phoenix'),'FMMonth DD, YYYY')
 into rental_day from public.booking_settings where business_id=new.business_id;
 select string_agg(item_name_snapshot,', ' order by item_name_snapshot) into item_names
 from public.booking_items where booking_id=new.id;
 update public.job_communication_events set message_body=concat_ws(' ',
  coalesce(business_name,'Rental business')||': Reminder for '||coalesce(item_names,'your rental')||
   case when rental_day is null then '.' else ' on '||rental_day||'.' end,
  nullif(instruction,''), 'Please contact us with any questions.')
 where job_id=new.job_id and template_key='reminder' and status='queued' and processing_started_at is null;
 return new;
end $$;
create trigger refresh_pending_electrical_reminders after update of electrical_snapshot,rental_starts_at,rental_ends_at
 on public.bookings for each row execute function public.refresh_pending_electrical_reminders();
create function public.valid_generator_circuits(value jsonb) returns boolean
language sql immutable set search_path=public as $$
 select case when jsonb_typeof(value)<>'array' then false else
 jsonb_array_length(value)<=50 and not exists(
  select 1 from jsonb_array_elements(value) c
  where jsonb_typeof(c)<>'object' or (c->'surgeAmps' is not null and c->'surgeAmps'<>'null'::jsonb and jsonb_typeof(c->'surgeAmps')<>'number') or exists(
   select 1 from unnest(array['voltage','amps','outlets']) k
   where jsonb_typeof(c->k) is distinct from 'number' or
    not coalesce((c->>k) ~ '^[0-9]+([.][0-9]+)?$',false) or
    case when (c->>k) ~ '^[0-9]+([.][0-9]+)?$' then (c->>k)::numeric<=0 else true end
  )
 ) end;
$$;
alter table public.rental_generator_profiles add constraint valid_generator_circuit_specs
 check(public.valid_generator_circuits(circuits));
commit;
