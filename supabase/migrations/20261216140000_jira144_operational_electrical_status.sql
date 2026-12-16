begin;
-- Future accepted changes only. No historical snapshot backfill.
create or replace function public.refresh_booking_electrical_snapshot(p_business uuid,p_booking uuid,p_source text)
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
 -- A customer unsure about power needs review even with complete device specs.
 -- Generator coverage requires an explicit approval of the current snapshot.
 s:=jsonb_set(s,'{officeReview}',to_jsonb(
   coalesce(review,false) or coalesce(s->>'customerAnswer'='unsure',false) or
   (g.catalog_id is not null and not (assessment='sufficient' and s ? 'approval'))
 ),true);
 if s is not distinct from b.electrical_snapshot then return; end if;
 insert into public.booking_electrical_snapshot_history(business_id,booking_id,source,previous_snapshot,accepted_snapshot)
 values(p_business,p_booking,p_source,b.electrical_snapshot,s);
 update public.bookings set electrical_snapshot=s where business_id=p_business and id=p_booking;
end $$;

create or replace function public.refresh_pending_electrical_reminders() returns trigger
language plpgsql security definer set search_path=public as $$
declare s jsonb; instruction text; business_name text; rental_day text; item_names text;
begin
 if new.job_id is null or new.electrical_snapshot is null or
  (new.electrical_snapshot is not distinct from old.electrical_snapshot and
   new.rental_starts_at is not distinct from old.rental_starts_at and
   new.rental_ends_at is not distinct from old.rental_ends_at) then return new; end if;
 s:=new.electrical_snapshot;
 if s->>'state'='nonpowered' or
  (s->>'generatorSelected'='true' and s->>'assessment'='sufficient' and s ? 'approval'
   and coalesce(s->>'officeReview','false')<>'true' and coalesce(s->>'customerAnswer','')<>'unsure') then instruction:='';
 elsif s->>'generatorSelected'='true' or s->>'customerAnswer'='generator_request' then
 instruction:='Our office will confirm electrical requirements and generator coverage before your event.';
 elsif s->>'customerAnswer'='unsure' or s->>'officeReview'='true' or s->>'state'='unknown' or
  exists(select 1 from jsonb_array_elements(s->'items') i where i->>'state'='unknown')
 then instruction:='Our office will confirm electrical requirements before your event.';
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

revoke all on function public.refresh_booking_electrical_snapshot(uuid,uuid,text),
 public.refresh_pending_electrical_reminders() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
