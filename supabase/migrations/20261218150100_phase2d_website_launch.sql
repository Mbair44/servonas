-- Reservations do not activate DNS or TLS. Routing is separately enabled by the operator.
alter table public.business_website_settings add column guided_launch boolean not null default false;
-- Only newly provisioned self-service drafts opt into guided rendering.
create function public.phase2d_mark_guided_draft() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.initial_user_id is not null and new.journey<>'external' then
  update public.business_website_settings set guided_launch=true
  where business_id=new.business_id and status='draft';
 end if;
 return new;
end $$;
revoke all on function public.phase2d_mark_guided_draft() from public,anon,authenticated;
create trigger phase2d_mark_guided_draft after insert on public.customer_onboarding
 for each row execute function public.phase2d_mark_guided_draft();
update public.business_website_settings w set guided_launch=true
 from public.customer_onboarding o where o.business_id=w.business_id
 and o.initial_user_id is not null and o.journey<>'external' and w.status='draft';
-- New self-service workspaces must review inventory before making it bookable,
-- including when an item is inserted through the general inventory editor.
create function public.phase2d_guard_self_service_inventory() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.active and exists(select 1 from public.customer_onboarding
   where business_id=new.business_id and initial_user_id is not null)
 and not exists(select 1 from public.customer_rental_drafts
   where item_id=new.id and business_id=new.business_id and reviewed_at is not null)
 then raise exception 'Review rental safety and booking details first' using errcode='42501'; end if;
 return new;
end $$;
revoke all on function public.phase2d_guard_self_service_inventory() from public,anon,authenticated;
create trigger phase2d_guard_self_service_inventory before insert or update of active,business_id
 on public.inventory_items for each row execute function public.phase2d_guard_self_service_inventory();
create table public.platform_website_subdomains (
 business_id uuid primary key references public.businesses(id) on delete cascade,
 label text not null unique check(label ~ '^[a-z0-9]([a-z0-9-]{0,48}[a-z0-9])?$' and length(label) between 3 and 50),
 created_at timestamptz not null default now()
);
alter table public.platform_website_subdomains enable row level security;
revoke all on public.platform_website_subdomains from public,anon,authenticated;
grant select on public.platform_website_subdomains to authenticated,service_role;
create policy platform_subdomain_member_read on public.platform_website_subdomains for select to authenticated
 using(public.is_business_member(business_id));

create function public.phase2d_valid_label(p text) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(p ~ '^[a-z0-9]([a-z0-9-]{0,48}[a-z0-9])?$' and length(p) between 3 and 50
 and p not in ('www','app','api','admin','auth','mail','email','cdn','assets','static','status','support','billing',
 'dashboard','book','booking','portal','preview','dev','staging','test','localhost','ftp','smtp','ns1','ns2','help','docs'),false)
$$;
revoke all on function public.phase2d_valid_label(text) from public,anon,authenticated;
create function public.phase2d_address_available(p_business uuid,p_label text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 perform public.phase2c_require_manager(p_business);
 return public.phase2d_valid_label(p_label) and not exists(select 1 from public.platform_website_subdomains
 where label=p_label and business_id<>p_business);
end $$;
create function public.phase2d_reserve_address(p_business uuid,p_label text) returns text
language plpgsql security definer set search_path='' as $$
declare existing text;
begin
 perform public.phase2c_require_manager(p_business);
 if not public.phase2d_valid_label(p_label) then raise exception 'Invalid address' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business::text,2404));
 select label into existing from public.platform_website_subdomains where business_id=p_business;
 if found then
  if existing<>p_label then raise exception 'Address already reserved' using errcode='23505'; end if;
  return existing;
 end if;
 insert into public.platform_website_subdomains(business_id,label) values(p_business,p_label);
 return p_label;
end $$;

-- Reserve a stable address atomically with publication. Existing reservations are retained.
create function public.phase2d_publish_website(p_business uuid,p_confirm boolean,p_suggestion text)
returns text language plpgsql security definer set search_path='' as $$
declare label text; suffix text:=left(replace(p_business::text,'-',''),8);
begin
 perform public.phase2c_require_manager(p_business);
 if p_confirm is distinct from true then raise exception 'Confirmation required' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business::text,2404));
 select s.label into label from public.platform_website_subdomains s where s.business_id=p_business;
 if not found then
  if not public.phase2d_valid_label(p_suggestion) then raise exception 'Invalid address' using errcode='22023'; end if;
  begin
   label:=public.phase2d_reserve_address(p_business,p_suggestion);
  exception when unique_violation then
   label:=public.phase2d_reserve_address(p_business,left(p_suggestion,41)||'-'||suffix);
  end;
 end if;
 perform public.phase2c_publish(p_business,true);
 update public.business_website_settings set guided_launch=true where business_id=p_business;
 return label;
end $$;

-- Limited editing of published guided sites; existing website fields and status are preserved.
create function public.phase2d_edit_website(p_business uuid,p_heading text,p_subheading text,p_about text,p_confirm boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.phase2c_require_manager(p_business);
 if p_confirm is distinct from true or p_heading is null or length(btrim(p_heading)) not between 2 and 180
 or p_subheading is null or length(p_subheading)>500 or p_about is null or length(p_about)>4000 then
  raise exception 'Invalid website content or confirmation' using errcode='22023'; end if;
 update public.business_website_settings set hero_heading=btrim(p_heading),hero_subheading=nullif(btrim(p_subheading),''),
 about_text=nullif(btrim(p_about),''),updated_at=now(),updated_by=auth.uid()
 where business_id=p_business and status='published' and guided_launch;
 if not found then raise exception 'Published guided website required' using errcode='42501'; end if;
end $$;
revoke all on function public.phase2d_address_available(uuid,text),public.phase2d_reserve_address(uuid,text),
 public.phase2d_publish_website(uuid,boolean,text),public.phase2d_edit_website(uuid,text,text,text,boolean) from public,anon,authenticated;
-- Guided publication must pass through the wrapper that marks the site as guided.
revoke execute on function public.phase2c_publish(uuid,boolean) from public,anon,authenticated;
grant execute on function public.phase2d_address_available(uuid,text),public.phase2d_reserve_address(uuid,text),
 public.phase2d_publish_website(uuid,boolean,text),public.phase2d_edit_website(uuid,text,text,text,boolean) to authenticated;
