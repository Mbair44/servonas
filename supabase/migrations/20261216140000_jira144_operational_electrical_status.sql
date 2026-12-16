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
 where a.business_id=p_business and (a.booking_id=p_booking or (a.booking_id is null and b.job_id is not null and a.job_id=b.job_id)) and c.is_power_generator order by a.id limit 1;
 if found and (select count(*) from public.job_addons a join public.job_addon_catalog c on c.id=a.catalog_id
   and c.business_id=a.business_id where a.business_id=p_business and (a.booking_id=p_booking or (a.booking_id is null and b.job_id is not null and a.job_id=b.job_id)) and c.is_power_generator)=1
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
    where d->>'voltage' is null or d->>'amps' is null or d->>'runningWatts' is null or d->>'startingWatts' is null or d->>'startingAmps' is null)) )),false)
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
 update public.bookings set electrical_snapshot=s,
  generator_coverage_confirmed=coalesce(s->>'assessment'='sufficient' and s ? 'approval'
   and s->>'generatorSelected'='true' and s->>'officeReview'='false',false)
 where business_id=p_business and id=p_booking;
end $$;

-- Keep the legacy flag aligned for all trusted snapshot writers, including
-- approval and invalidation. No existing bookings are rewritten.
create function public.sync_electrical_coverage_flag() returns trigger
language plpgsql set search_path=pg_catalog,public as $$
begin
 new.generator_coverage_confirmed:=coalesce(
  new.electrical_snapshot->>'generatorSelected'='true'
  and new.electrical_snapshot->>'assessment'='sufficient'
  and new.electrical_snapshot ? 'approval'
  and new.electrical_snapshot->>'officeReview'='false',false);
 return new;
end $$;
create trigger sync_electrical_coverage_flag before update of electrical_snapshot on public.bookings
 for each row execute function public.sync_electrical_coverage_flag();

-- Both sides of an update can refer to different bookings or catalogs.
-- Job-only add-ons resolve through the tenant's booking. Inventory enforcement
-- remains exclusively owned by the existing ledger triggers.
create or replace function public.refresh_generator_electrical() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare old_row jsonb; new_row jsonb; target record;
begin
 if tg_op<>'INSERT' then old_row:=to_jsonb(old); end if;
 if tg_op<>'DELETE' then new_row:=to_jsonb(new); end if;
 if tg_op='UPDATE' and
  (old_row->>'booking_id',old_row->>'job_id',old_row->>'business_id',old_row->>'catalog_id',old_row->>'quantity')
  is not distinct from
  (new_row->>'booking_id',new_row->>'job_id',new_row->>'business_id',new_row->>'catalog_id',new_row->>'quantity')
 then return null; end if;
 for target in
  select distinct b.id,b.business_id from public.bookings b
  where b.status in ('paid','confirmed') and b.electrical_snapshot is not null and (
   (b.business_id=(old_row->>'business_id')::uuid and
    (b.id=(old_row->>'booking_id')::uuid or
     (old_row->>'booking_id' is null and b.job_id=(old_row->>'job_id')::uuid)))
   or
   (b.business_id=(new_row->>'business_id')::uuid and
    (b.id=(new_row->>'booking_id')::uuid or
     (new_row->>'booking_id' is null and b.job_id=(new_row->>'job_id')::uuid)))
  ) and (
   exists(select 1 from public.job_addon_catalog c where c.business_id=b.business_id
    and c.is_power_generator and c.id in ((old_row->>'catalog_id')::uuid,(new_row->>'catalog_id')::uuid))
   or (tg_op in ('DELETE','UPDATE') and old_row->>'catalog_id' is not null and not exists(select 1 from public.job_addon_catalog c
    where c.id=(old_row->>'catalog_id')::uuid and c.business_id=b.business_id))
  ) order by b.business_id,b.id
 loop
  perform public.refresh_booking_electrical_snapshot(target.business_id,target.id,'generator_change:'||gen_random_uuid()::text);
 end loop;
 return null;
end $$;

-- Re-evaluate approved coverage when generator specifications change.
-- The ledger's mapping and classification guards remain authoritative.
create function public.refresh_generator_profile_electrical() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare previous_row jsonb; current_row jsonb; target record;
begin
 if tg_op<>'INSERT' then previous_row:=to_jsonb(old); end if;
 if tg_op<>'DELETE' then current_row:=to_jsonb(new); end if;
 if tg_op='UPDATE' and
  (previous_row->>'business_id',previous_row->>'catalog_id',previous_row->>'running_watts',
   previous_row->>'surge_watts',previous_row->>'voltage',previous_row->'circuits')
  is not distinct from
  (current_row->>'business_id',current_row->>'catalog_id',current_row->>'running_watts',
   current_row->>'surge_watts',current_row->>'voltage',current_row->'circuits')
 then return null; end if;
 for target in
  select distinct b.id,b.business_id from public.bookings b
  join public.job_addons a on a.business_id=b.business_id and
   (a.booking_id=b.id or (a.booking_id is null and b.job_id is not null and a.job_id=b.job_id))
  where b.status in ('paid','confirmed') and b.electrical_snapshot is not null and (
   (a.business_id=(previous_row->>'business_id')::uuid and a.catalog_id=(previous_row->>'catalog_id')::uuid)
   or (a.business_id=(current_row->>'business_id')::uuid and a.catalog_id=(current_row->>'catalog_id')::uuid))
  order by b.business_id,b.id
 loop
  perform public.refresh_booking_electrical_snapshot(target.business_id,target.id,'generator_profile:'||gen_random_uuid()::text);
 end loop;
 return null;
end $$;
create trigger refresh_generator_profile_electrical after insert or update or delete on public.rental_generator_profiles
 for each row execute function public.refresh_generator_profile_electrical();

-- Managed electrical text only. Other tenant-authored reminder content stays
-- intact. Sent or already-processing communications are never updated.
create function public.operational_electrical_reminder_instruction(s jsonb) returns text
language plpgsql immutable set search_path=pg_catalog,public as $$
declare instruction text;
begin
 if s is null or s->>'state'='nonpowered' then return ''; end if;
 if s->>'generatorSelected'='true' and s->>'assessment'='sufficient' and s ? 'approval'
  and coalesce(s->>'officeReview','false')<>'true' and coalesce(s->>'customerAnswer','')<>'unsure'
 then return ''; end if;
 if s->>'generatorSelected'='true' or s->>'customerAnswer'='generator_request'
 then return 'Our office will confirm electrical requirements and generator coverage before your event.'; end if;
 if s->>'customerAnswer'='unsure' or s->>'officeReview'='true' or s->>'state'='unknown'
  or exists(select 1 from jsonb_array_elements(coalesce(s->'items','[]'::jsonb)) i where i->>'state'='unknown')
 then return 'Our office will confirm electrical requirements before your event.'; end if;
 select string_agg(distinct i->>'customerInstructions',' ' order by i->>'customerInstructions') into instruction
 from jsonb_array_elements(coalesce(s->'items','[]'::jsonb)) i
 where i->>'state'='powered' and nullif(i->>'customerInstructions','') is not null;
 return coalesce(instruction,'Please confirm suitable electrical power with our office before your event.');
end $$;

create or replace function public.refresh_pending_electrical_reminders() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare previous_instruction text; next_instruction text;
begin
 if new.job_id is null or new.electrical_snapshot is null or
  (new.electrical_snapshot is not distinct from old.electrical_snapshot and
   new.rental_starts_at is not distinct from old.rental_starts_at and
   new.rental_ends_at is not distinct from old.rental_ends_at)
 then return new; end if;
 previous_instruction:=public.operational_electrical_reminder_instruction(old.electrical_snapshot);
 next_instruction:=public.operational_electrical_reminder_instruction(new.electrical_snapshot);
 if previous_instruction is not distinct from next_instruction then return new; end if;
 update public.job_communication_events e set message_body=
  case when nullif(previous_instruction,'') is not null and position(previous_instruction in coalesce(e.message_body,''))>0
   then replace(e.message_body,previous_instruction,coalesce(next_instruction,''))
   when nullif(next_instruction,'') is not null and position(next_instruction in coalesce(e.message_body,''))=0
   then concat_ws(' ',nullif(e.message_body,''),next_instruction)
   else e.message_body end
 from public.jobs j
 where j.id=e.job_id and j.id=new.job_id and j.business_id=new.business_id
  and e.template_key='reminder' and e.status='queued' and e.processing_started_at is null;
 return new;
end $$;

-- Approval remains available to authenticated tenant owners, admins and
-- managers through the existing role check. Explicitly remove anon grants.
create or replace function public.approve_booking_generator_coverage(p_business uuid,p_booking uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare s jsonb;
begin
 if auth.uid() is null or not coalesce(public.has_business_role(p_business,array['owner','admin','manager']),false)
 then raise exception 'Permission denied' using errcode='42501'; end if;
 select electrical_snapshot into s from public.bookings where id=p_booking and business_id=p_business for update;
 if s is null or s->>'assessment' is distinct from 'sufficient' or s->>'generatorSelected' is distinct from 'true'
  or s->>'state' is distinct from 'powered' or s->>'customerAnswer'='unsure'
  or exists(select 1 from jsonb_array_elements(coalesce(s->'items','[]'::jsonb)) i
   where i->>'state'='unknown' or (i->>'state'='powered' and
    (jsonb_array_length(coalesce(i->'devices','[]'::jsonb))=0 or exists(
      select 1 from jsonb_array_elements(coalesce(i->'devices','[]'::jsonb)) d
      where d->>'voltage' is null or d->>'amps' is null or d->>'runningWatts' is null
       or d->>'startingWatts' is null or d->>'startingAmps' is null))))
 then raise exception 'Verified sufficient generator coverage is required'; end if;
 update public.bookings set generator_coverage_confirmed=true,
 electrical_snapshot=jsonb_set(jsonb_set(s,'{officeReview}','false'::jsonb,true),
  '{approval}',jsonb_build_object('userId',auth.uid(),'at',now()),true)
 where id=p_booking and business_id=p_business;
end $$;

revoke all on function public.refresh_booking_electrical_snapshot(uuid,uuid,text),
 public.refresh_pending_electrical_reminders(),public.refresh_generator_electrical(),
 public.sync_electrical_coverage_flag(),public.refresh_generator_profile_electrical(),
 public.operational_electrical_reminder_instruction(jsonb)
 from public,anon,authenticated;
revoke all on function public.approve_booking_generator_coverage(uuid,uuid) from public,anon;
grant execute on function public.approve_booking_generator_coverage(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
