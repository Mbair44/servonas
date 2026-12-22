begin;

-- Serialize registration and handoff for a token, including across tenants.
create or replace function public.register_mobile_device(p_business_id uuid,p_expo_push_token text,p_installation_id text default null)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid; v_installation text:=nullif(btrim(p_installation_id),'');
begin
 if auth.uid() is null or not public.is_business_member(p_business_id) then
  raise exception 'Permission denied' using errcode='42501';
 end if;
 if p_expo_push_token is null or p_expo_push_token !~ '^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$' or length(p_expo_push_token)>4096 then
  raise exception 'Invalid device token' using errcode='22023';
 end if;
 if v_installation is not null then
  perform pg_advisory_xact_lock(hashtextextended('mobile-installation:'||v_installation,0));
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_expo_push_token,0));
 if v_installation is not null and exists(select 1 from public.mobile_device_registrations
  where installation_id=v_installation and user_id<>auth.uid() and is_active) then
  raise exception 'Installation belongs to another account' using errcode='42501';
 end if;
 if exists(select 1 from public.mobile_device_registrations where expo_push_token=p_expo_push_token and user_id<>auth.uid()) and
    (exists(select 1 from public.mobile_device_registrations where expo_push_token=p_expo_push_token and user_id<>auth.uid() and is_active)
     or not exists(select 1 from public.mobile_device_registrations where expo_push_token=p_expo_push_token and user_id=auth.uid() and is_active)) then
  raise exception 'Device token belongs to another account' using errcode='42501';
 end if;
 if v_installation is not null then
  update public.mobile_device_registrations set is_active=false,deactivated_at=now(),updated_at=now()
   where business_id=p_business_id and user_id=auth.uid() and installation_id=v_installation and expo_push_token<>p_expo_push_token and is_active;
 end if;
 insert into public.mobile_device_registrations(business_id,user_id,expo_push_token,installation_id,is_active,updated_at,deactivated_at)
 values(p_business_id,auth.uid(),p_expo_push_token,v_installation,true,now(),null)
 on conflict(business_id,user_id,expo_push_token) do update set installation_id=coalesce(excluded.installation_id,mobile_device_registrations.installation_id),is_active=true,updated_at=now(),deactivated_at=null
 returning id into v_id;
 return v_id;
end;$$;

-- Explicit user-initiated handoff requires possession of the same installation
-- identifier previously stored in SecureStore and the matching Expo token.
-- Unidentified legacy registrations cannot be transferred automatically.
create function public.handoff_mobile_device(p_business_id uuid,p_expo_push_token text,p_installation_id text,p_revoke_only boolean default false)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid; v_installation text:=nullif(btrim(p_installation_id),'');
begin
 if auth.uid() is null or not public.is_business_member(p_business_id) or
    v_installation is null or v_installation !~ '^[A-Za-z0-9_-]{16,128}$' then
  raise exception 'Permission denied' using errcode='42501';
 end if;
 if p_expo_push_token is null or p_expo_push_token !~ '^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]+\]$' or length(p_expo_push_token)>4096 then
  raise exception 'Invalid device token' using errcode='22023';
 end if;
 if v_installation is not null then
  perform pg_advisory_xact_lock(hashtextextended('mobile-installation:'||v_installation,0));
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_expo_push_token,0));
 if exists(select 1 from public.mobile_device_registrations where expo_push_token=p_expo_push_token
   and (installation_id is null or installation_id<>v_installation)) then
  raise exception 'Device ownership cannot be verified' using errcode='42501';
 end if;
 update public.mobile_device_registrations set is_active=false,deactivated_at=now(),updated_at=now()
  where (expo_push_token=p_expo_push_token or installation_id=v_installation) and user_id<>auth.uid() and is_active;
 if p_revoke_only then return null; end if;
 -- This also deactivates replaced tokens for this installation in this workspace.
 update public.mobile_device_registrations set is_active=false,deactivated_at=now(),updated_at=now()
  where business_id=p_business_id and user_id=auth.uid() and installation_id=v_installation
    and expo_push_token<>p_expo_push_token and is_active;
 insert into public.mobile_device_registrations(business_id,user_id,expo_push_token,installation_id,is_active,updated_at,deactivated_at)
 values(p_business_id,auth.uid(),p_expo_push_token,v_installation,true,now(),null)
 on conflict(business_id,user_id,expo_push_token) do update set installation_id=excluded.installation_id,is_active=true,updated_at=now(),deactivated_at=null
 returning id into v_id;
 return v_id;
end;$$;
revoke all on function public.register_mobile_device(uuid,text,text),public.handoff_mobile_device(uuid,text,text,boolean) from public,anon;
grant execute on function public.register_mobile_device(uuid,text,text),public.handoff_mobile_device(uuid,text,text,boolean) to authenticated;

commit;
