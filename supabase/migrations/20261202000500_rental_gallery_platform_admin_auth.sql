-- Platform administrators use the server's service-role client after their
-- session is verified in requireWorkspace.  That client has no auth.uid(), so
-- preserve the tenant-role check for browser callers while allowing the
-- already-trusted server path to update the gallery.
create or replace function public.replace_rental_item_images(p_item_id uuid,p_business_id uuid,p_urls text[],p_expected_updated_at timestamptz) returns void language plpgsql security definer set search_path=public as $$
declare v_updated timestamptz; v_url text; v_position integer:=0;
begin
 if coalesce(auth.role(),'')<>'service_role' and (auth.uid() is null or not public.has_business_role(p_business_id,array['owner','admin','manager'])) then raise exception 'not authorized to update this rental gallery' using errcode='42501'; end if;
 if cardinality(p_urls)>10 or p_urls is null or cardinality(array(select distinct unnest(p_urls)))<>cardinality(p_urls) then raise exception 'invalid rental gallery'; end if;
 select updated_at into v_updated from public.inventory_items where id=p_item_id and business_id=p_business_id for update;
 if not found then raise exception 'rental not found'; end if;
 if p_expected_updated_at is not null and v_updated is distinct from p_expected_updated_at then raise exception 'gallery changed by another editor'; end if;
 delete from public.rental_item_images where inventory_item_id=p_item_id and business_id=p_business_id;
 foreach v_url in array p_urls loop
  insert into public.rental_item_images(business_id,inventory_item_id,image_url,sort_order) values(p_business_id,p_item_id,v_url,v_position);
  v_position:=v_position+1;
 end loop;
 update public.inventory_items set updated_at=now() where id=p_item_id and business_id=p_business_id;
end $$;

grant execute on function public.replace_rental_item_images(uuid,uuid,text[],timestamptz) to authenticated;
