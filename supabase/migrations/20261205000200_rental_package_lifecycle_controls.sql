begin;
create or replace function public.mutate_rental_package_lifecycle(p_business uuid,p_actor uuid,p_id uuid,p_operation text,p_request uuid,p_revision timestamptz)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare b public.rental_bundles%rowtype; payload jsonb; answer jsonb;
begin
 if p_business is null or p_actor is null or p_id is null or p_request is null or p_operation not in ('restore','delete') then raise exception 'Invalid package lifecycle request.' using errcode='22023'; end if;
 payload:=jsonb_build_array(p_actor,p_id,p_operation,p_revision);
 perform pg_advisory_xact_lock(hashtextextended(p_business::text||':'||p_request::text,0));
 select result into answer from public.rental_package_mutation_receipts where business_id=p_business and request_id=p_request and request=payload;
 if answer is not null then return answer; end if;
 select * into b from public.rental_bundles where id=p_id and business_id=p_business for update;
 if not found then raise exception 'Package not found in this workspace.' using errcode='22023'; end if;
 if p_revision is not null and b.updated_at is distinct from p_revision then raise exception 'This package changed. Reopen it before retrying.' using errcode='40001'; end if;
 if p_operation='restore' then
  if b.status<>'archived' then raise exception 'Only archived packages can be restored.' using errcode='22023'; end if;
  update public.rental_bundles set status='draft',updated_at=clock_timestamp(),updated_by=p_actor where id=p_id returning * into b;
 else
  if b.status<>'draft' then raise exception 'Only unused draft packages can be deleted.' using errcode='22023'; end if;
  if exists(select 1 from public.booking_bundle_selections where business_id=p_business and bundle_id=p_id) then raise exception 'This package is associated with booking history and cannot be deleted.' using errcode='23514'; end if;
  delete from public.rental_bundles where id=p_id and business_id=p_business;
  answer:=jsonb_build_object('id',p_id,'deleted',true);
  insert into public.rental_package_mutation_receipts values(p_business,p_request,payload,answer); return answer;
 end if;
 answer:=to_jsonb(b); insert into public.rental_package_mutation_receipts values(p_business,p_request,payload,answer); return answer;
end; $$;
revoke all on function public.mutate_rental_package_lifecycle(uuid,uuid,uuid,text,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.mutate_rental_package_lifecycle(uuid,uuid,uuid,text,uuid,timestamptz) to service_role;
commit;
