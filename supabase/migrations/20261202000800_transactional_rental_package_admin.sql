begin;

-- Receipts commit with the mutation and make transport retries replay-safe.
create table public.rental_package_mutation_receipts (
 business_id uuid not null references public.businesses(id) on delete cascade,
 request_id uuid not null,
 request jsonb not null,
 result jsonb not null,
 primary key (business_id,request_id)
);
alter table public.rental_package_mutation_receipts enable row level security;
revoke all on public.rental_package_mutation_receipts from public,anon,authenticated;
grant select,insert on public.rental_package_mutation_receipts to service_role;

create function public.mutate_rental_package(
 p_business uuid,p_actor uuid,p_id uuid,p_operation text,p_request uuid,p_input jsonb
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
 b public.rental_bundles%rowtype;
 target uuid:=p_id; group_id uuid;
 g jsonb; i jsonb; groups jsonb; addons jsonb; payload jsonb; answer jsonb;
 receipt public.rental_package_mutation_receipts%rowtype;
 ids uuid[]; next_status text;
begin
 if p_business is null or p_actor is null or p_request is null or p_operation is null or jsonb_typeof(p_input) is distinct from 'object' then
  raise exception 'Invalid package request.' using errcode='22023';
 end if;
 payload:=jsonb_build_array(p_actor,p_id,p_operation,p_input);
 perform pg_advisory_xact_lock(hashtextextended(p_business::text||':'||p_request::text,0));
 select * into receipt from public.rental_package_mutation_receipts where business_id=p_business and request_id=p_request;
 if found then
  if receipt.request<>payload then raise exception 'This package request was already used for different changes.' using errcode='40001'; end if;
  return receipt.result;
 end if;

 if p_id is not null then
  select * into b from public.rental_bundles where id=p_id and business_id=p_business for update;
  if not found then raise exception 'Package not found in this workspace.' using errcode='22023'; end if;
  if p_input->>'revision' is not null and b.updated_at is distinct from (p_input->>'revision')::timestamptz then
   raise exception 'This package changed. Reopen it before saving.' using errcode='40001';
  end if;
 elsif p_operation<>'save' then
  raise exception 'Choose a package.' using errcode='22023';
 end if;

 if p_operation='save' then
  if p_id is not null and b.status<>'draft' then raise exception 'Only draft packages can be edited.' using errcode='22023'; end if;
  if nullif(btrim(p_input->>'name'),'') is null or coalesce(p_input->>'slug','') !~ '^[a-z0-9-]+$' then
   raise exception 'Enter a name and a lowercase URL slug.' using errcode='22023';
  end if;
  groups:=p_input->'groups'; addons:=p_input->'addons';
 elsif p_operation='duplicate' then
  select coalesce(jsonb_agg(jsonb_build_object('name',x.name,'selectionMode',x.selection_mode,'minSelections',x.min_selections,'maxSelections',x.max_selections,
    'items',(select coalesce(jsonb_agg(jsonb_build_object('inventoryItemId',y.inventory_item_id,'quantity',y.quantity,'upgradePriceCents',y.upgrade_price_cents) order by y.sort_order,y.id),'[]')
      from public.rental_bundle_group_items y where y.group_id=x.id and y.business_id=p_business)) order by x.sort_order,x.id),'[]')
  into groups from public.rental_bundle_groups x where x.bundle_id=p_id and x.business_id=p_business;
  select coalesce(jsonb_agg(jsonb_build_object('inventoryItemId',inventory_item_id,'quantity',quantity,'priceAdjustmentCents',price_adjustment_cents,'required',is_required) order by sort_order,id),'[]')
  into addons from public.rental_bundle_addons where bundle_id=p_id and business_id=p_business;
 end if;

 if p_operation in ('save','duplicate') then
  if jsonb_typeof(groups) is distinct from 'array' or jsonb_typeof(addons) is distinct from 'array'
    or jsonb_array_length(groups) not between 1 and 50 or jsonb_array_length(addons)>100 then
   raise exception 'Choose valid package components.' using errcode='22023';
  end if;
  for g in select value from jsonb_array_elements(groups) loop
   if nullif(btrim(g->>'name'),'') is null or coalesce(g->>'selectionMode','') not in ('fixed','customer_selectable')
    or jsonb_typeof(g->'items') is distinct from 'array' or jsonb_array_length(g->'items') not between 1 and 100
    or not coalesce((g->>'minSelections')::int between 0 and (g->>'maxSelections')::int
      and (g->>'maxSelections')::int<=jsonb_array_length(g->'items'),false)
    or (g->>'selectionMode'='fixed' and (g->>'minSelections')::int<>jsonb_array_length(g->'items')) then
    raise exception 'Review the package component groups.' using errcode='22023';
   end if;
  end loop;
  for i in select v.value from jsonb_array_elements(groups) x cross join lateral jsonb_array_elements(x.value->'items') v
    union all select value from jsonb_array_elements(addons)
  loop
   if not coalesce((i->>'quantity')::int between 1 and 10000,false) or i->>'inventoryItemId' is null then
    raise exception 'Component quantities must be between 1 and 10,000.' using errcode='22023';
   end if;
   ids:=array_append(ids,(i->>'inventoryItemId')::uuid);
  end loop;
 elsif p_operation='status' then
  next_status:=p_input->>'status';
  if next_status is null or next_status not in ('draft','published','archived') or (b.status='archived' and next_status<>'archived') then
   raise exception 'This package status transition is unavailable.' using errcode='22023';
  end if;
  if next_status='published' then
   select array_agg(y.inventory_item_id) into ids from public.rental_bundle_groups x
    join public.rental_bundle_group_items y on y.group_id=x.id and y.business_id=p_business
    where x.bundle_id=p_id and x.business_id=p_business
      and y.quantity between 1 and 10000;
   if coalesce(cardinality(ids),0)=0 or cardinality(ids)<>(select count(distinct v) from unnest(ids) v)
    or exists(select 1 from public.rental_bundle_groups x left join public.rental_bundle_group_items y on y.group_id=x.id
      where x.bundle_id=p_id group by x.id having x.business_id<>p_business or count(y.id)=0
       or x.max_selections>count(y.id) or (x.selection_mode='fixed' and (x.min_selections<>count(y.id) or x.max_selections<>count(y.id)))
       or bool_or(y.business_id<>p_business or y.quantity not between 1 and 10000))
    or exists(select 1 from public.rental_bundle_addons where bundle_id=p_id and (business_id<>p_business or quantity not between 1 and 10000)) then
    raise exception 'A published package needs valid components.' using errcode='22023';
   end if;
   ids:=ids||coalesce((select array_agg(inventory_item_id) from public.rental_bundle_addons where bundle_id=p_id and business_id=p_business),'{}');
  end if;
 end if;
 if ids is not null then
  -- Prevent inventory deactivation/tenant changes while validating and writing.
  perform 1 from public.inventory_items where id=any(ids) and business_id=p_business and active order by id for share;
  if (select count(*) from public.inventory_items where id=any(ids) and business_id=p_business and active)
     <> (select count(distinct v) from unnest(ids) v) then
   raise exception 'Choose active components from this workspace.' using errcode='22023';
  end if;
 end if;

 if p_operation='save' and p_id is null then
  insert into public.rental_bundles(business_id,name,slug,weekday_price_cents,weekend_price_cents,description,allow_promotional_discounts,created_by,updated_by)
  values(p_business,p_input->>'name',p_input->>'slug',(p_input->>'weekday')::int,(p_input->>'weekend')::int,p_input->>'description',(p_input->>'allowPromotions')::boolean,p_actor,p_actor)
  returning id into target;
 elsif p_operation='save' then
  update public.rental_bundles set name=p_input->>'name',slug=p_input->>'slug',weekday_price_cents=(p_input->>'weekday')::int,
   weekend_price_cents=(p_input->>'weekend')::int,description=p_input->>'description',allow_promotional_discounts=(p_input->>'allowPromotions')::boolean
   where id=target;
  delete from public.rental_bundle_groups where bundle_id=target and business_id=p_business;
  delete from public.rental_bundle_addons where bundle_id=target and business_id=p_business;
 elsif p_operation='duplicate' then
  insert into public.rental_bundles(business_id,name,slug,weekday_price_cents,weekend_price_cents,description,allow_promotional_discounts,image_url,customer_visible,checkout_upsell_eligible,display_order,created_by,updated_by)
  values(p_business,b.name||' copy',b.slug||'-copy-'||p_request,b.weekday_price_cents,b.weekend_price_cents,b.description,b.allow_promotional_discounts,b.image_url,false,false,b.display_order,p_actor,p_actor)
  returning id into target;
 elsif p_operation='status' then
  update public.rental_bundles set status=next_status,checkout_upsell_eligible=checkout_upsell_eligible and next_status='published' where id=target;
 elsif p_operation='presentation' then
  if b.status='archived' or (p_input?'imageUrl' and b.status<>'draft') or
    ((p_input->>'checkoutUpsellEligible')::boolean is true and b.status<>'published') then
   raise exception 'These settings cannot be changed in the current package status.' using errcode='22023';
  end if;
  if p_input?'displayOrder' and not coalesce((p_input->>'displayOrder')::int between 0 and 1000000,false) then
   raise exception 'Display order must be a whole number.' using errcode='22023';
  end if;
  update public.rental_bundles set
   image_url=case when p_input?'imageUrl' then p_input->>'imageUrl' else image_url end,
   customer_visible=coalesce((p_input->>'customerVisible')::boolean,customer_visible),
   checkout_upsell_eligible=coalesce((p_input->>'checkoutUpsellEligible')::boolean,checkout_upsell_eligible),
   display_order=coalesce((p_input->>'displayOrder')::int,display_order) where id=target;
 else
  raise exception 'Invalid package operation.' using errcode='22023';
 end if;

 if p_operation in ('save','duplicate') then
  for g in select value||jsonb_build_object('position',ordinality-1) from jsonb_array_elements(groups) with ordinality loop
   insert into public.rental_bundle_groups(business_id,bundle_id,name,selection_mode,min_selections,max_selections,sort_order)
    values(p_business,target,g->>'name',g->>'selectionMode',(g->>'minSelections')::int,(g->>'maxSelections')::int,(g->>'position')::int)
    returning id into group_id;
   insert into public.rental_bundle_group_items(business_id,group_id,inventory_item_id,quantity,upgrade_price_cents,sort_order)
    select p_business,group_id,(value->>'inventoryItemId')::uuid,(value->>'quantity')::int,(value->>'upgradePriceCents')::int,ordinality-1
    from jsonb_array_elements(g->'items') with ordinality;
  end loop;
  insert into public.rental_bundle_addons(business_id,bundle_id,inventory_item_id,quantity,price_adjustment_cents,is_required,sort_order)
   select p_business,target,(value->>'inventoryItemId')::uuid,(value->>'quantity')::int,(value->>'priceAdjustmentCents')::int,(value->>'required')::boolean,ordinality-1
   from jsonb_array_elements(addons) with ordinality;
 end if;
 update public.rental_bundles set updated_at=clock_timestamp(),updated_by=p_actor where id=target returning * into b;
 select to_jsonb(b)||jsonb_build_object(
  'rental_bundle_groups', (select coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('rental_bundle_group_items',
   (select coalesce(jsonb_agg(to_jsonb(y) order by y.sort_order,y.id),'[]') from public.rental_bundle_group_items y where y.group_id=x.id and y.business_id=p_business))
   order by x.sort_order,x.id),'[]') from public.rental_bundle_groups x where x.bundle_id=target and x.business_id=p_business),
  'rental_bundle_addons',(select coalesce(jsonb_agg(to_jsonb(a) order by a.sort_order,a.id),'[]') from public.rental_bundle_addons a where a.bundle_id=target and a.business_id=p_business))
 into answer;
 insert into public.rental_package_mutation_receipts values(p_business,p_request,payload,answer);
 return answer;
end;
$$;
revoke all on function public.mutate_rental_package(uuid,uuid,uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.mutate_rental_package(uuid,uuid,uuid,text,uuid,jsonb) to service_role;
-- Runtime writes now flow through the authenticated server action and RPC.
revoke insert,update,delete,truncate on public.rental_bundles,public.rental_bundle_groups,public.rental_bundle_group_items,public.rental_bundle_addons from public,anon,authenticated;
grant select,insert,update,delete on public.rental_bundles,public.rental_bundle_groups,public.rental_bundle_group_items,public.rental_bundle_addons to service_role;
notify pgrst,'reload schema';
commit;
