begin;
create table public.booking_electrical_snapshot_history (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 booking_id uuid not null references public.bookings(id) on delete cascade,
 source text not null,
 previous_snapshot jsonb,
 accepted_snapshot jsonb not null,
 created_at timestamptz not null default now(),
 unique(business_id,booking_id,source)
);
alter table public.booking_electrical_snapshot_history enable row level security;
create policy electrical_history_staff_read on public.booking_electrical_snapshot_history for select to authenticated
 using(public.has_business_role(business_id,array['owner','admin','manager']));
revoke all on public.booking_electrical_snapshot_history from public,anon,authenticated;
grant select on public.booking_electrical_snapshot_history to authenticated;

-- Reconstruct from the accepted booking lines. Unknown specifications always
-- retain office review. A single circuit can be proven conservatively here.
create function public.refresh_booking_electrical_snapshot(p_business uuid,p_booking uuid,p_source text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare b public.bookings%rowtype; items jsonb; s jsonb; state text; devices bigint;
 g record; spec jsonb; assessment text:='unknown'; complete boolean; review boolean;
 run_w numeric; start_w numeric; amps numeric; start_amps numeric; device_count numeric;
 circuit jsonb; voltage numeric; qty integer; mismatch boolean;
begin
 select * into strict b from public.bookings where business_id=p_business and id=p_booking for update;
 if exists(select 1 from public.booking_electrical_snapshot_history where business_id=p_business and booking_id=p_booking and source=p_source)
 then return; end if;
 with equipment as (
  select inventory_item_id id,sum(quantity)::integer quantity from public.booking_items
  where booking_id=p_booking and status in ('confirmed','paid','pending_payment') group by inventory_item_id
 ), resolved as (
  select e.id,e.quantity,i.name,coalesce(p.state,case when i.power_outlets_required is null then 'unknown'
    when i.power_outlets_required=0 then 'nonpowered' else 'powered' end) state,
    p.devices,p.customer_instructions,p.internal_instructions,i.power_instructions
  from equipment e join public.inventory_items i on i.id=e.id and i.business_id=p_business
  left join public.rental_power_profiles p on p.inventory_item_id=e.id and p.business_id=p_business
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',resolved.id,'name',resolved.name,'quantity',resolved.quantity,'state',resolved.state,
  'devices',case when resolved.state='powered' then coalesce(resolved.devices,'[]'::jsonb) else '[]'::jsonb end,
  'customerInstructions',case when resolved.state='powered' then coalesce(customer_instructions,power_instructions) end,
  'internalInstructions',internal_instructions) order by resolved.id),'[]'::jsonb)
 into items from resolved;
 select case when exists(select 1 from jsonb_array_elements(items) i where i->>'state'='powered') then 'powered'
  when exists(select 1 from jsonb_array_elements(items) i where i->>'state'='unknown') then 'unknown' else 'nonpowered' end,
 coalesce(sum((i->>'quantity')::bigint*(d->>'count')::bigint),0)
 into state,devices from jsonb_array_elements(items) i left join lateral jsonb_array_elements(i->'devices') d on true;
 select a.catalog_id,a.quantity,p.running_watts,p.surge_watts,p.voltage,p.circuits into g
 from public.job_addons a join public.job_addon_catalog c on c.id=a.catalog_id and c.business_id=a.business_id
 left join public.rental_generator_profiles p on p.catalog_id=c.id and p.business_id=c.business_id
 where a.business_id=p_business and a.booking_id=p_booking and c.is_power_generator order by a.id limit 1;
 if found and (select count(*) from public.job_addons a join public.job_addon_catalog c on c.id=a.catalog_id
   and c.business_id=a.business_id where a.business_id=p_business and a.booking_id=p_booking and c.is_power_generator)=1
  and state='powered' and g.running_watts is not null and g.surge_watts is not null
  and g.voltage is not null and jsonb_array_length(coalesce(g.circuits,'[]'::jsonb))=1 then
  circuit:=g.circuits->0; qty:=g.quantity; voltage:=g.voltage;
  select coalesce(bool_and(i->>'state'<>'unknown' and (i->>'state'<>'powered' or jsonb_array_length(i->'devices')>0)),false)
   into complete from jsonb_array_elements(items) i;
  select coalesce(bool_and(d->>'voltage' is not null and d->>'amps' is not null and d->>'startingAmps' is not null
    and d->>'runningWatts' is not null and d->>'startingWatts' is not null),false),
   sum((i->>'quantity')::numeric*(d->>'count')::numeric*(d->>'runningWatts')::numeric),
   sum((i->>'quantity')::numeric*(d->>'count')::numeric*(d->>'startingWatts')::numeric),
   sum((i->>'quantity')::numeric*(d->>'count')::numeric*(d->>'amps')::numeric),
   sum((i->>'quantity')::numeric*(d->>'count')::numeric*(d->>'startingAmps')::numeric),
   sum((i->>'quantity')::numeric*(d->>'count')::numeric),
   bool_or((d->>'voltage')::numeric<>voltage)
  into mismatch,run_w,start_w,amps,start_amps,device_count,review
  from jsonb_array_elements(items) i cross join lateral jsonb_array_elements(i->'devices') d;
  if complete and mismatch and circuit->>'surgeAmps' is not null and circuit->>'amps' is not null
    and circuit->>'outlets' is not null and circuit->>'voltage' is not null then
   if review or (circuit->>'voltage')::numeric<>voltage or run_w>g.running_watts*qty
    or start_w>g.surge_watts*qty or device_count>(circuit->>'outlets')::numeric*qty
    or amps>(circuit->>'amps')::numeric*qty or start_amps>(circuit->>'surgeAmps')::numeric*qty then
    assessment:='insufficient';
   elsif qty=1 or device_count<=qty then
    -- Each generator can serve one device when several units are selected.
    if qty=1 or not exists(select 1 from jsonb_array_elements(items) i cross join lateral jsonb_array_elements(i->'devices') d
      where (d->>'runningWatts')::numeric>least(g.running_watts,(circuit->>'voltage')::numeric*(circuit->>'amps')::numeric)
       or (d->>'startingWatts')::numeric>least(g.surge_watts,(circuit->>'voltage')::numeric*(circuit->>'surgeAmps')::numeric)
       or (d->>'amps')::numeric>(circuit->>'amps')::numeric or (d->>'startingAmps')::numeric>(circuit->>'surgeAmps')::numeric)
    then assessment:='sufficient'; end if;
   end if;
  end if;
 end if;
 select coalesce(bool_or(i->>'state'='unknown' or (i->>'state'='powered' and
   (jsonb_array_length(i->'devices')=0 or exists(select 1 from jsonb_array_elements(i->'devices') d
    where d->>'voltage' is null or d->>'amps' is null or d->>'runningWatts' is null or d->>'startingWatts' is null)) )),false)
 into review from jsonb_array_elements(items) i;
 s:=jsonb_build_object('items',items,'state',state,'deviceCount',devices,'assessment',assessment,
  'generatorSelected',g.catalog_id is not null,'customerAnswer',case when state<>'nonpowered' then
   case when p_source like 'power_change:%' then b.power_selection else coalesce(b.power_selection,b.electrical_snapshot->>'customerAnswer') end end,
  'officeReview',review or g.catalog_id is not null);
 if g.catalog_id is not null then
  spec:=jsonb_build_object('running_watts',g.running_watts,'surge_watts',g.surge_watts,'voltage',g.voltage,'circuits',g.circuits);
  s:=s||jsonb_build_object('generator',jsonb_build_object('catalogId',g.catalog_id,'quantity',g.quantity,'specifications',spec));
 end if;
 if (b.electrical_snapshot-'approval'-'officeReview') is not distinct from (s-'approval'-'officeReview')
  and b.electrical_snapshot ? 'approval' then
  s:=s||jsonb_build_object('approval',b.electrical_snapshot->'approval','officeReview',review);
 end if;
 if s is not distinct from b.electrical_snapshot then return; end if;
 insert into public.booking_electrical_snapshot_history(business_id,booking_id,source,previous_snapshot,accepted_snapshot)
 values(p_business,p_booking,p_source,b.electrical_snapshot,s);
 update public.bookings set electrical_snapshot=s where business_id=p_business and id=p_booking;
end $$;
create function public.refresh_accepted_amendment_electrical() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if (tg_table_name='booking_amendments' and new.status='applied')
  or (tg_table_name='booking_amendment_revisions' and new.status='committed') then
  if old.status is distinct from new.status then
   perform public.refresh_booking_electrical_snapshot(new.business_id,new.booking_id,tg_table_name||':'||new.id::text);
  end if;
 end if;
 return new;
end $$;
create trigger accepted_amendment_electrical after update of status on public.booking_amendments
 for each row execute function public.refresh_accepted_amendment_electrical();
create trigger committed_revision_electrical after update of status on public.booking_amendment_revisions
 for each row execute function public.refresh_accepted_amendment_electrical();
create function public.refresh_rescheduled_electrical() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.status in ('paid','confirmed') and new.electrical_snapshot is not null and
  (new.rental_starts_at is distinct from old.rental_starts_at or new.rental_ends_at is distinct from old.rental_ends_at
   or new.power_selection is distinct from old.power_selection) then
  perform public.refresh_booking_electrical_snapshot(new.business_id,new.id,case when new.power_selection is distinct from old.power_selection then 'power_change:' else 'booking_change:' end||gen_random_uuid()::text);
 end if;
 return new;
end $$;
create trigger rescheduled_electrical after update of rental_starts_at,rental_ends_at,power_selection on public.bookings
 for each row execute function public.refresh_rescheduled_electrical();
-- Existing authorized add-on writes can change generator coverage independently
-- of a staged equipment amendment.
create function public.refresh_generator_electrical() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare bid uuid; tenant uuid; catalog uuid;
begin
 if tg_op='DELETE' then bid:=old.booking_id; tenant:=old.business_id; catalog:=old.catalog_id;
 else bid:=new.booking_id; tenant:=new.business_id; catalog:=new.catalog_id; end if;
 if bid is not null and exists(select 1 from public.job_addon_catalog where id=catalog and business_id=tenant and is_power_generator)
  and exists(select 1 from public.bookings where id=bid and business_id=tenant and electrical_snapshot is not null and status in ('paid','confirmed'))
 then perform public.refresh_booking_electrical_snapshot(tenant,bid,'generator_change:'||gen_random_uuid()::text); end if;
 return null;
end $$;
create trigger generator_electrical_refresh after insert or update or delete on public.job_addons
 for each row execute function public.refresh_generator_electrical();
revoke all on function public.refresh_generator_electrical() from public,anon,authenticated;
revoke all on function public.refresh_booking_electrical_snapshot(uuid,uuid,text),public.refresh_accepted_amendment_electrical(),
 public.refresh_rescheduled_electrical() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
