-- Local proposal for review. Apply only through an approved migration release.
begin;
create table public.mobile_dashboard_preferences (
  user_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  schema_version integer not null default 1 check (schema_version = 1),
  layout jsonb not null,
  revision bigint not null default 1 check (revision > 0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, business_id)
);
alter table public.mobile_dashboard_preferences owner to postgres;
alter table public.mobile_dashboard_preferences enable row level security;
-- No table privileges or policies for clients. All access goes through the RPCs.
revoke all on public.mobile_dashboard_preferences from public, anon, authenticated;

create function public.jira173_dashboard_role(p_business_id uuid)
returns text language plpgsql stable security definer
set search_path = pg_catalog, public, pg_temp as $$
declare v_role text;
begin
  if auth.uid() is null then
    raise exception 'Permission denied' using errcode = '42501';
  end if;
  v_role := public.booking_notification_workspace_role(p_business_id, auth.uid());
  if (v_role in ('owner','admin','manager')) is not true then
    raise exception 'Permission denied' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

create function public.jira173_dashboard_layout_valid(p_layout jsonb, p_financial boolean)
returns boolean language plpgsql immutable
set search_path = pg_catalog, public, pg_temp as $$
declare item jsonb; ids text[] := array[]::text[]; id text;
begin
  if jsonb_typeof(p_layout) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_layout) <> 5 then return false; end if;
  for item in select value from jsonb_array_elements(p_layout) loop
    if jsonb_typeof(item) is distinct from 'object' then return false; end if;
    if (select count(*) from jsonb_object_keys(item)) <> 2
       or jsonb_typeof(item->'id') is distinct from 'string'
       or jsonb_typeof(item->'visible') is distinct from 'boolean' then return false; end if;
    id := item->>'id';
    if not (id = any(array['operations','attention','upcoming','workforce','financial']))
       or id = any(ids) or (id = 'financial' and not p_financial) then return false; end if;
    ids := array_append(ids,id);
  end loop;
  return true;
end;
$$;

alter table public.mobile_dashboard_preferences
  add constraint mobile_dashboard_preferences_layout_valid
  check (public.jira173_dashboard_layout_valid(layout,true));

-- The persisted registry includes all five IDs. The response removes restricted IDs.
create function public.jira173_dashboard_effective(p_layout jsonb, p_financial boolean)
returns jsonb language sql immutable
set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(jsonb_agg(value order by ordinality), '[]'::jsonb)
  from jsonb_array_elements(p_layout) with ordinality
  where p_financial or value->>'id' <> 'financial'
$$;

create function public.get_mobile_dashboard_preferences(p_business_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public, pg_temp as $$
declare v_role text; v_row public.mobile_dashboard_preferences%rowtype; v_layout jsonb;
begin
  v_role := public.jira173_dashboard_role(p_business_id);
  select * into v_row from public.mobile_dashboard_preferences
    where user_id = auth.uid() and business_id = p_business_id;
  v_layout := coalesce(v_row.layout, '[{"id":"operations","visible":true},{"id":"attention","visible":true},{"id":"upcoming","visible":true},{"id":"workforce","visible":false},{"id":"financial","visible":false}]'::jsonb);
  return jsonb_build_object('schemaVersion',1,'status','ok','layout',public.jira173_dashboard_effective(v_layout,v_role in ('owner','admin')),
    'revision',v_row.revision,'updatedAt',v_row.updated_at);
end;
$$;

create function public.save_mobile_dashboard_preferences(p_business_id uuid, p_layout jsonb, p_expected_revision bigint)
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog, public, pg_temp as $$
declare v_role text; v_row public.mobile_dashboard_preferences%rowtype; v_layout jsonb; v_written boolean;
begin
  v_role := public.jira173_dashboard_role(p_business_id);
  -- Managers submit only their four eligible widgets. Add the hidden financial
  -- entry server-side so a later role change cannot inherit a forged setting.
  if v_role = 'manager' then
    if jsonb_typeof(p_layout) is distinct from 'array' then
      raise exception 'Invalid layout' using errcode = '22023';
    end if;
    if jsonb_array_length(p_layout) <> 4 then raise exception 'Invalid layout' using errcode = '22023'; end if;
    v_layout := p_layout || '[{"id":"financial","visible":false}]'::jsonb;
    if not public.jira173_dashboard_layout_valid(v_layout,true) then
      raise exception 'Invalid layout' using errcode = '22023';
    end if;
  else
    v_layout := p_layout;
    if not public.jira173_dashboard_layout_valid(v_layout,true) then
      raise exception 'Invalid layout' using errcode = '22023';
    end if;
  end if;
  if p_expected_revision is not null and p_expected_revision < 1 then
    raise exception 'Invalid revision' using errcode = '22023';
  end if;
  if p_expected_revision is null then
    insert into public.mobile_dashboard_preferences(user_id,business_id,layout)
      values(auth.uid(),p_business_id,v_layout)
      on conflict (user_id,business_id) do nothing returning * into v_row;
    v_written := found;
  else
    update public.mobile_dashboard_preferences
      set layout = v_layout, revision = revision + 1, updated_at = clock_timestamp()
      where user_id = auth.uid() and business_id = p_business_id and revision = p_expected_revision
      returning * into v_row;
    v_written := found;
  end if;
  if not v_written then
    select * into v_row from public.mobile_dashboard_preferences
      where user_id = auth.uid() and business_id = p_business_id;
  end if;
  return jsonb_build_object('schemaVersion',1,'status',case when v_written then 'ok' else 'conflict' end,
    'layout',public.jira173_dashboard_effective(coalesce(v_row.layout,
      '[{"id":"operations","visible":true},{"id":"attention","visible":true},{"id":"upcoming","visible":true},{"id":"workforce","visible":false},{"id":"financial","visible":false}]'::jsonb),
      v_role in ('owner','admin')), 'revision',v_row.revision,'updatedAt',v_row.updated_at);
end;
$$;

revoke all on function public.jira173_dashboard_role(uuid) from public, anon, authenticated;
revoke all on function public.jira173_dashboard_layout_valid(jsonb,boolean) from public, anon, authenticated;
revoke all on function public.jira173_dashboard_effective(jsonb,boolean) from public, anon, authenticated;
revoke all on function public.get_mobile_dashboard_preferences(uuid) from public, anon, authenticated;
revoke all on function public.save_mobile_dashboard_preferences(uuid,jsonb,bigint) from public, anon, authenticated;
grant execute on function public.get_mobile_dashboard_preferences(uuid) to authenticated;
grant execute on function public.save_mobile_dashboard_preferences(uuid,jsonb,bigint) to authenticated;

-- Explicit ownership keeps SECURITY DEFINER execution under the migration owner.
alter function public.jira173_dashboard_role(uuid) owner to postgres;
alter function public.jira173_dashboard_layout_valid(jsonb,boolean) owner to postgres;
alter function public.jira173_dashboard_effective(jsonb,boolean) owner to postgres;
alter function public.get_mobile_dashboard_preferences(uuid) owner to postgres;
alter function public.save_mobile_dashboard_preferences(uuid,jsonb,bigint) owner to postgres;
revoke all on public.mobile_dashboard_preferences from service_role;

notify pgrst,'reload schema';
commit;
