-- Minimal isolated schema for exercising the candidate transaction.
-- Production constraints and provider behavior require the full integration suite.
create schema auth;
create table auth.users(id uuid primary key,deleted_at timestamptz,banned_until timestamptz);
create table business_members(business_id uuid,user_id uuid,role text);
create table business_billing_settings(business_id uuid,default_stripe_tax_code text);
create table business_payment_accounts(business_id uuid,provider text,provider_account_id text);
create table rental_inventory_categories(id uuid,business_id uuid,tax_code text);
create table payment_refunds(business_id uuid,payment_id uuid,status text);
create table booking_amendment_refund_intents(business_id uuid,booking_id uuid,status text);
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create extension if not exists pgcrypto;
create function auth.role() returns text language sql as $$ select 'service_role'::text $$;
create table bookings(id uuid primary key,business_id uuid,job_id uuid,status text,updated_at timestamptz,
 rental_starts_at timestamptz,rental_ends_at timestamptz,subtotal_cents int,discount_cents int,tax_cents int,total_cents int,
 delivery_fee_cents int,amount_paid_cents int,refunded_cents int,balance_due_cents int,tax_snapshot jsonb,
 assisted_pricing_snapshot jsonb,final_payment_authorized_at timestamptz,balance_charge_scheduled_for timestamptz,
 payment_reconciliation_status text,stripe_checkout_session_id text,final_payment_authorization_source text,final_payment_authorization_version text,customer_id uuid);
create table booking_amendments(id uuid primary key,business_id uuid,booking_id uuid,amendment_type text,
 requested_items jsonb,pricing_snapshot jsonb,old_totals jsonb,new_totals jsonb,required_payment_cents int,status text,
 idempotency_key text,expires_at timestamptz,base_booking_revision text,pricing_mode text,actor_user_id uuid,
 stripe_payment_intent_id text,
 proposal_payload jsonb,proposal_fingerprint text,fingerprint_version text,preview_expires_at timestamptz,acceptance_expires_at timestamptz);
create table booking_amendment_revisions(id uuid primary key,business_id uuid,booking_id uuid,amendment_id uuid,
 status text,preview_expires_at timestamptz,base_booking_revision text,proposal_fingerprint text);
create table booking_amendment_acceptances(business_id uuid,revision_id uuid,expires_at timestamptz,invalidated_at timestamptz,
 agreement_fingerprint text,displayed_summary_hash text,acceptance_method text,customer_id uuid,
 acceptance_reason text,method_details jsonb,actor_user_id uuid);
create table booking_amendment_financial_snapshots(business_id uuid,revision_id uuid,financial_fingerprint text,
 tax_snapshot jsonb);
create table booking_bundle_selections(id uuid primary key,business_id uuid,booking_id uuid,bundle_snapshot jsonb,
 selection_snapshot jsonb,rental_subtotal_cents int,addon_cents int);
create table mixed_checkout_payment_state(business_id uuid,booking_id uuid);
create table jobs(id uuid,business_id uuid,status text,is_deleted boolean,subtotal numeric,tax_amount numeric,
 discount_amount numeric,updated_at timestamptz,payment_status text);
create table rental_operations(id uuid default gen_random_uuid(),business_id uuid,booking_id uuid,status text,equipment_summary text,updated_at timestamptz);
create table rental_return_holds(business_id uuid,booking_id uuid);
create table invoices(id uuid default gen_random_uuid(),business_id uuid,job_id uuid,is_deleted boolean,status text,currency text,
 amount_paid_cents bigint,amount_refunded_cents bigint,grand_total_cents bigint,balance_due_cents bigint,document_discount_type text,
 subtotal_cents bigint,discount_total_cents bigint,tax_total_cents bigint,taxable_subtotal_cents bigint,updated_at timestamptz);
create table invoice_line_items(business_id uuid,invoice_id uuid,name_snapshot text,quantity numeric,unit_type_snapshot text,
 unit_price_cents bigint,discount_type text,discount_value bigint,line_discount_cents bigint,is_taxable boolean,
 tax_rate_basis_points int,line_subtotal_cents bigint,taxable_amount_cents bigint,tax_amount_cents bigint,
 line_total_cents bigint,tax_code_snapshot text,tax_provider_metadata jsonb,external_tax_calculation_id text,sort_order int);
create table invoice_fees(business_id uuid,invoice_id uuid,amount_cents bigint);
create table invoice_events(business_id uuid,invoice_id uuid,event_type text,actor_user_id uuid,metadata jsonb);
create table p0_booking_checkout_claims(business_id uuid,booking_id uuid,status text);
create table rental_deposit_checkout_attempts(business_id uuid,booking_id uuid,retired_at timestamptz);
create table payments(id uuid primary key default gen_random_uuid(),business_id uuid,booking_id uuid,job_id uuid,status text,provider_checkout_session_id text,
 provider text,provider_account_id text,provider_payment_intent_id text,amount_cents bigint default 0,refunded_amount_cents bigint default 0);
create table payment_attempts(business_id uuid,payment_id uuid,status text);
create table completed_job_payment_operations(business_id uuid,job_id uuid,status text);
create table booking_settings(business_id uuid,buffer_minutes int,timezone text);
create table inventory_items(id uuid primary key,business_id uuid,name text,active boolean,allow_quantity boolean,power_outlets_required int,stock_quantity int);
create table rental_power_profiles(business_id uuid,inventory_item_id uuid,state text);
create table inventory_item_booking_options(business_id uuid,inventory_item_id uuid,required boolean);
create table rental_listing_inventory_requirements(business_id uuid,listing_inventory_item_id uuid,resource_inventory_item_id uuid,quantity_required int);
create table booking_items(id uuid primary key default gen_random_uuid(),booking_id uuid,inventory_item_id uuid,
 rental_date date,quantity int,unit_price_cents int,status text,item_name_snapshot text);
create table booking_bundle_item_allocations(business_id uuid,booking_id uuid,booking_item_id uuid,inventory_item_id uuid,
 quantity int,allocated_rental_revenue_cents int,list_price_cents int);
create table booking_inventory_reservations(business_id uuid,booking_id uuid,booking_item_id uuid,listing_inventory_item_id uuid,
 resource_inventory_item_id uuid,quantity int,revenue_allocation_weight numeric,rental_starts_at timestamptz,rental_ends_at timestamptz);
create table booking_amendment_financial_adjustments(id uuid primary key default gen_random_uuid(),business_id uuid,
 amendment_id uuid,revision_id uuid unique,booking_id uuid,setup_principal_adjustment_cents bigint,minimum_adjustment_cents bigint,
 discount_adjustment_cents bigint,tax_adjustment_cents bigint,outstanding_adjustment_cents bigint,additional_amount_due_cents bigint,
 collected_overpayment_cents bigint,tax_reconciliation_status text,adjustment_snapshot jsonb);
create table booking_change_audit(booking_id uuid,business_id uuid,change_source text,change_type text,old_values jsonb,
 new_values jsonb,resulting_total_cents bigint,resulting_balance_due_cents bigint);
create table booking_amendment_transition_context(transaction_id bigint,revision_id uuid,from_status text,to_status text);
create table booking_amendment_revision_events(business_id uuid,revision_id uuid,amendment_id uuid,booking_id uuid,
 from_status text,to_status text,actor_user_id uuid);
create table stripe_tax_lifecycle_jobs(id uuid primary key default gen_random_uuid(),business_id uuid,booking_id uuid,
 connected_account_id text,kind text,source_id uuid,original_job_id uuid,calculation_id text,reference text unique,
 payload jsonb,status text,last_error text,unique(business_id,kind,source_id));
create function forward_tax_booking_fully_paid(uuid,uuid) returns boolean language sql as $$
 select balance_due_cents=0 and amount_paid_cents>=total_cents from bookings where business_id=$1 and id=$2
$$;
create function lock_booking_financial_operations(p_business uuid,p_booking uuid) returns void language plpgsql as $$
begin perform pg_advisory_xact_lock(hashtextextended('booking-financial:'||p_business||':'||p_booking,381));
 perform 1 from bookings where business_id=p_business and id=p_booking for update;
 if not found then raise exception 'missing booking'; end if; end $$;
-- The canonical capacity function below is copied from the existing inventory migration.
create table blocked_dates(inventory_item_id uuid,blocked_date date);
create table rental_return_receipts(booking_id uuid,outcome text);
create table booking_amendment_inventory_holds(business_id uuid,amendment_id uuid,resource_inventory_item_id uuid,
 quantity int,rental_starts_at timestamptz,rental_ends_at timestamptz);
create or replace function public.assert_rental_resource_available_except(
 p_business uuid,p_resource uuid,p_quantity bigint,p_start timestamptz,p_end timestamptz,p_buffer integer,p_exclude_booking uuid
) returns void language plpgsql set search_path=pg_catalog,public as $$
declare stock bigint; active boolean; reserved bigint; zone text;
begin
 if p_quantity<1 or p_start is null or p_end is null or p_end<=p_start then
  raise exception 'Invalid resource reservation.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_resource::text,0));
 select i.stock_quantity,i.active into stock,active from public.inventory_items i
 where i.id=p_resource and i.business_id=p_business;
 if not found or not active then raise exception 'Resource is unavailable.'; end if;
 select coalesce(timezone,'America/Phoenix') into zone from public.booking_settings where business_id=p_business;
 zone:=coalesce(zone,'America/Phoenix');
 if exists(select 1 from public.blocked_dates where inventory_item_id=p_resource
  and blocked_date between (p_start at time zone zone)::date and (p_end at time zone zone)::date)
 then raise exception 'Resource is blocked for this rental period.'; end if;
 select coalesce(sum(r.quantity),0) into reserved from public.booking_inventory_reservations r
 join public.bookings b on b.id=r.booking_id and b.business_id=r.business_id
 where r.business_id=p_business and r.resource_inventory_item_id=p_resource
  and (p_exclude_booking is null or r.booking_id<>p_exclude_booking)
  and (
   (b.status in ('pending_payment','paid','confirmed')
    and r.rental_starts_at<p_end+make_interval(mins=>coalesce(p_buffer,60))
    and r.rental_ends_at+make_interval(mins=>coalesce(p_buffer,60))>p_start)
   or (r.rental_starts_at<p_end+make_interval(mins=>coalesce(p_buffer,60))
    and not exists(select 1 from public.rental_return_receipts t where t.booking_id=b.id and t.outcome='returned')
    and exists(select 1 from public.rental_return_holds h where h.booking_id=b.id and h.business_id=b.business_id))
  );
 if exists(select 1 from public.booking_amendment_inventory_holds h
  join public.booking_amendments a on a.id=h.amendment_id and a.business_id=h.business_id
  where h.business_id=p_business and h.resource_inventory_item_id=p_resource
   and (p_exclude_booking is null or a.booking_id<>p_exclude_booking)
   and a.status in ('pending_payment','payment_processing') and a.expires_at>clock_timestamp()
   and h.rental_starts_at<p_end+make_interval(mins=>coalesce(p_buffer,60))
   and h.rental_ends_at+make_interval(mins=>coalesce(p_buffer,60))>p_start)
 then raise exception 'Resource is held for an active amendment.'; end if;
 if reserved+p_quantity>stock then raise exception 'Resource is already reserved for this rental period.'; end if;
end $$;
create function resolve_rental_date_price(uuid,uuid,date) returns jsonb language sql as $$ select '{"version":1}'::jsonb $$;
-- Proposal lifecycle helpers are stubbed here; commit consumes their persisted evidence.
create function create_booking_amendment_revision(uuid,uuid,uuid,text,text,jsonb,text) returns booking_amendment_revisions language plpgsql as $$
begin raise exception 'proposal helper not exercised in this fixture'; end $$;
create function transition_booking_amendment_revision(uuid,uuid,text,text) returns booking_amendment_revisions language plpgsql as $$
begin raise exception 'proposal helper not exercised in this fixture'; end $$;
create function persist_booking_amendment_financial_snapshot(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text)
 returns booking_amendment_financial_snapshots language plpgsql as $$ begin raise exception 'proposal helper not exercised in this fixture'; end $$;

-- Existing #39 adjustment triggers are exercised against the fixture.
create or replace function public.validate_booking_amendment_inventory() returns trigger
language plpgsql security definer set search_path=public as $$
declare
  booking_row public.bookings;
  reservation_row record;
  requested jsonb;
  resource_id uuid;
  requested_quantity integer;
  reserved_quantity integer;
  available_quantity integer;
  buffer_minutes integer;
begin
  select * into booking_row
  from public.bookings
  where id=new.booking_id and business_id=new.business_id
  for update;
  if not found then raise exception 'Amendment booking is unavailable' using errcode='23503'; end if;
  perform public.lock_booking_financial_operations(new.business_id,new.booking_id);

  -- Every amendment commit participates in the same resource lock domain as
  -- checkout reservation writers. This makes setup-only commits safe without
  -- releasing or recreating physical reservations.
  for reservation_row in
    select distinct resource_inventory_item_id
    from public.booking_inventory_reservations
    where business_id=new.business_id and booking_id=new.booking_id
      and resource_inventory_item_id is not null
    order by resource_inventory_item_id
  loop
    perform pg_advisory_xact_lock(hashtextextended(reservation_row.resource_inventory_item_id::text,0));
  end loop;
  perform 1 from public.booking_inventory_reservations
    where business_id=new.business_id and booking_id=new.booking_id for update;

  requested:=new.adjustment_snapshot->'inventoryDelta';
  if requested is null then return new; end if;
  if jsonb_typeof(requested)<>'array' then raise exception 'Inventory amendment evidence is malformed' using errcode='22023'; end if;
  select coalesce(settings.buffer_minutes,60) into buffer_minutes from public.booking_settings settings where settings.business_id=new.business_id;

  for resource_id,requested_quantity in
    select (entry->>'resourceInventoryItemId')::uuid,(entry->>'quantity')::integer
    from jsonb_array_elements(requested) entry
  loop
    if requested_quantity<0 then raise exception 'Inventory amendment quantity is invalid' using errcode='22023'; end if;
    perform pg_advisory_xact_lock(hashtextextended(resource_id::text,0));
    select coalesce(i.physical_quantity,0) into available_quantity
      from public.inventory_items i where i.id=resource_id and i.business_id=new.business_id for update;
    if not found then raise exception 'Inventory resource is unavailable' using errcode='23503'; end if;
    select coalesce(sum(r.quantity),0)::integer into reserved_quantity
      from public.booking_inventory_reservations r
      join public.bookings other_booking on other_booking.id=r.booking_id
      where r.business_id=new.business_id and r.resource_inventory_item_id=resource_id
        and r.booking_id<>new.booking_id
        and r.rental_starts_at<coalesce(booking_row.rental_ends_at,booking_row.rental_starts_at)+make_interval(mins=>buffer_minutes)
        and r.rental_ends_at+make_interval(mins=>buffer_minutes)>coalesce(booking_row.rental_starts_at,booking_row.rental_ends_at);
    if reserved_quantity+requested_quantity>available_quantity then
      raise exception 'Amendment inventory is no longer available' using errcode='23P01';
    end if;
  end loop;
  return new;
end $$;
create or replace function public.apply_ticket39_inventory_delta()
returns trigger language plpgsql security definer set search_path=public as $$
declare entry jsonb; resource_id uuid; v_booking_item_id uuid; listing_id uuid; requested_quantity integer; reservation_id uuid; starts_at timestamptz; ends_at timestamptz; allocation numeric;
begin
 for entry in select value from jsonb_array_elements(coalesce(new.adjustment_snapshot->'inventoryDelta','[]'::jsonb)) loop
   resource_id:=(entry->>'resourceInventoryItemId')::uuid;
   v_booking_item_id:=nullif(entry->>'bookingItemId','')::uuid;
   listing_id:=coalesce(nullif(entry->>'listingInventoryItemId','')::uuid,resource_id);
   requested_quantity:=(entry->>'quantity')::integer;
   starts_at:=coalesce(nullif(entry->>'rentalStartsAt','')::timestamptz,(select rental_starts_at from public.bookings where id=new.booking_id and business_id=new.business_id));
   ends_at:=coalesce(nullif(entry->>'rentalEndsAt','')::timestamptz,(select rental_ends_at from public.bookings where id=new.booking_id and business_id=new.business_id));
   allocation:=coalesce(nullif(entry->>'revenueAllocationWeight','')::numeric,1);
   if resource_id is null or v_booking_item_id is null or requested_quantity<0 then raise exception 'Inventory amendment evidence is incomplete' using errcode='22023'; end if;
   if not exists(select 1 from public.inventory_items where id=listing_id and business_id=new.business_id) or not exists(select 1 from public.inventory_items where id=resource_id and business_id=new.business_id) then raise exception 'Inventory amendment resource is outside the tenant' using errcode='42501'; end if;
   select r.id into reservation_id from public.booking_inventory_reservations r where r.business_id=new.business_id and r.booking_id=new.booking_id and r.booking_item_id=v_booking_item_id and r.resource_inventory_item_id=resource_id for update;
   if not found and requested_quantity>0 then
     if starts_at is null or ends_at is null or ends_at<=starts_at or allocation<=0 then raise exception 'Inventory amendment reservation evidence is incomplete' using errcode='22023'; end if;
     insert into public.booking_inventory_reservations(business_id,booking_id,booking_item_id,listing_inventory_item_id,resource_inventory_item_id,quantity,revenue_allocation_weight,rental_starts_at,rental_ends_at) values(new.business_id,new.booking_id,v_booking_item_id,listing_id,resource_id,requested_quantity,allocation,starts_at,ends_at);
   elsif requested_quantity=0 then delete from public.booking_inventory_reservations where business_id=new.business_id and booking_id=new.booking_id and booking_item_id=v_booking_item_id and resource_inventory_item_id=resource_id;
   else update public.booking_inventory_reservations set quantity=requested_quantity where id=reservation_id; end if;
 end loop;
 return new;
end $$;
create trigger booking_amendment_inventory_revalidation before insert on booking_amendment_financial_adjustments
 for each row execute function public.validate_booking_amendment_inventory();
create trigger ticket39_apply_inventory_delta after insert on booking_amendment_financial_adjustments
 for each row execute function public.apply_ticket39_inventory_delta();
