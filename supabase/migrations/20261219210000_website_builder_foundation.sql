-- Additive visual editor foundation. No legacy settings or acquisition drafts are changed.
begin;
create table public.website_visual_sites (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null unique references public.businesses(id),
 renderer text not null default 'legacy' check(renderer in ('legacy','builder')),
 published_revision_id uuid,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 unique(business_id,id),
 check(renderer <> 'builder' or published_revision_id is not null)
);
create table public.website_visual_drafts (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,
 site_id uuid not null unique,
 document jsonb not null,
 version bigint not null default 1 check(version>0),
 updated_by uuid not null references auth.users(id),
 updated_at timestamptz not null default now(),
 unique(business_id,id),
 foreign key(business_id,site_id) references public.website_visual_sites(business_id,id)
);
create table public.website_visual_assets (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id),
 storage_key text not null,
 alt_text text not null check(length(alt_text)<=500),
 created_at timestamptz not null default now(),
 unique(business_id,id), unique(business_id,storage_key),
 check(storage_key like business_id::text || '/%' and storage_key !~ '(^|/)[.][.]?(/|$)')
);
create table public.website_visual_revisions (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null, site_id uuid not null,
 document jsonb not null, draft_version bigint not null,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 unique(business_id,site_id,id), unique(business_id,id),
 foreign key(business_id,site_id) references public.website_visual_sites(business_id,id)
);
alter table public.website_visual_sites add constraint website_visual_published_owner
 foreign key(business_id,id,published_revision_id)
 references public.website_visual_revisions(business_id,site_id,id);
create table public.website_visual_draft_assets (
 business_id uuid not null, draft_id uuid not null, asset_id uuid not null,
 primary key(business_id,draft_id,asset_id),
 foreign key(business_id,draft_id) references public.website_visual_drafts(business_id,id),
 foreign key(business_id,asset_id) references public.website_visual_assets(business_id,id)
);
create table public.website_visual_revision_assets (
 business_id uuid not null, revision_id uuid not null, asset_id uuid not null,
 primary key(business_id,revision_id,asset_id),
 foreign key(business_id,revision_id) references public.website_visual_revisions(business_id,id),
 foreign key(business_id,asset_id) references public.website_visual_assets(business_id,id)
);
create table public.website_visual_events (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null, site_id uuid not null,
 action text not null check(action in ('opt_in','publish','rollback')),
 revision_id uuid, previous_revision_id uuid,
 actor_id uuid not null references auth.users(id), created_at timestamptz not null default now(),
 foreign key(business_id,site_id) references public.website_visual_sites(business_id,id),
 foreign key(business_id,site_id,revision_id) references public.website_visual_revisions(business_id,site_id,id),
 foreign key(business_id,site_id,previous_revision_id) references public.website_visual_revisions(business_id,site_id,id)
);
create index website_visual_revision_history on public.website_visual_revisions(business_id,site_id,created_at desc);
create index website_visual_event_history on public.website_visual_events(business_id,created_at desc);

-- Read access follows existing membership. All writes go through checked functions.
do $$ declare t text; begin
 foreach t in array array['website_visual_sites','website_visual_drafts','website_visual_assets',
 'website_visual_revisions','website_visual_draft_assets','website_visual_revision_assets','website_visual_events'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('create policy member_read on public.%I for select to authenticated using(public.is_business_member(business_id))',t);
 end loop;
end $$;
create function public.website_visual_immutable() returns trigger
language plpgsql set search_path='' as $$
begin raise exception 'Website revisions and audit records are immutable' using errcode='42501'; end $$;
revoke all on function public.website_visual_immutable() from public,anon,authenticated;
create trigger website_visual_revision_immutable before update or delete on public.website_visual_revisions
 for each row execute function public.website_visual_immutable();
create trigger website_visual_event_immutable before update or delete on public.website_visual_events
 for each row execute function public.website_visual_immutable();

create function public.website_visual_require_manager(b uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.has_business_role(b,array['owner','admin']) is not true then
  raise exception 'Owner or admin required' using errcode='42501';
 end if;
end $$;
revoke all on function public.website_visual_require_manager(uuid) from public,anon,authenticated;

-- Mirrors the existing effective entitlement selection and dates. Unmapped plans fail closed.
create function public.website_visual_plan(b uuid) returns text
language plpgsql security definer set search_path='' as $$
declare e record;
begin
 select entitlement_key,status,starts_at,ends_at,grace_period_ends_at into e
 from public.business_entitlements where business_id=b
 order by (status in ('scheduled','active','grace_period')) desc,starts_at desc,created_at desc limit 1;
 if not found or e.status not in ('active','grace_period') or e.starts_at>now()
 or (e.ends_at is not null and now()>=e.ends_at and
     (e.grace_period_ends_at is null or now()>=e.grace_period_ends_at)) then return null; end if;
 if e.entitlement_key in ('starter','growth','scale') then return e.entitlement_key; end if;
 return null;
end $$;
revoke all on function public.website_visual_plan(uuid) from public,anon,authenticated;
create function public.website_visual_template_allowed(b uuid,t text) returns boolean
language sql security definer set search_path='' as $$
 select coalesce(case when t in ('wb_playful','wb_modern') then public.website_visual_plan(b) in ('starter','growth','scale')
 when t in ('wb_signature','wb_showcase','wb_classic') then public.website_visual_plan(b) in ('growth','scale')
 else false end,false)
$$;
revoke all on function public.website_visual_template_allowed(uuid,text) from public,anon,authenticated;

create function public.website_visual_text(v jsonb, max_len integer) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(v)='string' and length(v#>>'{}')<=max_len
 and (v#>>'{}') !~ '[<>[:cntrl:]]',false)
$$;
create function public.website_visual_keys(v jsonb, allowed text[]) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(v)='object' and v ?& allowed
 and (select count(*) from jsonb_object_keys(v))=cardinality(allowed),false)
$$;
create function public.website_visual_destination(v jsonb, page_ids text[]) returns boolean
language plpgsql immutable set search_path='' as $$
declare u text;
begin
 if public.website_visual_keys(v,array['kind']) and v->>'kind'='booking' then return true; end if;
 if public.website_visual_keys(v,array['kind','pageId']) and v->>'kind'='page' then
  return coalesce(v->>'pageId'=any(page_ids),false);
 end if;
 if public.website_visual_keys(v,array['kind','url']) and v->>'kind'='external' then
  u:=v->>'url';
  return coalesce(length(u)<=2048 and u ~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?[.][a-z]{2,63}([/?#][^[:space:]\\<>]*)?$'
   and u !~ '[[:cntrl:]<>]' and lower(u) !~ '^https://([a-z0-9.-]*[.])?servonas[.]com([:/?#]|$)',false);
 end if;
 return false;
end $$;
create function public.website_visual_valid_document(d jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare p jsonb; s jsonb; x jsonb; ids text[]:='{}'; slugs text[]:='{}'; sections text[]:='{}';
 homes integer:=0; typ text; allowed text[]; sid text; slug text;
 uuid_pattern text:='^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
begin
 if not public.website_visual_keys(d,array['schemaVersion','template','templateVersion','tokens','header','seo','navigation','pages'])
 or d->'schemaVersion' <> '1'::jsonb or d->'templateVersion' <> '1'::jsonb
 or coalesce(d->>'template','') not in ('wb_playful','wb_modern','wb_signature','wb_showcase','wb_classic')
 or octet_length(d::text)>1048576 then return false; end if;
 if not public.website_visual_keys(d->'header',array['logoAssetId','layout'])
 or coalesce(d#>>'{header,layout}','') not in ('inline','compact')
 or (d#>'{header,logoAssetId}' <> 'null'::jsonb and coalesce(d#>>'{header,logoAssetId}','') !~ uuid_pattern)
 or not public.website_visual_keys(d->'seo',array['title','description'])
 or not public.website_visual_text(d#>'{seo,title}',180)
 or not public.website_visual_text(d#>'{seo,description}',500) then return false; end if;
 if not public.website_visual_keys(d->'tokens',array['primary','secondary','background','font'])
 or coalesce(d#>>'{tokens,font}','') not in ('sans','serif','rounded') then return false; end if;
 foreach typ in array array['primary','secondary','background'] loop
  if coalesce(d->'tokens'->>typ,'') !~ '^#[0-9a-fA-F]{6}$' then return false; end if;
 end loop;
 if jsonb_typeof(d->'pages') is distinct from 'array' or jsonb_typeof(d->'navigation') is distinct from 'array'
 then return false; end if;
 if jsonb_array_length(d->'pages') not between 1 and 100 or jsonb_array_length(d->'navigation')>30 then return false; end if;
 for p in select * from jsonb_array_elements(d->'pages') loop
  if not public.website_visual_keys(p,array['id','kind','slug','title','description','inNavigation','sections'])
  or coalesce(p->>'id','') !~ uuid_pattern or p->>'id'=any(ids)
  or coalesce(p->>'kind','') not in ('home','about','contact','faq','custom')
  or not public.website_visual_text(p->'title',180) or not public.website_visual_text(p->'description',500)
  or jsonb_typeof(p->'inNavigation') is distinct from 'boolean'
  or jsonb_typeof(p->'sections') is distinct from 'array' then return false; end if;
  slug:=p->>'slug';
  if slug is null or slug=any(slugs) then return false; end if;
  if p->>'kind'='home' then
   homes:=homes+1; if slug<>'' then return false; end if;
  elsif slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(slug)>80 or slug in
   ('booking','book','checkout','auth','api','admin','app','login','logout','signup','setup','sites','privacy','terms','success','cancel','offer','upsell','manage-booking','rentals','careers','giveaways','sitemap','robots')
  then return false; end if;
  if jsonb_array_length(p->'sections')>100 then return false; end if;
  ids:=array_append(ids,p->>'id'); slugs:=array_append(slugs,slug);
 end loop;
 if homes<>1 then return false; end if;
 for x in select * from jsonb_array_elements(d->'navigation') loop
  if not public.website_visual_keys(x,array['label','destination']) or not public.website_visual_text(x->'label',80)
  or not public.website_visual_destination(x->'destination',ids) then return false; end if;
 end loop;
 for p in select * from jsonb_array_elements(d->'pages') loop
  for s in select * from jsonb_array_elements(p->'sections') loop
   if not public.website_visual_keys(s,array['id','type','visible','layout','responsive','mediaIds','inventoryIds','heading','body','links','blocks','faqs'])
   or coalesce(s->>'id','') !~ uuid_pattern or s->>'id'=any(sections)
   or jsonb_typeof(s->'visible') is distinct from 'boolean'
   or coalesce(s->>'responsive','') not in ('stack','auto')
   or not public.website_visual_text(s->'heading',180) or not public.website_visual_text(s->'body',4000)
   then return false; end if;
   sections:=array_append(sections,s->>'id');
   typ:=s->>'type';
   allowed:=case typ when 'hero' then array['split','full'] when 'gallery' then array['grid','strip']
   when 'inventory' then array['cards','list'] when 'service_areas' then array['list','cards']
   when 'reviews' then array['cards','list'] when 'faq' then array['accordion','list']
   when 'cta' then array['banner','center'] when 'contact' then array['split','stack']
   when 'footer' then array['columns','stack'] when 'rich_text' then array['standard','wide'] else '{}'::text[] end;
   if not coalesce(s->>'layout'=any(allowed),false) then return false; end if;
   foreach typ in array array['mediaIds','inventoryIds','links','blocks','faqs'] loop
    if jsonb_typeof(s->typ) is distinct from 'array' then return false; end if;
   end loop;
   if jsonb_array_length(s->'inventoryIds')>200 or
   (s->>'type'<>'inventory' and jsonb_array_length(s->'inventoryIds')>0) or
   jsonb_array_length(s->'mediaIds')>100 or jsonb_array_length(s->'links')>30
   or jsonb_array_length(s->'blocks')>200 or jsonb_array_length(s->'faqs')>100 then return false; end if;
   for x in select * from jsonb_array_elements(s->'mediaIds') loop
    if jsonb_typeof(x) is distinct from 'string' or coalesce(x#>>'{}','') !~ uuid_pattern then return false; end if;
   end loop;
   for x in select * from jsonb_array_elements(s->'inventoryIds') loop
    if jsonb_typeof(x) is distinct from 'string' or coalesce(x#>>'{}','') !~ uuid_pattern then return false; end if;
   end loop;
   for x in select * from jsonb_array_elements(s->'links') loop
    if not public.website_visual_destination(x,ids) then return false; end if;
   end loop;
   for x in select * from jsonb_array_elements(s->'blocks') loop
    if not public.website_visual_keys(x,array['type','text']) or coalesce(x->>'type','') not in ('paragraph','heading','bullet')
    or not public.website_visual_text(x->'text',4000) then return false; end if;
   end loop;
   for x in select * from jsonb_array_elements(s->'faqs') loop
    if not public.website_visual_keys(x,array['question','answer']) or not public.website_visual_text(x->'question',500)
    or not public.website_visual_text(x->'answer',4000) then return false; end if;
   end loop;
  end loop;
 end loop;
 return true;
exception when others then return false;
end $$;
revoke all on function public.website_visual_text(jsonb,integer),public.website_visual_keys(jsonb,text[]),
 public.website_visual_destination(jsonb,text[]),public.website_visual_valid_document(jsonb) from public,anon,authenticated;

-- Inventory remains operational data. References are checked against the trusted tenant;
-- reads must also filter by business_id and active at render time.
create function public.website_visual_inventory_valid(b uuid,d jsonb) returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(
  select 1 from jsonb_array_elements(d->'pages') p
  cross join lateral jsonb_array_elements(p->'sections') s
  cross join lateral jsonb_array_elements_text(s->'inventoryIds') i
  where not exists(select 1 from public.inventory_items item
   where item.id=i::uuid and item.business_id=b and item.active)
 )
$$;
revoke all on function public.website_visual_inventory_valid(uuid,jsonb) from public,anon,authenticated;

-- The document's media IDs are materialized as composite ownership foreign keys.
create function public.website_visual_sync_assets(b uuid,draft uuid,d jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare asset text;
begin
 delete from public.website_visual_draft_assets where business_id=b and draft_id=draft;
 for asset in select distinct ref from (
  select d#>>'{header,logoAssetId}' as ref
  union all
  select a#>>'{}' from jsonb_array_elements(d->'pages') p
  cross join lateral jsonb_array_elements(p->'sections') s
  cross join lateral jsonb_array_elements(s->'mediaIds') a
 ) refs where ref is not null loop
  insert into public.website_visual_draft_assets values(b,draft,asset::uuid);
 end loop;
end $$;
revoke all on function public.website_visual_sync_assets(uuid,uuid,jsonb) from public,anon,authenticated;

-- Explicit opt-in creates an isolated draft. It never switches public rendering.
create function public.website_visual_opt_in(b uuid,d jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare site uuid; draft uuid;
begin
 perform public.website_visual_require_manager(b);
 if public.has_business_role(b,array['owner']) is not true then
  raise exception 'Owner opt-in required' using errcode='42501'; end if;
 if not public.website_visual_valid_document(d) or not public.website_visual_inventory_valid(b,d) or not public.website_visual_template_allowed(b,d->>'template')
 then raise exception 'Invalid document or template entitlement' using errcode='42501'; end if;
 insert into public.website_visual_sites(business_id,created_by) values(b,auth.uid()) returning id into site;
 insert into public.website_visual_drafts(business_id,site_id,document,updated_by)
 values(b,site,d,auth.uid()) returning id into draft;
 perform public.website_visual_sync_assets(b,draft,d);
 insert into public.website_visual_events(business_id,site_id,action,actor_id) values(b,site,'opt_in',auth.uid());
 return draft;
end $$;
create function public.website_visual_save(b uuid,expected bigint,d jsonb) returns bigint
language plpgsql security definer set search_path='' as $$
declare draft uuid; current_version bigint;
begin
 perform public.website_visual_require_manager(b);
 if not public.website_visual_valid_document(d) or not public.website_visual_inventory_valid(b,d) then raise exception 'Invalid document' using errcode='22023'; end if;
 perform 1 from public.website_visual_sites where business_id=b for update;
 select id,version into draft,current_version from public.website_visual_drafts where business_id=b for update;
 if not found or current_version is distinct from expected then raise exception 'Draft version conflict' using errcode='40001'; end if;
 update public.website_visual_drafts set document=d,version=version+1,updated_by=auth.uid(),updated_at=now()
 where business_id=b and id=draft;
 perform public.website_visual_sync_assets(b,draft,d);
 return current_version+1;
end $$;
-- Registers metadata only. Upload authorization and object verification belong to media integration.
create function public.website_visual_register_asset(b uuid,storage_key text,alt text) returns uuid
language plpgsql security definer set search_path='' as $$
declare asset uuid;
begin
 perform public.website_visual_require_manager(b);
 if storage_key is null or storage_key not like b::text || '/%' or length(storage_key)>500
 or storage_key ~ '(^|/)[.][.]?(/|$)' or alt is null or length(alt)>500
 then raise exception 'Invalid asset metadata' using errcode='22023'; end if;
 insert into public.website_visual_assets(business_id,storage_key,alt_text) values(b,storage_key,alt) returning id into asset;
 return asset;
end $$;
-- Transactional revision pointer foundation. Renderer stays legacy throughout Phase 3A.
create function public.website_visual_publish(b uuid,expected bigint) returns uuid
language plpgsql security definer set search_path='' as $$
declare site uuid; previous uuid; draft record; revision uuid;
begin
 perform public.website_visual_require_manager(b);
 select id,published_revision_id into site,previous from public.website_visual_sites where business_id=b for update;
 if not found then raise exception 'Site missing' using errcode='42501'; end if;
 select * into draft from public.website_visual_drafts where business_id=b and site_id=site for update;
 if not found or draft.version is distinct from expected then raise exception 'Draft version conflict' using errcode='40001'; end if;
 perform 1 from public.business_entitlements where business_id=b order by id for share;
 if not public.website_visual_valid_document(draft.document) or not public.website_visual_inventory_valid(b,draft.document)
 or not public.website_visual_template_allowed(b,draft.document->>'template')
 then raise exception 'Template not eligible for publication' using errcode='42501'; end if;
 insert into public.website_visual_revisions(business_id,site_id,document,draft_version,created_by)
 values(b,site,draft.document,draft.version,auth.uid()) returning id into revision;
 insert into public.website_visual_revision_assets(business_id,revision_id,asset_id)
 select business_id,revision,asset_id from public.website_visual_draft_assets where business_id=b and draft_id=draft.id;
 update public.website_visual_sites set published_revision_id=revision where business_id=b and id=site;
 insert into public.website_visual_events(business_id,site_id,action,revision_id,previous_revision_id,actor_id)
 values(b,site,'publish',revision,previous,auth.uid());
 return revision;
end $$;
create function public.website_visual_rollback(b uuid,revision uuid) returns void
language plpgsql security definer set search_path='' as $$
declare site uuid; previous uuid; doc jsonb;
begin
 perform public.website_visual_require_manager(b);
 select id,published_revision_id into site,previous from public.website_visual_sites where business_id=b for update;
 if not found then raise exception 'Site missing' using errcode='42501'; end if;
 perform 1 from public.business_entitlements where business_id=b order by id for share;
 select document into doc from public.website_visual_revisions where business_id=b and site_id=site and id=revision;
 if not found or not public.website_visual_inventory_valid(b,doc) or not public.website_visual_template_allowed(b,doc->>'template')
 then raise exception 'Revision unavailable or template ineligible' using errcode='42501'; end if;
 update public.website_visual_sites set published_revision_id=revision where business_id=b and id=site;
 insert into public.website_visual_events(business_id,site_id,action,revision_id,previous_revision_id,actor_id)
 values(b,site,'rollback',revision,previous,auth.uid());
end $$;
revoke all on function public.website_visual_opt_in(uuid,jsonb),public.website_visual_save(uuid,bigint,jsonb),
 public.website_visual_register_asset(uuid,text,text),public.website_visual_publish(uuid,bigint),
 public.website_visual_rollback(uuid,uuid) from public,anon,authenticated;
grant execute on function public.website_visual_opt_in(uuid,jsonb),public.website_visual_save(uuid,bigint,jsonb),
 public.website_visual_register_asset(uuid,text,text),public.website_visual_publish(uuid,bigint),
 public.website_visual_rollback(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
