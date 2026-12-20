-- Optional editor preferences extend the existing version 1 document.
alter function public.website_visual_valid_document(jsonb) rename to website_visual_valid_document_base;
create function public.website_visual_valid_document(d jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare base jsonb:=d; p jsonb; s jsonb; a jsonb; k text; v jsonb; pi integer; si integer;
begin
 if jsonb_typeof(d) is distinct from 'object' or octet_length(d::text)>1048576 then return false; end if;
 if d ? 'appearance' then
  a:=d->'appearance';
  if not public.website_visual_keys(a,array['button']) or coalesce(a->>'button','') not in ('solid','outline') then return false; end if;
  base:=base-'appearance';
 end if;
 if jsonb_typeof(d->'pages') is distinct from 'array' then return false; end if;
 for pi in 0..jsonb_array_length(d->'pages')-1 loop
  p:=d->'pages'->pi;
  if p ? 'seoTitle' and not public.website_visual_text(p->'seoTitle',180) then return false; end if;
  if p ? 'metaDescription' and not public.website_visual_text(p->'metaDescription',500) then return false; end if;
  base:=jsonb_set(base,array['pages',pi::text],p-'seoTitle'-'metaDescription');
  if jsonb_typeof(p->'sections') is distinct from 'array' then return false; end if;
  for si in 0..jsonb_array_length(p->'sections')-1 loop
   s:=p->'sections'->si;
   if s ? 'categoryIds' then
    if s->>'type' is distinct from 'inventory' or jsonb_typeof(s->'categoryIds') is distinct from 'array' then return false; end if;
    if jsonb_array_length(s->'categoryIds')>100 or exists(
     select 1 from jsonb_array_elements(s->'categoryIds') x where jsonb_typeof(x)<>'string' or
      (x#>>'{}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    ) or (select count(distinct x) from jsonb_array_elements(s->'categoryIds') x)<>jsonb_array_length(s->'categoryIds') then return false; end if;
   end if;
   if s ? 'altTexts' then
    if jsonb_typeof(s->'altTexts') is distinct from 'object' then return false; end if;
    for k,v in select * from jsonb_each(s->'altTexts') loop
     if not coalesce((s->'mediaIds') ? k,false) or not public.website_visual_text(v,500) then return false; end if;
    end loop;
   end if;
   if s ? 'focalPoints' then
    if jsonb_typeof(s->'focalPoints') is distinct from 'object' then return false; end if;
    for k,v in select * from jsonb_each(s->'focalPoints') loop
     if not coalesce((s->'mediaIds') ? k,false) or not public.website_visual_keys(v,array['x','y'])
      or jsonb_typeof(v->'x') is distinct from 'number' or jsonb_typeof(v->'y') is distinct from 'number'
      then return false; end if;
     if (v->>'x')::numeric not between 0 and 100 or (v->>'y')::numeric not between 0 and 100 then return false; end if;
    end loop;
   end if;
   base:=jsonb_set(base,array['pages',pi::text,'sections',si::text],s-'categoryIds'-'altTexts'-'focalPoints');
  end loop;
 end loop;
 return public.website_visual_valid_document_base(base);
exception when others then return false;
end $$;
revoke all on function public.website_visual_valid_document(jsonb) from public,anon,authenticated;

alter function public.website_visual_inventory_valid(uuid,jsonb) rename to website_visual_inventory_valid_base;
create function public.website_visual_inventory_valid(b uuid,d jsonb) returns boolean
language sql stable security definer set search_path='' as $$
 select public.website_visual_inventory_valid_base(b,d) and not exists(
  select 1 from jsonb_array_elements(d->'pages') p
  cross join lateral jsonb_array_elements(p->'sections') s
  cross join lateral jsonb_array_elements_text(coalesce(s->'categoryIds','[]'::jsonb)) c
  where not exists(select 1 from public.rental_inventory_categories category where category.id=c::uuid and category.business_id=b)
 )
$$;
revoke all on function public.website_visual_inventory_valid(uuid,jsonb) from public,anon,authenticated;

-- Private uploads are written through the authorized application server.
insert into storage.buckets(id,name,public) values('website-visual-media','website-visual-media',false)
on conflict(id) do nothing;
do $$ begin
 if exists(select 1 from storage.buckets where id='website-visual-media' and public) then
  raise exception 'Website visual media bucket must be private';
 end if;
end $$;

create function public.website_visual_luminance(hex text) returns double precision
language plpgsql immutable set search_path='' as $$
declare i integer; c double precision; result double precision:=0;
begin
 if coalesce(hex,'') !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Invalid color'; end if;
 for i in 0..2 loop
  c:=get_byte(decode(substr(hex,2+i*2,2),'hex'),0)::double precision/255;
  if c<=0.04045 then c:=c/12.92; else c:=power((c+0.055)/1.055,2.4); end if;
  result:=result+c*case i when 0 then 0.2126 when 1 then 0.7152 else 0.0722 end;
 end loop;
 return result;
end $$;
revoke all on function public.website_visual_luminance(text) from public,anon,authenticated;

-- Draft writes also enforce current template eligibility through direct RPC calls.
create function public.website_visual_draft_entitlement() returns trigger
language plpgsql security definer set search_path='' as $$
declare a double precision; b double precision;
begin
 a:=public.website_visual_luminance(new.document#>>'{tokens,secondary}');
 b:=public.website_visual_luminance(new.document#>>'{tokens,background}');
 if (greatest(a,b)+0.05)/(least(a,b)+0.05)<4.5 then
  raise exception 'Text contrast must be at least 4.5' using errcode='22023';
 end if;
 if not public.website_visual_template_allowed(new.business_id,new.document->>'template') then
  raise exception 'Template unavailable for this plan' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function public.website_visual_draft_entitlement() from public,anon,authenticated;
create trigger website_visual_draft_entitlement before insert or update of document on public.website_visual_drafts
 for each row execute function public.website_visual_draft_entitlement();

-- Only the authorized server can access this bucket, even if another storage policy is broad.
create policy website_visual_media_server_only on storage.objects as restrictive for all to anon,authenticated
 using (bucket_id<>'website-visual-media') with check (bucket_id<>'website-visual-media');
