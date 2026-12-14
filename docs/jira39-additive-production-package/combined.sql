-- Jira #39 additive migration package; executes both migrations atomically.
-- Apply only after preflight.sql passes. Do not include the original eight-migration bundle.
begin;

-- BEGIN 20261211000300_ticket39_assisted_bundle_booking.sql
-- Atomic staff/mobile bundle booking.  The established bundle RPC performs
-- the locked inventory reservation and writes canonical bundle snapshots;
-- this wrapper adds assisted financial evidence in the same transaction.
create or replace function public.create_assisted_bundle_booking_v1(
  p_business_id uuid,
  p_request_key uuid,
  p_items jsonb,
  p_details jsonb,
  p_bundle_id uuid,
  p_line_allocations jsonb,
  p_bundle_snapshot jsonb,
  p_selection_snapshot jsonb,
  p_weekday_price_cents integer,
  p_upgrade_cents integer,
  p_addon_cents integer,
  p_rental_subtotal_cents integer
) returns table(booking_id uuid, booking_number bigint)
language plpgsql security definer set search_path=public as $$
declare
  v_created record;
  v_addon record;
  v_addon_id uuid;
  v_total bigint;
  v_request_hash text;
  v_addons jsonb := coalesce(p_details->'staffAddons',p_details->'addons','[]'::jsonb);
begin
  if p_business_id is null or p_request_key is null or p_bundle_id is null
     or jsonb_typeof(p_details)<>'object' or jsonb_typeof(p_items)<>'array'
     or jsonb_typeof(p_line_allocations)<>'array' or jsonb_typeof(v_addons)<>'array' then
    raise exception 'Assisted package booking request is invalid.' using errcode='22023';
  end if;
  if not exists(select 1 from public.rental_bundles b where b.id=p_bundle_id and b.business_id=p_business_id and b.status='published' and b.customer_visible) then
    raise exception 'This package is unavailable.' using errcode='22023';
  end if;
  if coalesce((p_details->>'subtotal')::bigint,-1)<0
     or coalesce((p_details->>'discount')::bigint,-1)<0
     or coalesce((p_details->>'delivery')::bigint,-1)<0
     or coalesce((p_details->>'tax')::bigint,-1)<0
     or coalesce((p_details->>'deposit')::bigint,-1)<0 then
    raise exception 'Assisted package amounts are invalid.' using errcode='22023';
  end if;
  v_total:=(p_details->>'subtotal')::bigint-(p_details->>'discount')::bigint
           +(p_details->>'delivery')::bigint+(p_details->>'tax')::bigint;
  if (p_details->>'deposit')::bigint>v_total then raise exception 'Assisted package deposit exceeds total.' using errcode='22023'; end if;
  v_request_hash:=md5(p_items::text||p_details::text||p_bundle_id::text||p_line_allocations::text);
  perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||p_request_key::text,0));
  select b.id as booking_id,b.booking_number,b.assisted_pricing_snapshot into v_created
    from public.bookings b where b.business_id=p_business_id and b.assisted_request_key=p_request_key;
  if found then
    if v_created.assisted_pricing_snapshot->>'requestHash' is distinct from v_request_hash then
      raise exception 'This request already created a booking with different package details.' using errcode='23505';
    end if;
    return query select v_created.booking_id,v_created.booking_number; return;
  end if;

  -- create_bundle_booking owns the canonical stock locks, conflict checks,
  -- bundle selection snapshot and revenue allocation inserts.  Any following
  -- failure rolls the reservation back with this transaction.
  select * into v_created from public.create_bundle_booking(
    p_business_id,p_bundle_id,p_items,p_line_allocations,
    jsonb_build_object('rentalDate',coalesce(p_details->>'rentalDate',p_details->'schedule'->>'eventDate'),'rentalEndDate',coalesce(p_details->>'rentalDate',p_details->'schedule'->>'pickupDate',p_details->'schedule'->>'eventDate'),
      'firstName',coalesce(p_details->>'firstName',p_details->'customer'->>'firstName'),
      'lastName',coalesce(p_details->>'lastName',p_details->'customer'->>'lastName'),
      'email',coalesce(p_details->>'email',p_details->'customer'->>'email'),
      'phone',coalesce(p_details->>'phone',p_details->'customer'->>'phone'),
      'startTime',coalesce(p_details->'schedule'->>'eventStartTime','09:00'),'endTime',coalesce(p_details->'schedule'->>'pickupTime','17:00'),
      'address',coalesce(p_details->>'address',p_details->'deliveryAddress'->>'address'),
      'city',coalesce(p_details->>'city',p_details->'deliveryAddress'->>'city'),'zipCode',coalesce(p_details->>'zip',p_details->'deliveryAddress'->>'zip'),'notes','Admin-assisted package booking'),
    p_bundle_snapshot,p_selection_snapshot,p_weekday_price_cents,p_upgrade_cents,p_addon_cents,p_rental_subtotal_cents
  );

  update public.bookings as booking set
    subtotal_cents=(p_details->>'subtotal')::integer,
    discount_cents=(p_details->>'discount')::integer,
    delivery_fee_cents=(p_details->>'delivery')::integer,
    tax_cents=(p_details->>'tax')::integer,
    total_cents=v_total::integer,
    deposit_cents=(p_details->>'deposit')::integer,
    balance_due_cents=(v_total-(p_details->>'deposit')::bigint)::integer,
    payment_request_expires_at=now()+interval '24 hours',
    assisted_request_key=p_request_key,
    tax_snapshot=coalesce(p_details->'taxSnapshot',booking.tax_snapshot),
    assisted_pricing_snapshot=jsonb_build_object(
      'version',1,'source','staff_assisted_package','requestHash',v_request_hash,
      'quoteFingerprint',p_details->>'quoteFingerprint','subtotalCents',(p_details->>'subtotal')::bigint,
      'discountCents',(p_details->>'discount')::bigint,'deliveryCents',(p_details->>'delivery')::bigint,
      'taxCents',(p_details->>'tax')::bigint,'totalCents',v_total,
      'depositCents',(p_details->>'deposit')::bigint,'taxSnapshot',p_details->'taxSnapshot',
      'setupService',p_details->'setupService','packageId',p_bundle_id,
      'staffAddons',v_addons)
  where booking.id=v_created.booking_id and booking.business_id=p_business_id;

  for v_addon in
    select catalog.*, (addon_entry.value->>'quantity')::integer as quantity,
      coalesce(nullif(tax_line.value->>'taxCents','')::integer,0) as addon_tax_cents
    from jsonb_array_elements(v_addons) as addon_entry(value)
    join public.job_addon_catalog as catalog
      on catalog.id=(addon_entry.value->>'catalogId')::uuid and catalog.business_id=p_business_id
    left join lateral jsonb_array_elements(coalesce(p_details->'taxSnapshot'->'lines','[]'::jsonb)) as tax_line(value)
      on tax_line.value->>'id'='addon:'||catalog.id::text
    where catalog.is_active and (catalog.visibility='admin_only' or (catalog.customer_visible and catalog.visibility='public_future'))
  loop
    if v_addon.quantity is null or v_addon.quantity<1 or v_addon.quantity>10000 then raise exception 'Booking add-ons are invalid.' using errcode='22023'; end if;
    insert into public.job_addons as inserted_addon(business_id,booking_id,catalog_id,origin,name_snapshot,description_snapshot,quantity,unit_price_cents,is_taxable,tax_rate_basis_points,subtotal_cents,tax_cents,total_cents)
      values(p_business_id,v_created.booking_id,v_addon.id,case when v_addon.visibility='admin_only' then 'admin' else 'customer' end,v_addon.name,v_addon.description,v_addon.quantity,v_addon.default_unit_price_cents,v_addon.is_taxable,0,v_addon.quantity*v_addon.default_unit_price_cents,v_addon.addon_tax_cents,v_addon.quantity*v_addon.default_unit_price_cents+v_addon.addon_tax_cents) returning inserted_addon.id into v_addon_id;
    insert into public.booking_charge_lines(business_id,booking_id,job_addon_id,line_type,name_snapshot,description_snapshot,quantity,unit_price_cents,subtotal_cents,tax_cents,total_cents)
      values(p_business_id,v_created.booking_id,v_addon_id,'job_addon',v_addon.name,v_addon.description,v_addon.quantity,v_addon.default_unit_price_cents,v_addon.quantity*v_addon.default_unit_price_cents,v_addon.addon_tax_cents,v_addon.quantity*v_addon.default_unit_price_cents+v_addon.addon_tax_cents);
  end loop;
  if (select count(*) from jsonb_array_elements(v_addons) as requested_addon(value))<>(select count(*) from public.job_addons as persisted_addon where persisted_addon.booking_id=v_created.booking_id) then
    raise exception 'One or more selected add-ons are unavailable.' using errcode='22023';
  end if;
  if coalesce((p_details->>'smsConsent')::boolean,false) then
    perform public.record_staff_booking_sms_consent(v_created.booking_id,true,p_details->>'smsDisclosure',p_details->>'smsDisclosureVersion');
  end if;
  return query select v_created.booking_id,v_created.booking_number;
end; $$;

revoke all on function public.create_assisted_bundle_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,integer,integer,integer) from public,anon,authenticated;
grant execute on function public.create_assisted_bundle_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,integer,integer,integer) to service_role;
-- END 20261211000300_ticket39_assisted_bundle_booking.sql

-- BEGIN 20261211000400_ticket39_setup_amendment_proposals.sql
-- Jira #39 setup amendments are durable, non-mutating proposals only.
-- They never enter payment/hold states and cannot change booking totals.

-- The installed amendment functions use digest() while pinning search_path to
-- public. Supabase installs pgcrypto in extensions; retain the function bodies,
-- SECURITY DEFINER setting and grants while making that trusted schema visible.
do $$
declare v_extension_schema text; v_name text; v_function oid; v_matches integer;
begin
 select n.nspname into v_extension_schema from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname='pgcrypto';
 if v_extension_schema is null or v_extension_schema not in ('public','extensions')
 then raise exception 'Jira #39 requires pgcrypto digest(bytea,text) in public or extensions' using errcode='0A000'; end if;
 if to_regprocedure(format('%I.digest(bytea,text)',v_extension_schema)) is null
 then raise exception 'Jira #39 requires pgcrypto digest(bytea,text) in public or extensions' using errcode='0A000'; end if;
 foreach v_name in array array[
   'create_booking_amendment_revision',
   'record_booking_amendment_acceptance_evidence',
   'commit_booking_amendment_setup_derived',
   'commit_booking_amendment_setup'
 ] loop
   select count(*),(array_agg(p.oid))[1] into v_matches,v_function from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname=v_name and p.prosecdef
     and pg_get_functiondef(p.oid) like '%digest(%';
   if v_matches<>1 then raise exception 'Expected one security-definer digest function for %, found %',v_name,v_matches using errcode='0A000'; end if;
   execute format('alter function %s set search_path to public, extensions',v_function::regprocedure);
   v_function:=null;
 end loop;
end $$;

alter table public.booking_amendments drop constraint if exists booking_amendments_amendment_type_check;
alter table public.booking_amendments add constraint booking_amendments_amendment_type_check
 check(amendment_type in ('add_items','proposal','reschedule','pricing_proposal','custom_pricing_proposal','setup_change'));
alter table public.booking_amendments drop constraint if exists booking_amendments_requested_items_check;
alter table public.booking_amendments add constraint booking_amendments_requested_items_check
 check(jsonb_typeof(requested_items)='array' and (jsonb_array_length(requested_items)>0 or amendment_type='setup_change'));
alter table public.booking_amendments drop constraint if exists booking_amendments_status_check;
alter table public.booking_amendments add constraint booking_amendments_status_check
 check(status in ('draft','previewed','awaiting_acceptance','ready_to_commit','committing','committed','recovery_required','rejected','expired','cancelled','pending_payment','payment_processing','applying','paid','applied','failed','application_failed','proposal_only'));

create or replace function public.create_ticket39_setup_amendment_proposal(
 p_business_id uuid,p_booking_id uuid,p_actor uuid,p_idempotency_key text,p_base_booking_revision text,
 p_normalized_proposal jsonb,p_original_setup jsonb,p_proposed_setup jsonb,
 p_original_financial jsonb,p_proposed_financial jsonb,p_tax_snapshot jsonb,p_financial_fingerprint text
) returns table(amendment_id uuid,revision_id uuid)
language plpgsql security definer set search_path=public as $$
declare
 b public.bookings%rowtype; a public.booking_amendments%rowtype; r public.booking_amendment_revisions%rowtype;
begin
 if auth.role()<>'service_role' or p_actor is null then raise exception 'Trusted staff proposal required' using errcode='42501'; end if;
 if jsonb_typeof(p_normalized_proposal)<>'object' or jsonb_typeof(p_original_setup)<>'object' or jsonb_typeof(p_proposed_setup)<>'object' or jsonb_typeof(p_original_financial)<>'object' or jsonb_typeof(p_proposed_financial)<>'object' or jsonb_typeof(p_tax_snapshot)<>'object' then raise exception 'Proposal evidence is invalid' using errcode='22023'; end if;
 select booking.* into b from public.bookings as booking where booking.id=p_booking_id and booking.business_id=p_business_id for update;
 if not found or b.status not in ('pending_payment','paid','confirmed') or b.updated_at::text<>p_base_booking_revision then raise exception 'Booking changed; refresh the setup preview' using errcode='40001'; end if;
 if (p_original_financial->>'total_cents')::bigint is distinct from b.total_cents::bigint or (p_original_financial->>'amount_paid_cents')::bigint is distinct from coalesce(b.amount_paid_cents,0)::bigint then raise exception 'Booking financial state changed; refresh the setup preview' using errcode='40001'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||':'||p_booking_id::text||':'||p_idempotency_key,0));
 select amendment.* into a from public.booking_amendments as amendment where amendment.business_id=p_business_id and amendment.booking_id=p_booking_id and amendment.idempotency_key=p_idempotency_key for update;
 if not found then
  insert into public.booking_amendments(business_id,booking_id,amendment_type,requested_items,pricing_snapshot,old_totals,new_totals,required_payment_cents,status,idempotency_key,expires_at,base_booking_revision,pricing_mode,actor_user_id,proposal_payload,proposal_fingerprint,fingerprint_version,preview_expires_at,acceptance_expires_at)
  values(p_business_id,p_booking_id,'setup_change','[]'::jsonb,jsonb_build_object('originalSetup',p_original_setup,'proposedSetup',p_proposed_setup,'financialFingerprint',p_financial_fingerprint),p_original_financial,p_proposed_financial,0,'proposal_only',p_idempotency_key,now()+interval '15 minutes',p_base_booking_revision,'custom',p_actor,p_normalized_proposal,p_financial_fingerprint,'proposal-v1',now()+interval '15 minutes',now()+interval '15 minutes') returning * into a;
 else
  if a.amendment_type<>'setup_change' or a.proposal_fingerprint<>p_financial_fingerprint then raise exception 'Idempotency key conflicts with another proposal' using errcode='23505'; end if;
 end if;
 r:=public.create_booking_amendment_revision(p_business_id,a.id,p_booking_id,p_base_booking_revision,'custom',p_normalized_proposal,p_idempotency_key);
 if r.status='draft' then r:=public.transition_booking_amendment_revision(p_business_id,r.id,'draft','previewed'); end if;
 if r.status='previewed' then r:=public.transition_booking_amendment_revision(p_business_id,r.id,'previewed','awaiting_acceptance'); end if;
 perform public.persist_booking_amendment_financial_snapshot(p_business_id,a.id,r.id,p_booking_id,p_original_setup,p_proposed_setup,p_original_financial,p_proposed_financial,p_tax_snapshot,p_financial_fingerprint);
 return query select a.id,r.id;
end $$;
revoke all on function public.create_ticket39_setup_amendment_proposal(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.create_ticket39_setup_amendment_proposal(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text) to service_role;
-- END 20261211000400_ticket39_setup_amendment_proposals.sql

notify pgrst,'reload schema';
commit;
