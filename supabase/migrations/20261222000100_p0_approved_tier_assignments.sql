begin;

-- Keep the database write gates aligned with the application catalog. Historical
-- rows remain readable after downgrade. No entitlement records are changed.
create function public.p0_feature_allowed(p_business_id uuid,p_feature text)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(case
  when p.plan in ('pilot','starter','growth','scale') and p_feature=any(array['team_management','employee_invitations','mobile_app','csv_inventory_import','csv_customer_import']) then true
  when p.plan='pilot' then p_feature=any(array['customer_migration','timekeeping','advanced_team_permissions','marketing_integrations','advanced_marketing_analytics','ai_assisted_imports','ai_assistant'])
  when p.plan in ('growth','scale') and p_feature=any(array['timekeeping','marketing_integrations','ai_assisted_imports','ai_assistant']) then true
  when p.plan='scale' and p_feature=any(array['advanced_team_permissions','advanced_marketing_analytics']) then true
  else false end,false)
 from (select public.p0_effective_entitlement_plan(p_business_id) as plan) p
$$;
revoke all on function public.p0_feature_allowed(uuid,text) from public,anon,authenticated;
grant execute on function public.p0_feature_allowed(uuid,text) to service_role;

create function public.p0_guard_feature_write() returns trigger
language plpgsql security definer set search_path='' as $$
declare feature text:=tg_argv[0];
begin
 -- Disabling a connection or timekeeping must remain possible after downgrade.
 if tg_op='UPDATE' and to_jsonb(new)->>'status' in ('disconnected','not_connected') then return new; end if;
 if tg_op in ('INSERT','UPDATE') and tg_table_name='business_timekeeping_settings'
    and to_jsonb(new)->>'enabled'='false' then return new; end if;
 if not public.p0_feature_allowed(new.business_id,feature) then
  raise exception 'Feature access is unavailable' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function public.p0_guard_feature_write() from public,anon,authenticated;

create trigger p0_timekeeping_settings before insert or update on public.business_timekeeping_settings
 for each row execute function public.p0_guard_feature_write('timekeeping');
create trigger p0_time_shifts before insert or update on public.time_shifts
 for each row execute function public.p0_guard_feature_write('timekeeping');
create trigger p0_time_breaks before insert or update on public.time_breaks
 for each row execute function public.p0_guard_feature_write('timekeeping');
create trigger p0_time_punch_events before insert on public.time_punch_events
 for each row execute function public.p0_guard_feature_write('timekeeping');
create trigger p0_time_corrections before insert or update on public.time_correction_requests
 for each row execute function public.p0_guard_feature_write('timekeeping');

create function public.p0_guard_custom_workforce_role() returns trigger
language plpgsql security definer set search_path='' as $$
declare custom_role boolean;
begin
 if tg_table_name='workforce_roles' then
  if tg_op='UPDATE' and new.is_system_default is distinct from old.is_system_default then
   raise exception 'System role classification is immutable' using errcode='42501';
  end if;
  if tg_op='INSERT' and new.is_system_default and auth.role() in ('anon','authenticated') and pg_trigger_depth()=1 then
   raise exception 'System roles cannot be created by clients' using errcode='42501';
  end if;
  custom_role:=not new.is_system_default;
 else
  select not r.is_system_default into custom_role from public.workforce_roles r
   where r.id=new.workforce_role_id and r.business_id=new.business_id;
 end if;
 if custom_role and not public.p0_feature_allowed(new.business_id,'advanced_team_permissions') then
  raise exception 'Custom roles require Scale' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function public.p0_guard_custom_workforce_role() from public,anon,authenticated;
create trigger p0_custom_workforce_roles before insert or update on public.workforce_roles
 for each row execute function public.p0_guard_custom_workforce_role();
create trigger p0_custom_workforce_assignments before insert or update on public.employee_role_assignments
 for each row when (new.is_active) execute function public.p0_guard_custom_workforce_role();

create function public.p0_guard_customer_import_format() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.file_extension='csv' and new.source_type='spreadsheet' then
  if not public.p0_feature_allowed(new.business_id,'csv_customer_import') then
   raise exception 'CSV import access is unavailable' using errcode='42501';
  end if;
 elsif not public.p0_feature_allowed(new.business_id,'customer_migration') then
  raise exception 'This import format requires existing migration access' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function public.p0_guard_customer_import_format() from public,anon,authenticated;
create trigger p0_customer_import_format before insert on public.customer_imports
 for each row execute function public.p0_guard_customer_import_format();

create trigger p0_google_ads_connection before insert or update on public.business_google_ads_connections
 for each row execute function public.p0_guard_feature_write('marketing_integrations');
create trigger p0_ad_platform_connection before insert or update on public.business_ad_platform_connections
 for each row execute function public.p0_guard_feature_write('marketing_integrations');

-- Operational safety budget, configured by the server operator. This is not a
-- commercial allowance. No provider request is permitted without a configured cap.
create table public.p0_assistant_daily_requests(
 business_id uuid not null references public.businesses(id) on delete cascade,
 request_day date not null, request_count integer not null check(request_count>0),
 primary key(business_id,request_day)
);
alter table public.p0_assistant_daily_requests enable row level security;
revoke all on public.p0_assistant_daily_requests from public,anon,authenticated;
create function public.p0_reserve_assistant_request(p_business_id uuid,p_daily_cap integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if p_daily_cap is null or p_daily_cap<1 or p_daily_cap>100000 or
    not public.p0_feature_allowed(p_business_id,'ai_assistant') or
    not exists(select 1 from public.business_ai_assistant_access where business_id=p_business_id and enabled)
 then return false; end if;
 insert into public.p0_assistant_daily_requests(business_id,request_day,request_count)
 values(p_business_id,(now() at time zone 'UTC')::date,1)
 on conflict(business_id,request_day) do update
 set request_count=public.p0_assistant_daily_requests.request_count+1
 where public.p0_assistant_daily_requests.request_count<p_daily_cap
 returning request_count into n;
 return n is not null;
end $$;
revoke all on function public.p0_reserve_assistant_request(uuid,integer) from public,anon,authenticated;
grant execute on function public.p0_reserve_assistant_request(uuid,integer) to service_role;
commit;
