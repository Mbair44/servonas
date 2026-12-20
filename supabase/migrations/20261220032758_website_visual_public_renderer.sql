-- Phase 3E. Disabled by default. No tenant data is migrated or activated.
begin;
create table public.website_visual_rollout (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into public.website_visual_rollout(singleton,enabled) values(true,false);
alter table public.website_visual_rollout enable row level security;
revoke all on public.website_visual_rollout from public,anon,authenticated;
grant select on public.website_visual_rollout to service_role;

create table public.website_visual_renderer_events (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,site_id uuid not null,
 from_renderer text not null check(from_renderer in ('legacy','builder')),
 to_renderer text not null check(to_renderer in ('legacy','builder')),
 revision_id uuid, actor_id uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 foreign key(business_id,site_id) references public.website_visual_sites(business_id,id),
 foreign key(business_id,site_id,revision_id) references public.website_visual_revisions(business_id,site_id,id)
);
create index website_visual_renderer_events_history on public.website_visual_renderer_events(business_id,created_at desc);
alter table public.website_visual_renderer_events enable row level security;
revoke all on public.website_visual_renderer_events from public,anon,authenticated;
grant select on public.website_visual_renderer_events to authenticated;
create policy member_read on public.website_visual_renderer_events for select to authenticated
 using(public.is_business_member(business_id));
create trigger website_visual_renderer_event_immutable before update or delete on public.website_visual_renderer_events
 for each row execute function public.website_visual_immutable();

-- Existing public landing slugs and platform endpoints retain their routes.
create function public.website_visual_routes_safe(b uuid,d jsonb) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare p jsonb; slug text; collision boolean;
begin
 for p in select * from jsonb_array_elements(d->'pages') loop
  if p->>'kind'='home' then continue; end if;
  slug:=p->>'slug';
  if slug in ('book','booking','checkout','auth','api','admin','app','login','logout','signup','setup','sites',
   'privacy','terms','success','cancel','offer','upsell','manage-booking','rentals','careers','giveaways',
   'sitemap','robots','invoice','estimate','appointment','preview','activate','onboarding','receipt','c',
   'features','pricing','contact','about','thanksgiving','christmas','mechanical-bull-rental','unsubscribe')
  then
   -- About and contact are normal website pages; legacy collisions are checked below.
   if slug not in ('about','contact') then return false; end if;
  end if;
  execute 'select exists(select 1 from public.business_location_pages where business_id=$1 and lower(slug)=lower($2) and status=''published'')'
   into collision using b,slug;
  if collision then return false; end if;
  execute 'select exists(select 1 from public.category_website_pages where business_id=$1 and lower(slug)=lower($2) and status=''published'')'
   into collision using b,slug;
  if collision then return false; end if;
  execute 'select exists(select 1 from public.promotions where business_id=$1 and lower(slug)=lower($2) and landing_page_enabled=true)'
   into collision using b,slug;
  if collision then return false; end if;
  execute 'select exists(select 1 from public.marketing_pages where business_id=$1 and lower(slug)=lower($2) and status=''published'')'
   into collision using b,slug;
  if collision then return false; end if;
 end loop;
 return true;
end $$;
revoke all on function public.website_visual_routes_safe(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.website_visual_routes_safe(uuid,jsonb) to service_role;
create function public.website_visual_revision_routes() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not public.website_visual_routes_safe(new.business_id,new.document) then
  raise exception 'A page URL conflicts with an existing website or platform route' using errcode='23505';
 end if;
 return new;
end $$;
revoke all on function public.website_visual_revision_routes() from public,anon,authenticated;
create trigger website_visual_revision_routes before insert on public.website_visual_revisions
 for each row execute function public.website_visual_revision_routes();

create function public.website_visual_set_renderer(b uuid,target text,confirmed boolean) returns void
language plpgsql security definer set search_path='' as $$
declare site record; doc jsonb;
begin
 perform public.website_visual_require_manager(b);
 if confirmed is distinct from true or target not in ('legacy','builder') or target is null then
  raise exception 'Explicit confirmation required' using errcode='22023'; end if;
 select id,renderer,published_revision_id into site from public.website_visual_sites where business_id=b for update;
 if not found then raise exception 'Site not found' using errcode='42501'; end if;
 if target='builder' then
  if public.has_business_role(b,array['owner']) is not true or
   not exists(select 1 from public.website_visual_rollout where singleton and enabled) then
   raise exception 'Owner approval and rollout enablement required' using errcode='42501'; end if;
  if not exists(select 1 from public.business_website_settings where business_id=b and status='published') then
   raise exception 'An existing published website is required' using errcode='42501'; end if;
  select document into doc from public.website_visual_revisions
   where business_id=b and site_id=site.id and id=site.published_revision_id;
  if not found or not public.website_visual_valid_document(doc)
   or not public.website_visual_inventory_valid(b,doc)
   or not public.website_visual_template_allowed(b,doc->>'template')
   or not public.website_visual_routes_safe(b,doc) then
   raise exception 'Published revision is unavailable or ineligible' using errcode='42501'; end if;
  perform public.website_visual_require_objects(b,site.published_revision_id);
 end if;
 if site.renderer=target then return; end if;
 update public.website_visual_sites set renderer=target where business_id=b and id=site.id;
 insert into public.website_visual_renderer_events(business_id,site_id,from_renderer,to_renderer,revision_id,actor_id)
 values(b,site.id,site.renderer,target,site.published_revision_id,auth.uid());
end $$;
revoke all on function public.website_visual_set_renderer(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.website_visual_set_renderer(uuid,text,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
