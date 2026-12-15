begin;

-- Shared by the mixed and legacy package reservation transactions.
create function public.attach_jira104_checkout_accessories(p_business uuid,p_booking uuid,p_quote jsonb)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare line jsonb; catalog public.job_addon_catalog%rowtype; addon_id uuid;
 line_tax bigint; line_total bigint; banner_requests jsonb;
begin
 -- Catalog charges and physical generator reservations are committed with the booking.
 for line in select value from jsonb_array_elements(p_quote->'lines') where value->>'kind'='addon'
   order by value->>'id' loop
  select * into catalog from public.job_addon_catalog where id=(line->>'id')::uuid and business_id=p_business
    and is_active and customer_visible and visibility='public_future' and inventory_item_id is null for share;
  if not found or catalog.default_unit_price_cents is distinct from (line->>'unitPriceCents')::bigint
    or (line->>'quantity')::int>coalesce(catalog.max_customer_quantity,1)
    or (catalog.is_power_generator and coalesce(p_quote#>>'{electrical,state}','unknown')<>'powered')
    or (catalog.compatibility_required and exists(select 1 from public.booking_items i where i.booking_id=p_booking
       and not exists(select 1 from public.job_addon_compatible_inventory_items c where c.business_id=p_business
         and c.addon_id=catalog.id and c.inventory_item_id=i.inventory_item_id)))
    or (exists(select 1 from public.job_addon_applicable_inventory_items a where a.business_id=p_business and a.addon_id=catalog.id)
     and not exists(select 1 from public.booking_items i join public.job_addon_applicable_inventory_items a
       on a.inventory_item_id=i.inventory_item_id and a.business_id=p_business and a.addon_id=catalog.id
       where i.booking_id=p_booking))
  then raise exception 'An add-on changed or is unavailable.' using errcode='40001'; end if;
  select (x->>'taxCents')::bigint into line_tax from jsonb_array_elements(p_quote#>'{snapshot,lines}') x
   where x->>'id'='addon:'||catalog.id::text;
  if line_tax is null or line_tax<0 or (not catalog.is_taxable and line_tax<>0) then
   raise exception 'Add-on tax does not reconcile.' using errcode='22023'; end if;
  line_total:=catalog.default_unit_price_cents::bigint*(line->>'quantity')::int;
  insert into public.job_addons(business_id,booking_id,catalog_id,origin,name_snapshot,description_snapshot,quantity,
   unit_price_cents,is_taxable,tax_rate_basis_points,subtotal_cents,tax_cents,total_cents)
  values(p_business,p_booking,catalog.id,'customer_checkout',catalog.name,catalog.public_description,
   (line->>'quantity')::int,catalog.default_unit_price_cents,catalog.is_taxable,0,line_total,line_tax,line_total+line_tax)
  returning id into addon_id;
  insert into public.booking_charge_lines(business_id,booking_id,job_addon_id,line_type,name_snapshot,description_snapshot,
   quantity,unit_price_cents,subtotal_cents,tax_cents,total_cents)
  values(p_business,p_booking,addon_id,'job_addon',catalog.name,catalog.public_description,
   (line->>'quantity')::int,catalog.default_unit_price_cents,line_total,line_tax,line_total+line_tax);
  insert into public.job_addon_audit_events(business_id,booking_id,addon_id,action,before_values,after_values)
  values(p_business,p_booking,addon_id,'created','{}',jsonb_build_object('origin','customer_checkout','catalog_id',catalog.id));
 end loop;
 for line in select value from jsonb_array_elements(p_quote->'lines') where value->>'kind'='banner' order by value->>'id' loop
  select c.* into catalog from public.rental_themed_banners b join public.job_addon_catalog c
   on c.id=b.catalog_id and c.business_id=b.business_id
   where b.id=(line->>'id')::uuid and b.business_id=p_business and c.is_active and c.customer_visible
    and c.visibility='public_future' for share of b,c;
  if not found or catalog.default_unit_price_cents is distinct from (line->>'unitPriceCents')::bigint
    or catalog.is_taxable is distinct from (line->>'isTaxable')::boolean or (line->>'quantity')::int<>1
  then raise exception 'A banner changed or is unavailable.' using errcode='40001'; end if;
 end loop;
 select jsonb_agg(jsonb_build_object('bannerId',x->>'id','bookingItemId',i.id,'taxCents',t.tax_cents))
 into banner_requests
 from jsonb_array_elements(p_quote->'lines') x
 join public.booking_items i on i.booking_id=p_booking and i.inventory_item_id=(x->>'inventoryItemId')::uuid
 join lateral (select (z->>'taxCents')::bigint tax_cents from jsonb_array_elements(p_quote#>'{snapshot,lines}') z
   where z->>'id'='banner:'||(x->>'id')||':'||(x->>'inventoryItemId')) t on true
 where x->>'kind'='banner';
 if exists(select 1 from jsonb_array_elements(p_quote->'lines') x where x->>'kind'='banner')
 then
  if coalesce(jsonb_array_length(banner_requests),0)<>(select count(*) from jsonb_array_elements(p_quote->'lines') x where x->>'kind'='banner')
   then raise exception 'Banner target is unavailable.' using errcode='40001'; end if;
  perform public.add_public_themed_banners_to_booking(p_booking,banner_requests,null);
 end if;
end $$;
revoke all on function public.attach_jira104_checkout_accessories(uuid,uuid,jsonb) from public,anon,authenticated;

create or replace function public.accept_mixed_checkout_quote(p_business uuid,p_request uuid,p_window jsonb,p_quote jsonb,p_account text)
returns public.mixed_checkout_payment_state language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 saved public.mixed_checkout_payment_state;
 reserved record;
 fingerprint text;
 direct jsonb; packages jsonb; line jsonb; catalog public.job_addon_catalog%rowtype;
 addon_id uuid; line_tax bigint; line_total bigint; banner_requests jsonb;
 subtotal bigint; tax bigint; discount bigint; delivery bigint; total bigint; deposit bigint; balance bigint;
begin
 if p_business is null or p_request is null or jsonb_typeof(p_quote->'lines') is distinct from 'array'
   or p_quote->>'currency' is distinct from 'USD' or p_quote->>'businessId' is distinct from p_business::text
   or p_quote#>>'{schedule,eventDate}' is distinct from p_window->>'rentalDate'
   or p_quote#>>'{schedule,pickupDate}' is distinct from p_window->>'rentalEndDate'
   or p_quote#>>'{schedule,eventStartTime}' is distinct from p_window->>'startTime'
   or p_quote#>>'{schedule,pickupTime}' is distinct from p_window->>'endTime' then
  raise exception 'Accepted checkout quote does not match this rental.' using errcode='22023';
 end if;
 -- The accepted provider snapshot is retained verbatim. Provider response
 -- identifiers and timing can vary when a server reconstructs the same quote.
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(p_business,p_window,
  (p_quote-'snapshot'),p_quote#>'{snapshot,settings}',p_quote#>'{snapshot,customerExempt}',
  (select jsonb_agg(line-'providerDetails' order by ordinal)
   from jsonb_array_elements(p_quote#>'{snapshot,lines}') with ordinality as x(line,ordinal)),p_account)::text,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended(p_business::text||':mixed:'||p_request::text,0));
 select * into saved from public.mixed_checkout_payment_state s where s.business_id=p_business and s.request_id=p_request;
 if found then
  if saved.quote_fingerprint<>fingerprint then raise exception 'This request already has a different accepted quote.' using errcode='40001'; end if;
  return saved;
 end if;
 if exists(select 1 from public.mixed_package_reservation_requests r where r.business_id=p_business and r.request_id=p_request) then
  raise exception 'An earlier reservation requires reconciliation before it can be paid.' using errcode='40001';
 end if;
 subtotal:=(p_quote->>'subtotalCents')::bigint; tax:=(p_quote->>'taxCents')::bigint;
 discount:=(p_quote->>'discountCents')::bigint; delivery:=(p_quote->>'deliveryFeeCents')::bigint;
 total:=(p_quote->>'totalCents')::bigint; deposit:=(p_quote->>'depositCents')::bigint; balance:=(p_quote->>'remainingBalanceCents')::bigint;
 if not coalesce(least(subtotal,tax,discount,delivery,total,deposit,balance)>=0
  and tax<=total and discount<=subtotal+delivery and deposit+balance=total
  and total=subtotal+delivery-discount+case when p_quote#>>'{snapshot,settings,displayMode}'='inclusive' then 0 else tax end
  and (deposit=0 or (p_account is not null and p_account ~ '^acct_[A-Za-z0-9]+$'
    and (p_quote#>>'{paymentAllocation,expectedPaymentCents}')::bigint=deposit
    and p_quote#>>'{paymentAllocation,currency}'='USD'
    and p_quote#>>'{paymentAllocation,flow}'='public_rental_checkout'
    and p_quote#>>'{paymentAllocation,taxSplitStatus}'='available'
    and (p_quote#>>'{paymentAllocation,eligibleTaxCents}')::bigint=round(deposit::numeric*tax/nullif(total,0))
    and (p_quote#>>'{paymentAllocation,eligibleChargeCents}')::bigint=deposit-round(deposit::numeric*tax/nullif(total,0)))),false)
  or subtotal is null or tax is null or discount is null or delivery is null
  or total is null or deposit is null or balance is null then
  raise exception 'Accepted checkout amounts do not reconcile.' using errcode='22023';
 end if;
 -- Promotions remain subject to the existing redemption boundary.
 if p_quote->>'discount' is not null or discount<>0 or exists(
  select 1 from jsonb_array_elements(p_quote->'lines') x
  where coalesce(x->>'kind','') not in ('rental','package','addon','banner')
    or not coalesce((x->>'quantity')::int>0 and (x->>'unitPriceCents')::int>=0,false)
 ) then raise exception 'Unsupported mixed checkout selections.' using errcode='22023'; end if;
 if subtotal is distinct from (select sum((x->>'quantity')::bigint*(x->>'unitPriceCents')::bigint) from jsonb_array_elements(p_quote->'lines') x)
  or jsonb_typeof(p_quote#>'{snapshot,lines}') is distinct from 'array'
  or tax is distinct from (select sum((x->>'taxCents')::bigint) from jsonb_array_elements(p_quote#>'{snapshot,lines}') x) then
   raise exception 'Accepted line totals do not reconcile.' using errcode='22023';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('inventoryItemId',x->>'id','quantity',x->'quantity','unitPriceCents',x->'unitPriceCents') order by x->>'id'),'[]')
 into direct from jsonb_array_elements(p_quote->'lines') x where x->>'kind'='rental';
 select coalesce(jsonb_agg(jsonb_build_object('id',x->>'id','quantity',x->'quantity','revision',x->>'revision','unitPriceCents',x->'unitPriceCents') order by x->>'id'),'[]')
 into packages from jsonb_array_elements(p_quote->'lines') x where x->>'kind'='package';
 if coalesce(p_quote#>>'{seasonalOffer,code}','')<>coalesce(p_window->>'seasonalOffer','') then
  raise exception 'Seasonal offer context does not match the accepted quote.' using errcode='22023'; end if;
 select * into strict reserved from public.reserve_mixed_package_booking(p_business,p_request,p_window,direct,packages);
 if p_window->>'seasonalOffer' is not null then
  update public.booking_bundle_selections set bundle_snapshot=bundle_snapshot||jsonb_build_object('seasonalOffer',p_quote->'seasonalOffer')
   where business_id=p_business and booking_id=reserved.booking_id;
 end if;
 perform public.attach_jira104_checkout_accessories(p_business,reserved.booking_id,p_quote);
 update public.bookings set subtotal_cents=subtotal,tax_cents=tax,discount_cents=discount,delivery_fee_cents=delivery,
  total_cents=total,deposit_cents=deposit,balance_due_cents=balance,tax_snapshot=p_quote->'snapshot'
  where id=reserved.booking_id and business_id=p_business and status='pending_payment';
 if not found then raise exception 'Reservation is no longer payable.' using errcode='40001'; end if;
 insert into public.mixed_checkout_payment_state(booking_id,business_id,request_id,accepted_quote,quote_fingerprint,account_id,stripe_key,status)
 values(reserved.booking_id,p_business,p_request,p_quote,fingerprint,p_account,'mixed-rental-checkout:'||reserved.booking_id,
  case when deposit=0 then 'invoice_later' else 'ready' end) returning * into saved;
 return saved;
end;
$$;

-- The existing checkout verifier expects booking-item ownership for equipment.
-- Generator ownership is verified separately against the same reservation ledger.
create or replace function public.mixed_checkout_reservation_snapshot(p_business uuid,p_booking uuid)
returns jsonb language sql stable set search_path=pg_catalog,public as $$
 select jsonb_agg(jsonb_build_array(r.booking_item_id,r.listing_inventory_item_id,r.resource_inventory_item_id,
   r.quantity,extract(epoch from r.rental_starts_at),extract(epoch from r.rental_ends_at))
   order by r.booking_item_id,r.listing_inventory_item_id,r.resource_inventory_item_id)
 from public.booking_inventory_reservations r
 where r.business_id=p_business and r.booking_id=p_booking and r.booking_item_id is not null
$$;
alter table public.mixed_checkout_payment_state add column generator_reservation_snapshot jsonb;
create function public.mixed_generator_reservation_snapshot(p_business uuid,p_booking uuid)
returns jsonb language sql stable set search_path=pg_catalog,public as $$
 select coalesce(jsonb_agg(jsonb_build_array(r.job_addon_id,r.listing_inventory_item_id,r.resource_inventory_item_id,
  r.quantity,extract(epoch from r.rental_starts_at),extract(epoch from r.rental_ends_at))
  order by r.job_addon_id,r.resource_inventory_item_id),'[]'::jsonb)
 from public.booking_inventory_reservations r where r.business_id=p_business and r.booking_id=p_booking and r.job_addon_id is not null
$$;
create function public.capture_mixed_generator_reservations() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 new.generator_reservation_snapshot:=public.mixed_generator_reservation_snapshot(new.business_id,new.booking_id);
 return new;
end $$;
create trigger capture_mixed_generator_reservations before insert on public.mixed_checkout_payment_state
 for each row execute function public.capture_mixed_generator_reservations();
create function public.mixed_generator_reservations_valid(b public.bookings,snapshot jsonb)
returns boolean language plpgsql set search_path=pg_catalog,public as $$
declare resource record; buffer interval; zone text;
begin
 if snapshot is null then
  return not exists(select 1 from public.job_addons a join public.job_addon_catalog c on c.id=a.catalog_id
   where a.booking_id=b.id and a.business_id=b.business_id and c.is_power_generator);
 end if;
 if public.mixed_generator_reservation_snapshot(b.business_id,b.id) is distinct from snapshot then return false; end if;
 if exists(select 1 from public.job_addons a join public.job_addon_catalog c on c.id=a.catalog_id and c.business_id=a.business_id
  where a.booking_id=b.id and a.business_id=b.business_id and c.is_power_generator and not exists(
   select 1 from public.booking_inventory_reservations r where r.job_addon_id=a.id and r.business_id=b.business_id))
 then return false; end if;
 select make_interval(mins=>coalesce(buffer_minutes,60)),coalesce(timezone,'America/Phoenix') into buffer,zone
 from public.booking_settings where business_id=b.business_id;
 if not found then return false; end if;
 for resource in select distinct (r->>2)::uuid id from jsonb_array_elements(snapshot) r order by id loop
  perform pg_advisory_xact_lock(hashtextextended(resource.id::text,0));
 end loop;
 return not exists(
  select 1 from (select distinct (r->>2)::uuid id from jsonb_array_elements(snapshot) r) required
  left join public.inventory_items i on i.id=required.id and i.business_id=b.business_id and i.active
  where i.id is null or i.stock_quantity<(
   select coalesce(sum(r.quantity),0) from public.booking_inventory_reservations r join public.bookings other
    on other.id=r.booking_id and other.business_id=r.business_id
   where r.business_id=b.business_id and r.resource_inventory_item_id=required.id
    and other.status in ('pending_payment','paid','confirmed')
    and r.rental_starts_at<b.rental_ends_at+buffer and r.rental_ends_at+buffer>b.rental_starts_at)
  or exists(select 1 from public.blocked_dates d where d.inventory_item_id=required.id
   and d.blocked_date between (b.rental_starts_at at time zone zone)::date and (b.rental_ends_at at time zone zone)::date)
  or exists(select 1 from public.booking_amendment_inventory_holds h join public.booking_amendments a on a.id=h.amendment_id
   where h.business_id=b.business_id and h.resource_inventory_item_id=required.id
    and a.status in ('pending_payment','payment_processing') and a.expires_at>clock_timestamp()
    and h.rental_starts_at<b.rental_ends_at+buffer and h.rental_ends_at+buffer>b.rental_starts_at)
 );
end $$;
do $$
declare definition text; anchor constant text:='public.mixed_checkout_inventory_is_valid(b,s.reservation_snapshot)';
begin
 definition:=pg_get_functiondef('public.finalize_mixed_checkout(uuid,uuid,text,jsonb)'::regprocedure);
 if strpos(definition,anchor)=0 then raise exception 'Unexpected mixed finalization definition'; end if;
 execute replace(definition,anchor,anchor||' and public.mixed_generator_reservations_valid(b,s.generator_reservation_snapshot)');
end $$;
revoke all on function public.mixed_generator_reservation_snapshot(uuid,uuid),public.capture_mixed_generator_reservations(),
 public.mixed_generator_reservations_valid(public.bookings,jsonb) from public,anon,authenticated;
revoke all on function public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.accept_mixed_checkout_quote(uuid,uuid,jsonb,jsonb,text) to service_role;
notify pgrst,'reload schema';
commit;
