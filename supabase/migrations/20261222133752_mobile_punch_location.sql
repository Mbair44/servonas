-- Foreground punch location is retained only when the business requires it.
alter function public.timekeeping_clock_in(uuid,timestamptz,uuid,text) rename to timekeeping_clock_in_internal;
alter function public.timekeeping_clock_out(uuid,timestamptz,uuid,text) rename to timekeeping_clock_out_internal;
revoke all on function public.timekeeping_clock_in_internal(uuid,timestamptz,uuid,text),
 public.timekeeping_clock_out_internal(uuid,timestamptz,uuid,text) from public, anon, authenticated;

create function public.timekeeping_punch_with_location(
 p_business_id uuid,p_occurred_at timestamptz,p_client_request_id uuid,
 p_kind text,p_source text,p_location jsonb
) returns uuid language plpgsql security definer set search_path=public,pg_catalog as $$
declare v_employee uuid; v_shift uuid; v_required boolean; v_event text;
 v_lat numeric; v_lon numeric; v_accuracy numeric; v_timestamp timestamptz; v_location jsonb;
begin
 if auth.uid() is null or (not exists(select 1 from public.business_members
   where business_id=p_business_id and user_id=auth.uid()) and not exists(
   select 1 from public.businesses where id=p_business_id and owner_user_id=auth.uid())) then
   raise exception 'Workspace access required' using errcode='42501';
 end if;
 if p_kind is null or p_kind not in ('in','out') or p_source is null or p_source not in ('web','mobile') or p_client_request_id is null then
   raise exception 'Invalid punch request' using errcode='22023';
 end if;
 v_employee:=public.timekeeping_employee(p_business_id);
 v_event:=case when p_kind='in' then 'clock_in' else 'clock_out' end;
 perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||v_employee::text,0));
 select shift_id into v_shift from public.time_punch_events where business_id=p_business_id
   and employee_id=v_employee and client_request_id=p_client_request_id and event_type=v_event;
 if v_shift is not null then return v_shift; end if;
 select capture_punch_location into v_required from public.business_timekeeping_settings where business_id=p_business_id;
 if v_required then
   if p_location is null or jsonb_typeof(p_location) is distinct from 'object'
     or jsonb_typeof(p_location->'latitude') is distinct from 'number'
     or jsonb_typeof(p_location->'longitude') is distinct from 'number'
     or jsonb_typeof(p_location->'accuracy') is distinct from 'number'
     or jsonb_typeof(p_location->'timestamp') is distinct from 'string' then
     raise exception 'Current location is required for this punch' using errcode='22023';
   end if;
   begin
     v_lat:=(p_location->>'latitude')::numeric; v_lon:=(p_location->>'longitude')::numeric;
     v_accuracy:=(p_location->>'accuracy')::numeric; v_timestamp:=(p_location->>'timestamp')::timestamptz;
   exception when others then raise exception 'Invalid location' using errcode='22023'; end;
   if v_lat not between -90 and 90 or v_lon not between -180 and 180 or v_accuracy<0
     or not isfinite(v_timestamp) or v_timestamp < now()-interval '5 minutes'
     or v_timestamp > now()+interval '1 minute' then
     raise exception 'Location is invalid or stale. Retry with a current location.' using errcode='22023';
   end if;
   v_location:=jsonb_build_object('latitude',v_lat,'longitude',v_lon,'accuracy',v_accuracy,'timestamp',v_timestamp);
 end if;
 if p_kind='in' then
   v_shift:=public.timekeeping_clock_in_internal(p_business_id,p_occurred_at,p_client_request_id,p_source);
 else
   v_shift:=public.timekeeping_clock_out_internal(p_business_id,p_occurred_at,p_client_request_id,p_source);
 end if;
 if v_location is not null then
   update public.time_punch_events set location=v_location where business_id=p_business_id
     and employee_id=v_employee and client_request_id=p_client_request_id and event_type=v_event;
 end if;
 return v_shift;
end $$;
-- Keep existing callers on the same canonical path and enforce the location policy.
create function public.timekeeping_clock_in(p_business_id uuid,p_occurred_at timestamptz,p_client_request_id uuid,p_source text default 'web')
returns uuid language sql security definer set search_path=public,pg_catalog as $$
 select public.timekeeping_punch_with_location(p_business_id,p_occurred_at,p_client_request_id,'in',p_source,null)
$$;
create function public.timekeeping_clock_out(p_business_id uuid,p_occurred_at timestamptz,p_client_request_id uuid,p_source text default 'web')
returns uuid language sql security definer set search_path=public,pg_catalog as $$
 select public.timekeeping_punch_with_location(p_business_id,p_occurred_at,p_client_request_id,'out',p_source,null)
$$;
revoke all on function public.timekeeping_punch_with_location(uuid,timestamptz,uuid,text,text,jsonb),
 public.timekeeping_clock_in(uuid,timestamptz,uuid,text),public.timekeeping_clock_out(uuid,timestamptz,uuid,text) from public, anon;
grant execute on function public.timekeeping_punch_with_location(uuid,timestamptz,uuid,text,text,jsonb),
 public.timekeeping_clock_in(uuid,timestamptz,uuid,text),public.timekeeping_clock_out(uuid,timestamptz,uuid,text) to authenticated;
create function public.timekeeping_location_required(p_business_id uuid)
returns boolean language plpgsql security definer set search_path=public,pg_catalog as $$
declare v_required boolean;
begin
 if auth.uid() is null or (not exists(select 1 from public.business_members
   where business_id=p_business_id and user_id=auth.uid()) and not exists(
   select 1 from public.businesses where id=p_business_id and owner_user_id=auth.uid())) then
   raise exception 'Workspace access required' using errcode='42501';
 end if;
 perform public.timekeeping_employee(p_business_id);
 select capture_punch_location into v_required from public.business_timekeeping_settings where business_id=p_business_id;
 return coalesce(v_required,false);
end $$;
revoke all on function public.timekeeping_location_required(uuid) from public, anon;
grant execute on function public.timekeeping_location_required(uuid) to authenticated;
