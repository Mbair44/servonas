-- Phase 3D. No renderer activation, tenant backfill, or retention deletion.
begin;
create trigger website_visual_revision_asset_immutable before update or delete on public.website_visual_revision_assets
 for each row execute function public.website_visual_immutable();

-- Metadata must refer to an existing private object before publication.
create function public.website_visual_require_objects(b uuid,revision uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if revision is null then
  if exists(select 1 from public.website_visual_draft_assets ref
   join public.website_visual_assets a on a.business_id=ref.business_id and a.id=ref.asset_id
   where ref.business_id=b and not exists(select 1 from storage.objects o
    where o.bucket_id='website-visual-media' and o.name=a.storage_key)) then
   raise exception 'A draft image is missing from storage' using errcode='22023'; end if;
 else
  if exists(select 1 from public.website_visual_revision_assets ref
   join public.website_visual_assets a on a.business_id=ref.business_id and a.id=ref.asset_id
   where ref.business_id=b and ref.revision_id=revision and not exists(select 1 from storage.objects o
    where o.bucket_id='website-visual-media' and o.name=a.storage_key)) then
   raise exception 'A revision image is missing from storage' using errcode='22023'; end if;
 end if;
end $$;
revoke all on function public.website_visual_require_objects(uuid,uuid) from public,anon,authenticated;

-- Serialize all pointer changes with draft saves. The expected pointer prevents
-- an old confirmation from replacing a newer publication.
create function public.website_visual_publish_checked(b uuid,expected bigint,expected_pointer uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare pointer uuid;
begin
 perform public.website_visual_require_manager(b);
 select published_revision_id into pointer from public.website_visual_sites where business_id=b for update;
 if not found then raise exception 'Site missing' using errcode='42501'; end if;
 if pointer is distinct from expected_pointer then raise exception 'Published version changed' using errcode='40001'; end if;
 perform public.website_visual_require_objects(b,null);
 return public.website_visual_publish(b,expected);
end $$;
create function public.website_visual_rollback_checked(b uuid,revision uuid,expected_pointer uuid) returns void
language plpgsql security definer set search_path='' as $$
declare pointer uuid;
begin
 perform public.website_visual_require_manager(b);
 select published_revision_id into pointer from public.website_visual_sites where business_id=b for update;
 if not found then raise exception 'Site missing' using errcode='42501'; end if;
 if pointer is distinct from expected_pointer then raise exception 'Published version changed' using errcode='40001'; end if;
 if pointer is not distinct from revision then raise exception 'Already current' using errcode='22023'; end if;
 perform public.website_visual_require_objects(b,revision);
 perform public.website_visual_rollback(b,revision);
end $$;
-- Publish/rollback may only be reached through the pointer-checked entry points.
revoke execute on function public.website_visual_publish(uuid,bigint),public.website_visual_rollback(uuid,uuid) from authenticated;
revoke all on function public.website_visual_publish_checked(uuid,bigint,uuid),
 public.website_visual_rollback_checked(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.website_visual_publish_checked(uuid,bigint,uuid),
 public.website_visual_rollback_checked(uuid,uuid,uuid) to authenticated;

-- Advisory retention ranking only. All revisions and their media remain intact.
-- Audit events also protect every revision they reference, including legacy rollback history.
create function public.website_visual_retention_target(plan text) returns integer
language sql immutable set search_path='' as $$
 select case plan when 'starter' then 5 when 'growth' then 25 when 'scale' then 100 else null end
$$;
revoke all on function public.website_visual_retention_target(text) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
