-- Jira #39 Release 2 atomic unapplied migration bundle.
-- Execute only after preflight passes. This bundle is transaction-wrapped.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

-- SOURCE: supabase/migrations/20261211000100_ticket39_setup_amendment_evidence.sql
-- Jira #39 Phase 5A: immutable setup-amendment evidence only.
-- This migration intentionally does not mutate bookings, invoices, payments,
-- reservations, fulfillment projections, or provider state.

create table if not exists public.booking_amendment_financial_snapshots(
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,
 amendment_id uuid not null,
 revision_id uuid not null,
 booking_id uuid not null,
 original_setup_snapshot jsonb not null default '{}'::jsonb check(jsonb_typeof(original_setup_snapshot)='object'),
 proposed_setup_snapshot jsonb not null default '{}'::jsonb check(jsonb_typeof(proposed_setup_snapshot)='object'),
 original_financial_snapshot jsonb not null default '{}'::jsonb check(jsonb_typeof(original_financial_snapshot)='object'),
 proposed_financial_snapshot jsonb not null default '{}'::jsonb check(jsonb_typeof(proposed_financial_snapshot)='object'),
 tax_snapshot jsonb not null default '{}'::jsonb check(jsonb_typeof(tax_snapshot)='object'),
 financial_fingerprint text not null check(financial_fingerprint ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default now(),
 unique(business_id,id), unique(business_id,revision_id),
 foreign key(business_id,amendment_id,revision_id,booking_id) references public.booking_amendment_revisions(business_id,amendment_id,id,booking_id) on delete restrict
);

create table if not exists public.booking_amendment_refund_intents(
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,
 amendment_id uuid not null,
 revision_id uuid not null,
 booking_id uuid not null,
 payment_id uuid,
 allocation_cents bigint not null check(allocation_cents>0),
 provider text not null check(length(trim(provider)) between 1 and 80),
 provider_idempotency_key text not null,
 status text not null default 'pending' check(status in ('pending','processing','succeeded','failed','manual_review','unknown')),
 provider_refund_id text,
 failure_reason text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(business_id,id), unique(business_id,revision_id,payment_id), unique(business_id,provider_idempotency_key),
 foreign key(business_id,amendment_id,revision_id,booking_id) references public.booking_amendment_revisions(business_id,amendment_id,id,booking_id) on delete restrict
);

create table if not exists public.booking_amendment_fulfillment_revisions(
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,
 amendment_id uuid not null,
 revision_id uuid not null,
 booking_id uuid not null,
 fulfillment_snapshot jsonb not null check(jsonb_typeof(fulfillment_snapshot)='object'),
 status text not null default 'pending' check(status in ('pending','applied','failed','manual_review')),
 applied_at timestamptz,
 failure_reason text,
 created_at timestamptz not null default now(),
 unique(business_id,id), unique(business_id,revision_id),
 foreign key(business_id,amendment_id,revision_id,booking_id) references public.booking_amendment_revisions(business_id,amendment_id,id,booking_id) on delete restrict
);

alter table public.booking_amendment_financial_snapshots enable row level security;
alter table public.booking_amendment_refund_intents enable row level security;
alter table public.booking_amendment_fulfillment_revisions enable row level security;
create policy "amendment financial evidence staff read" on public.booking_amendment_financial_snapshots for select to authenticated using(public.has_business_role(business_id,array['owner','admin','manager']));
create policy "amendment refund evidence staff read" on public.booking_amendment_refund_intents for select to authenticated using(public.has_business_role(business_id,array['owner','admin','manager']));
create policy "amendment fulfillment evidence staff read" on public.booking_amendment_fulfillment_revisions for select to authenticated using(public.has_business_role(business_id,array['owner','admin','manager']));
revoke all on public.booking_amendment_financial_snapshots,public.booking_amendment_refund_intents,public.booking_amendment_fulfillment_revisions from public,anon,authenticated,service_role;
grant select on public.booking_amendment_financial_snapshots,public.booking_amendment_refund_intents,public.booking_amendment_fulfillment_revisions to authenticated,service_role;


-- SOURCE: supabase/migrations/20261211000200_ticket39_amendment_evidence_write_paths.sql
-- Jira #39 Phase 5: guarded evidence write paths.
-- These functions persist evidence only. They do not commit booking changes,
-- alter invoices/payments/reservations, or call external providers.

create or replace function public.persist_booking_amendment_financial_snapshot(
 p_business_id uuid,p_amendment_id uuid,p_revision_id uuid,p_booking_id uuid,
 p_original_setup_snapshot jsonb,p_proposed_setup_snapshot jsonb,
 p_original_financial_snapshot jsonb,p_proposed_financial_snapshot jsonb,
 p_tax_snapshot jsonb,p_financial_fingerprint text
) returns public.booking_amendment_financial_snapshots
language plpgsql security definer set search_path=public as $$
declare v public.booking_amendment_financial_snapshots; r public.booking_amendment_revisions;
begin
 if auth.role()<>'service_role' then raise exception 'Financial amendment evidence requires trusted backend' using errcode='42501'; end if;
 if p_financial_fingerprint is null or p_financial_fingerprint !~ '^[0-9a-f]{64}$' then raise exception 'Financial fingerprint is invalid' using errcode='22023'; end if;
 if jsonb_typeof(p_original_setup_snapshot)<>'object' or jsonb_typeof(p_proposed_setup_snapshot)<>'object' or jsonb_typeof(p_original_financial_snapshot)<>'object' or jsonb_typeof(p_proposed_financial_snapshot)<>'object' or jsonb_typeof(p_tax_snapshot)<>'object' then raise exception 'Financial evidence snapshots must be objects' using errcode='22023'; end if;
 select * into r from public.booking_amendment_revisions where business_id=p_business_id and id=p_revision_id and amendment_id=p_amendment_id and booking_id=p_booking_id for update;
 if not found or r.status not in ('draft','previewed','awaiting_acceptance','ready_to_commit') then raise exception 'Amendment revision is unavailable for financial evidence' using errcode='23514'; end if;
 select * into v from public.booking_amendment_financial_snapshots where business_id=p_business_id and revision_id=p_revision_id for update;
 if found then
  if v.financial_fingerprint<>p_financial_fingerprint then raise exception 'Conflicting financial evidence retry' using errcode='23505'; end if;
  return v;
 end if;
 insert into public.booking_amendment_financial_snapshots(business_id,amendment_id,revision_id,booking_id,original_setup_snapshot,proposed_setup_snapshot,original_financial_snapshot,proposed_financial_snapshot,tax_snapshot,financial_fingerprint)
 values(p_business_id,p_amendment_id,p_revision_id,p_booking_id,p_original_setup_snapshot,p_proposed_setup_snapshot,p_original_financial_snapshot,p_proposed_financial_snapshot,p_tax_snapshot,p_financial_fingerprint) returning * into v;
 return v;
end $$;

create or replace function public.create_booking_amendment_refund_intent(
 p_business_id uuid,p_amendment_id uuid,p_revision_id uuid,p_booking_id uuid,
 p_payment_id uuid,p_allocation_cents bigint,p_provider text,p_provider_idempotency_key text
) returns public.booking_amendment_refund_intents
language plpgsql security definer set search_path=public as $$
declare v public.booking_amendment_refund_intents; r public.booking_amendment_revisions;
begin
 if auth.role()<>'service_role' then raise exception 'Refund intent creation requires trusted backend' using errcode='42501'; end if;
 if p_allocation_cents<=0 or length(trim(coalesce(p_provider,'')))=0 or length(trim(coalesce(p_provider_idempotency_key,'')))=0 then raise exception 'Refund intent is invalid' using errcode='22023'; end if;
 select * into r from public.booking_amendment_revisions where business_id=p_business_id and id=p_revision_id and amendment_id=p_amendment_id and booking_id=p_booking_id for update;
 if not found or r.status not in ('ready_to_commit','committing','committed') then raise exception 'Amendment revision is not refund eligible' using errcode='23514'; end if;
 if not exists(select 1 from public.booking_amendment_financial_snapshots where business_id=p_business_id and revision_id=p_revision_id) then raise exception 'Financial evidence is required before refund intent creation' using errcode='23514'; end if;
 select * into v from public.booking_amendment_refund_intents where business_id=p_business_id and provider_idempotency_key=p_provider_idempotency_key for update;
 if found then
  if v.revision_id<>p_revision_id or v.allocation_cents<>p_allocation_cents or v.payment_id is distinct from p_payment_id then raise exception 'Conflicting refund intent retry' using errcode='23505'; end if;
  return v;
 end if;
 insert into public.booking_amendment_refund_intents(business_id,amendment_id,revision_id,booking_id,payment_id,allocation_cents,provider,provider_idempotency_key)
 values(p_business_id,p_amendment_id,p_revision_id,p_booking_id,p_payment_id,p_allocation_cents,trim(p_provider),trim(p_provider_idempotency_key)) returning * into v;
 return v;
end $$;

create or replace function public.persist_booking_amendment_fulfillment_revision(
 p_business_id uuid,p_amendment_id uuid,p_revision_id uuid,p_booking_id uuid,p_fulfillment_snapshot jsonb
) returns public.booking_amendment_fulfillment_revisions
language plpgsql security definer set search_path=public as $$
declare v public.booking_amendment_fulfillment_revisions; r public.booking_amendment_revisions;
begin
 if auth.role()<>'service_role' then raise exception 'Fulfillment evidence requires trusted backend' using errcode='42501'; end if;
 if jsonb_typeof(p_fulfillment_snapshot)<>'object' then raise exception 'Fulfillment snapshot must be an object' using errcode='22023'; end if;
 select * into r from public.booking_amendment_revisions where business_id=p_business_id and id=p_revision_id and amendment_id=p_amendment_id and booking_id=p_booking_id for update;
 if not found or r.status not in ('ready_to_commit','committing','committed') then raise exception 'Amendment revision is not fulfillment eligible' using errcode='23514'; end if;
 select * into v from public.booking_amendment_fulfillment_revisions where business_id=p_business_id and revision_id=p_revision_id for update;
 if found then return v; end if;
 insert into public.booking_amendment_fulfillment_revisions(business_id,amendment_id,revision_id,booking_id,fulfillment_snapshot) values(p_business_id,p_amendment_id,p_revision_id,p_booking_id,p_fulfillment_snapshot) returning * into v;
 return v;
end $$;

revoke all on function public.persist_booking_amendment_financial_snapshot(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text) from public,anon,authenticated;
revoke all on function public.create_booking_amendment_refund_intent(uuid,uuid,uuid,uuid,uuid,bigint,text,text) from public,anon,authenticated;
revoke all on function public.persist_booking_amendment_fulfillment_revision(uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.persist_booking_amendment_financial_snapshot(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text) to service_role;
grant execute on function public.create_booking_amendment_refund_intent(uuid,uuid,uuid,uuid,uuid,bigint,text,text) to service_role;
grant execute on function public.persist_booking_amendment_fulfillment_revision(uuid,uuid,uuid,uuid,jsonb) to service_role;

-- SOURCE: supabase/migrations/20261210000800_ticket39_atomic_setup_amendment_commit.sql
-- Jira #39 Phase 5: atomic setup-amendment commit.
-- Requires a server-created, verified tax/financial snapshot. Provider calls
-- remain outside this transaction; this function creates only durable intents.

create table if not exists public.booking_amendment_financial_adjustments(
 id uuid primary key default gen_random_uuid(), business_id uuid not null,
 amendment_id uuid not null, revision_id uuid not null, booking_id uuid not null,
 invoice_id uuid, setup_principal_adjustment_cents bigint not null,
 minimum_adjustment_cents bigint not null, discount_adjustment_cents bigint not null,
 tax_adjustment_cents bigint not null, outstanding_adjustment_cents bigint not null,
 additional_amount_due_cents bigint not null check(additional_amount_due_cents>=0),
 collected_overpayment_cents bigint not null check(collected_overpayment_cents>=0),
 tax_reconciliation_status text not null check(tax_reconciliation_status in ('verified','reconciliation_required')),
 adjustment_snapshot jsonb not null check(jsonb_typeof(adjustment_snapshot)='object'),
 created_at timestamptz not null default now(),
 unique(business_id,id),unique(business_id,revision_id),
 foreign key(business_id,amendment_id,revision_id,booking_id) references public.booking_amendment_revisions(business_id,amendment_id,id,booking_id) on delete restrict
);
alter table public.booking_amendment_financial_adjustments enable row level security;
create policy "amendment adjustments staff read" on public.booking_amendment_financial_adjustments for select to authenticated using(public.has_business_role(business_id,array['owner','admin','manager']));
revoke all on public.booking_amendment_financial_adjustments from public,anon,authenticated,service_role;
grant select on public.booking_amendment_financial_adjustments to authenticated,service_role;

create or replace function public.commit_booking_amendment_setup(
 p_business_id uuid,p_amendment_id uuid,p_revision_id uuid,p_booking_id uuid,
 p_new_subtotal_cents bigint,p_new_discount_cents bigint,p_new_tax_cents bigint,
 p_new_total_cents bigint,p_new_balance_due_cents bigint,p_new_tax_snapshot jsonb,
 p_financial_fingerprint text,p_adjustment_snapshot jsonb,p_fulfillment_snapshot jsonb,
 p_setup_principal_adjustment_cents bigint,p_minimum_adjustment_cents bigint,
 p_discount_adjustment_cents bigint,p_tax_adjustment_cents bigint,
 p_outstanding_adjustment_cents bigint,p_additional_amount_due_cents bigint,
 p_collected_overpayment_cents bigint,p_tax_reconciliation_status text,
 p_provider text default null,p_payment_id uuid default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.booking_amendment_revisions; b public.bookings; a public.booking_amendment_financial_adjustments; f public.booking_amendment_fulfillment_revisions; ri public.booking_amendment_refund_intents; v_actor uuid:=auth.uid(); v_result jsonb;
begin
 if auth.role()<>'service_role' then raise exception 'Setup amendment commit requires trusted backend' using errcode='42501'; end if;
 if p_tax_reconciliation_status<>'verified' then raise exception 'Authoritative tax reconciliation is required' using errcode='23514'; end if;
 if p_new_subtotal_cents<0 or p_new_discount_cents<0 or p_new_tax_cents<0 or p_new_total_cents<0 or p_new_balance_due_cents<0 or p_additional_amount_due_cents<0 or p_collected_overpayment_cents<0 then raise exception 'Financial amounts are invalid' using errcode='22023'; end if;
 if jsonb_typeof(p_new_tax_snapshot)<>'object' or jsonb_typeof(p_adjustment_snapshot)<>'object' or jsonb_typeof(p_fulfillment_snapshot)<>'object' then raise exception 'Amendment snapshots must be objects' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||':'||p_booking_id::text||':'||p_revision_id::text,0));
 select * into r from public.booking_amendment_revisions where business_id=p_business_id and id=p_revision_id and amendment_id=p_amendment_id and booking_id=p_booking_id for update;
 if not found then raise exception 'Amendment revision identity mismatch' using errcode='23503'; end if;
 if r.status='committed' then
  select jsonb_build_object('committed',true,'revision_id',r.id,'adjustment_id',x.id) into v_result from public.booking_amendment_financial_adjustments x where x.business_id=p_business_id and x.revision_id=r.id;
  return coalesce(v_result,jsonb_build_object('committed',true,'revision_id',r.id));
 end if;
 if r.status<>'ready_to_commit' or r.preview_expires_at<=now() then raise exception 'Amendment revision is stale or not ready to commit' using errcode='40001'; end if;
 if not exists(select 1 from public.booking_amendment_acceptances x where x.business_id=p_business_id and x.revision_id=r.id and x.agreement_fingerprint=encode(digest(convert_to(r.proposal_fingerprint||':'||x.displayed_summary_hash,'utf8'),'sha256'),'hex') and x.expires_at>now() and x.invalidated_at is null) and p_additional_amount_due_cents>0 then raise exception 'Valid customer acceptance is required' using errcode='42501'; end if;
 select * into b from public.bookings where business_id=p_business_id and id=p_booking_id for update;
 if not found then raise exception 'Booking identity mismatch' using errcode='23503'; end if;
 select * into a from public.booking_amendment_financial_adjustments where business_id=p_business_id and revision_id=r.id for update;
 if found then return jsonb_build_object('committed',false,'adjustment_id',a.id,'reason','idempotent evidence exists'); end if;
 insert into public.booking_amendment_financial_adjustments(business_id,amendment_id,revision_id,booking_id,setup_principal_adjustment_cents,minimum_adjustment_cents,discount_adjustment_cents,tax_adjustment_cents,outstanding_adjustment_cents,additional_amount_due_cents,collected_overpayment_cents,tax_reconciliation_status,adjustment_snapshot)
 values(p_business_id,p_amendment_id,p_revision_id,p_booking_id,p_setup_principal_adjustment_cents,p_minimum_adjustment_cents,p_discount_adjustment_cents,p_tax_adjustment_cents,p_outstanding_adjustment_cents,p_additional_amount_due_cents,p_collected_overpayment_cents,p_tax_reconciliation_status,p_adjustment_snapshot) returning * into a;
 update public.bookings set subtotal_cents=p_new_subtotal_cents,discount_cents=p_new_discount_cents,tax_cents=p_new_tax_cents,total_cents=p_new_total_cents,balance_due_cents=p_new_balance_due_cents,tax_snapshot=p_new_tax_snapshot,updated_at=now() where id=b.id and business_id=p_business_id;
 insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,old_values,new_values,resulting_total_cents,resulting_balance_due_cents) values(b.id,p_business_id,'system','setup_amendment_committed',jsonb_build_object('subtotal_cents',b.subtotal_cents,'discount_cents',b.discount_cents,'tax_cents',b.tax_cents,'total_cents',b.total_cents,'balance_due_cents',b.balance_due_cents),jsonb_build_object('amendment_id',p_amendment_id,'revision_id',p_revision_id,'financial_fingerprint',p_financial_fingerprint),p_new_total_cents,p_new_balance_due_cents);
 insert into public.booking_amendment_fulfillment_revisions(business_id,amendment_id,revision_id,booking_id,fulfillment_snapshot,status) values(p_business_id,p_amendment_id,p_revision_id,p_booking_id,p_fulfillment_snapshot,'pending') returning * into f;
 if p_collected_overpayment_cents>0 then
  if p_provider is null or p_payment_id is null then raise exception 'Collected overpayment requires a supported payment allocation' using errcode='23514'; end if;
  insert into public.booking_amendment_refund_intents(business_id,amendment_id,revision_id,booking_id,payment_id,allocation_cents,provider,provider_idempotency_key) values(p_business_id,p_amendment_id,p_revision_id,p_booking_id,p_payment_id,p_collected_overpayment_cents,p_provider,encode(digest(p_business_id::text||':'||p_booking_id::text||':'||p_revision_id::text||':'||p_payment_id::text,'sha256'),'hex')) returning * into ri;
 end if;
 insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status) values(txid_current(),r.id,r.status,'committing');
 update public.booking_amendment_revisions set status='committing' where id=r.id;
 delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id;
 insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status) values(txid_current(),r.id,'committing','committed');
 update public.booking_amendment_revisions set status='committed' where id=r.id;
 delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id;
 insert into public.booking_amendment_revision_events(business_id,revision_id,amendment_id,booking_id,from_status,to_status,actor_user_id) values(p_business_id,r.id,p_amendment_id,p_booking_id,'ready_to_commit','committed',v_actor);
 return jsonb_build_object('committed',true,'adjustment_id',a.id,'fulfillment_revision_id',f.id,'refund_intent_id',ri.id);
end $$;

revoke all on function public.commit_booking_amendment_setup(uuid,uuid,uuid,uuid,bigint,bigint,bigint,bigint,bigint,jsonb,text,jsonb,jsonb,bigint,bigint,bigint,bigint,bigint,bigint,bigint,text,text,uuid) from public,anon,authenticated;
grant execute on function public.commit_booking_amendment_setup(uuid,uuid,uuid,uuid,bigint,bigint,bigint,bigint,bigint,jsonb,text,jsonb,jsonb,bigint,bigint,bigint,bigint,bigint,bigint,bigint,text,text,uuid) to service_role;

-- SOURCE: supabase/migrations/20261210000900_ticket39_amendment_inventory_revalidation.sql
-- Jira #39 Phase 5: reuse the shared rental-inventory locking contract.
-- The trigger runs inside commit_booking_amendment_setup's transaction. It
-- intentionally does not recreate reservations for setup-only amendments.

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
  select coalesce(buffer_minutes,60) into buffer_minutes from public.booking_settings where business_id=new.business_id;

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

drop trigger if exists booking_amendment_inventory_revalidation on public.booking_amendment_financial_adjustments;
create trigger booking_amendment_inventory_revalidation
before insert on public.booking_amendment_financial_adjustments
for each row execute function public.validate_booking_amendment_inventory();

revoke all on function public.validate_booking_amendment_inventory() from public,anon,authenticated;
grant execute on function public.validate_booking_amendment_inventory() to service_role;

-- SOURCE: supabase/migrations/20261210001000_ticket39_shared_financial_lock.sql
-- Jira #39 Phase 5: shared booking financial-operation lock domain.

create or replace function public.lock_booking_financial_operations(p_business_id uuid,p_booking_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.role() not in ('service_role','authenticated') then raise exception 'Financial operation lock requires an authenticated backend' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('booking-financial:'||p_business_id::text||':'||p_booking_id::text,381));
 perform 1 from public.bookings where id=p_booking_id and business_id=p_business_id for update;
 if not found then raise exception 'Booking is unavailable for financial operation' using errcode='23503'; end if;
end $$;

revoke all on function public.lock_booking_financial_operations(uuid,uuid) from public,anon,authenticated;
grant execute on function public.lock_booking_financial_operations(uuid,uuid) to service_role;

-- SOURCE: supabase/migrations/20261210001100_ticket39_refund_claim_and_payment_lock.sql
-- Jira #39 Phase 5: durable claim boundaries for collection and refunds.

-- Recreate the existing claim RPC with the shared booking lock inside the same
-- transaction that creates the payment operation and payment attempt.
create or replace function public.claim_completed_job_payment_operation(
 p_business_id uuid,p_job_id uuid,p_invoice_id uuid,p_provider_account_id text,p_obligation_key text,
 p_customer_id uuid,p_payment_method_id uuid,p_amount_cents bigint,p_currency text
) returns table(operation_id uuid,payment_id uuid,payment_attempt_id uuid,local_idempotency_key text,stripe_idempotency_key text,status text,safe_retry_until timestamptz)
language plpgsql security definer set search_path=public as $$
declare v_operation public.completed_job_payment_operations%rowtype; v_invoice public.invoices%rowtype; v_payment uuid; v_attempt uuid; v_key text;
begin
 if auth.role()<>'service_role' then raise exception 'Service role is required' using errcode='42501'; end if;
 if p_amount_cents<=0 or nullif(trim(p_obligation_key),'') is null or nullif(trim(p_provider_account_id),'') is null then raise exception 'Invalid payment operation' using errcode='22023'; end if;
 perform public.lock_booking_financial_operations(p_business_id,(select b.id from public.bookings b where b.business_id=p_business_id and b.job_id=p_job_id limit 1));
 select * into v_invoice from public.invoices where id=p_invoice_id and business_id=p_business_id and not is_deleted for update;
 if not found or v_invoice.job_id is distinct from p_job_id then raise exception 'Invoice obligation not found' using errcode='P0002'; end if;
 select * into v_operation from public.completed_job_payment_operations where business_id=p_business_id and invoice_id=p_invoice_id and provider_account_id=p_provider_account_id and obligation_key=p_obligation_key for update;
 if found then return query select v_operation.id,v_operation.payment_id,v_operation.payment_attempt_id,v_operation.local_idempotency_key,v_operation.stripe_idempotency_key,v_operation.status,v_operation.safe_retry_until; return; end if;
 v_operation.id:=gen_random_uuid(); v_payment:=gen_random_uuid(); v_attempt:=gen_random_uuid(); v_key:='completed-job-operation:'||v_operation.id::text;
 insert into public.payments(id,business_id,customer_id,invoice_id,job_id,provider,provider_account_id,amount_cents,status,idempotency_key,payment_method_type,currency,net_amount_cents) values(v_payment,p_business_id,p_customer_id,p_invoice_id,p_job_id,'stripe',p_provider_account_id,p_amount_cents,'pending',v_key,'card',upper(p_currency),0);
 insert into public.payment_attempts(id,business_id,invoice_id,payment_id,payment_method_id,attempt_number,idempotency_key,status) values(v_attempt,p_business_id,p_invoice_id,v_payment,p_payment_method_id,1,v_key,'pending');
 insert into public.completed_job_payment_operations(id,business_id,job_id,invoice_id,provider_account_id,obligation_key,payment_id,payment_attempt_id,local_idempotency_key,stripe_idempotency_key) values(v_operation.id,p_business_id,p_job_id,p_invoice_id,p_provider_account_id,p_obligation_key,v_payment,v_attempt,v_key,v_key);
 return query select v_operation.id,v_payment,v_attempt,v_key,v_key,'ready'::text,now()+interval '24 hours';
end $$;

create or replace function public.claim_booking_amendment_refund_intent(p_business_id uuid,p_intent_id uuid)
returns table(intent_id uuid,payment_id uuid,allocation_cents bigint,provider text,provider_idempotency_key text,status text,manual_review boolean)
language plpgsql security definer set search_path=public as $$
declare i public.booking_amendment_refund_intents%rowtype; p public.payments%rowtype; used bigint; available bigint;
begin
 if auth.role()<>'service_role' then raise exception 'Service role is required' using errcode='42501'; end if;
 select * into i from public.booking_amendment_refund_intents where id=p_intent_id and business_id=p_business_id for update;
 if not found then raise exception 'Refund intent not found' using errcode='P0002'; end if;
 perform public.lock_booking_financial_operations(p_business_id,i.booking_id);
 select * into p from public.payments where id=i.payment_id and business_id=p_business_id for update;
 if not found or p.status not in ('succeeded','partially_refunded','refunded') then
  update public.booking_amendment_refund_intents set status='manual_review',failure_reason='Collected payment is unavailable',updated_at=now() where id=i.id;
  return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,'manual_review'::text,true; return;
 end if;
 select coalesce(sum(amount_cents),0)::bigint into used from public.payment_refunds where business_id=p_business_id and payment_id=p.id and status in ('pending','requires_action','succeeded');
 available:=greatest(0,p.amount_cents-coalesce(p.refunded_amount_cents,0)-used);
 if i.allocation_cents>available then
  update public.booking_amendment_refund_intents set status='manual_review',failure_reason='Refund allocation exceeds collected refundable payment capacity',updated_at=now() where id=i.id;
  return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,'manual_review'::text,true; return;
 end if;
 insert into public.payment_refunds(id,business_id,payment_id,idempotency_key,amount_cents,status,refund_method,reason,internal_notes)
 values(i.id,p_business_id,p.id,i.provider_idempotency_key,i.allocation_cents,'pending','provider','Automatic setup amendment refund','Linked to booking amendment refund intent')
 on conflict (id) do nothing;
 if i.status in ('succeeded','processing') then return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,i.status,false; return; end if;
 update public.booking_amendment_refund_intents set status='processing',updated_at=now() where id=i.id;
 return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,'processing'::text,false;
end $$;

revoke all on function public.claim_booking_amendment_refund_intent(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_booking_amendment_refund_intent(uuid,uuid) to service_role;

-- SOURCE: supabase/migrations/20261210001200_ticket39_server_derived_amendment_commit.sql
-- Jira #39 Phase 5: server-derived amendment commit boundary.
-- Callers provide identities only. Financial values are read from accepted,
-- immutable evidence and never accepted from the client.

create or replace function public.commit_booking_amendment_setup_derived(
 p_business_id uuid,p_amendment_id uuid,p_revision_id uuid,p_booking_id uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.booking_amendment_revisions; s public.booking_amendment_financial_snapshots; a public.booking_amendment_acceptances; f public.booking_amendment_fulfillment_revisions; proposed jsonb; value text; fingerprint text;
 subtotal bigint; discount bigint; tax bigint; total bigint; balance bigint; setup bigint; minimum bigint; refund bigint; due bigint; overpayment bigint; tax_snapshot jsonb; adjustment jsonb; fulfillment jsonb;
begin
 if auth.role()<>'service_role' then raise exception 'Trusted backend is required' using errcode='42501'; end if;
 perform public.lock_booking_financial_operations(p_business_id,p_booking_id);
 select * into r from public.booking_amendment_revisions where business_id=p_business_id and id=p_revision_id and amendment_id=p_amendment_id and booking_id=p_booking_id for update;
 if not found or r.status not in ('awaiting_acceptance','ready_to_commit') or r.preview_expires_at<=now() then raise exception 'Amendment revision is stale or unavailable' using errcode='40001'; end if;
 select * into a from public.booking_amendment_acceptances where business_id=p_business_id and revision_id=r.id and expires_at>now() and invalidated_at is null for update;
 if not found then raise exception 'Accepted amendment evidence is required' using errcode='42501'; end if;
 fingerprint:=encode(digest(convert_to(r.proposal_fingerprint||':'||a.displayed_summary_hash,'utf8'),'sha256'),'hex');
 if a.agreement_fingerprint<>fingerprint then raise exception 'Amendment acceptance fingerprint mismatch' using errcode='22023'; end if;
 select * into s from public.booking_amendment_financial_snapshots where business_id=p_business_id and revision_id=r.id for update;
 if not found then raise exception 'Accepted financial evidence is incomplete' using errcode='23514'; end if;
 proposed:=s.proposed_financial_snapshot;
 value:=proposed->>'subtotal_cents'; if value is null then raise exception 'Accepted subtotal evidence is incomplete' using errcode='23514'; end if; subtotal:=value::bigint;
 value:=proposed->>'discount_cents'; if value is null then raise exception 'Accepted discount evidence is incomplete' using errcode='23514'; end if; discount:=value::bigint;
 value:=proposed->>'tax_cents'; if value is null then raise exception 'Accepted tax evidence is incomplete' using errcode='23514'; end if; tax:=value::bigint;
 value:=proposed->>'total_cents'; if value is null then raise exception 'Accepted total evidence is incomplete' using errcode='23514'; end if; total:=value::bigint;
 value:=proposed->>'balance_due_cents'; if value is null then raise exception 'Accepted balance evidence is incomplete' using errcode='23514'; end if; balance:=value::bigint;
 value:=coalesce(proposed->>'setup_principal_cents',proposed->>'setup_principal_adjustment_cents'); if value is null then raise exception 'Accepted setup evidence is incomplete' using errcode='23514'; end if; setup:=value::bigint;
 value:=coalesce(proposed->>'minimum_adjustment_cents',proposed->>'minimum_charge_adjustment_cents'); if value is null then raise exception 'Accepted minimum evidence is incomplete' using errcode='23514'; end if; minimum:=value::bigint;
 value:=coalesce(proposed->>'additional_amount_due_cents','0'); due:=value::bigint;
 value:=coalesce(proposed->>'collected_overpayment_cents','0'); overpayment:=value::bigint;
 value:=coalesce(proposed->>'refund_cents','0'); refund:=value::bigint;
 tax_snapshot:=s.tax_snapshot; if jsonb_typeof(tax_snapshot)<>'object' then raise exception 'Accepted tax evidence is invalid' using errcode='23514'; end if;
 adjustment:=jsonb_build_object('subtotal_delta_cents',subtotal-(s.original_financial_snapshot->>'subtotal_cents')::bigint,'discount_delta_cents',discount-(s.original_financial_snapshot->>'discount_cents')::bigint,'tax_delta_cents',tax-(s.original_financial_snapshot->>'tax_cents')::bigint,'total_delta_cents',total-(s.original_financial_snapshot->>'total_cents')::bigint,'setup_principal_adjustment_cents',setup,'minimum_adjustment_cents',minimum,'refund_cents',refund);
 fulfillment:=coalesce((select fulfillment_snapshot from public.booking_amendment_fulfillment_revisions where business_id=p_business_id and revision_id=r.id),'{}'::jsonb);
 return public.commit_booking_amendment_setup(p_business_id,p_amendment_id,p_revision_id,p_booking_id,subtotal,discount,tax,total,balance,tax_snapshot,s.financial_fingerprint,adjustment,fulfillment,setup,minimum,0,tax-(s.original_financial_snapshot->>'tax_cents')::bigint,total-(s.original_financial_snapshot->>'total_cents')::bigint,due,overpayment,'verified',null,null);
end $$;

revoke all on function public.commit_booking_amendment_setup_derived(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.commit_booking_amendment_setup_derived(uuid,uuid,uuid,uuid) to service_role;

-- SOURCE: supabase/migrations/20261210001300_ticket39_production_compatibility_remediation.sql
-- Jira #39: forward-only production compatibility remediation.
-- This migration does not rewrite prior migration identities. It hardens the
-- derived commit boundary, preserves non-rental collection, excludes a claim's
-- own ledger row from refund capacity, and applies committed fulfillment.

create or replace function public.claim_completed_job_payment_operation(
 p_business_id uuid,p_job_id uuid,p_invoice_id uuid,p_provider_account_id text,p_obligation_key text,
 p_customer_id uuid,p_payment_method_id uuid,p_amount_cents bigint,p_currency text
) returns table(operation_id uuid,payment_id uuid,payment_attempt_id uuid,local_idempotency_key text,stripe_idempotency_key text,status text,safe_retry_until timestamptz)
language plpgsql security definer set search_path=public as $$
declare v_operation public.completed_job_payment_operations%rowtype; v_invoice public.invoices%rowtype; v_booking_id uuid; v_payment uuid; v_attempt uuid; v_key text;
begin
 if auth.role()<>'service_role' then raise exception 'Service role is required' using errcode='42501'; end if;
 if p_amount_cents<=0 or nullif(trim(p_obligation_key),'') is null or nullif(trim(p_provider_account_id),'') is null then raise exception 'Invalid payment operation' using errcode='22023'; end if;
 select * into v_invoice from public.invoices where id=p_invoice_id and business_id=p_business_id and not is_deleted for update;
 if not found or v_invoice.job_id is distinct from p_job_id then raise exception 'Invoice obligation not found' using errcode='P0002'; end if;
 select id into v_booking_id from public.bookings where business_id=p_business_id and job_id=p_job_id order by created_at desc limit 1;
 if v_booking_id is not null then perform public.lock_booking_financial_operations(p_business_id,v_booking_id); end if;
 select * into v_operation from public.completed_job_payment_operations where business_id=p_business_id and invoice_id=p_invoice_id and provider_account_id=p_provider_account_id and obligation_key=p_obligation_key for update;
 if found then return query select v_operation.id,v_operation.payment_id,v_operation.payment_attempt_id,v_operation.local_idempotency_key,v_operation.stripe_idempotency_key,v_operation.status,v_operation.safe_retry_until; return; end if;
 v_operation.id:=gen_random_uuid(); v_payment:=gen_random_uuid(); v_attempt:=gen_random_uuid(); v_key:='completed-job-operation:'||v_operation.id::text;
 insert into public.payments(id,business_id,customer_id,invoice_id,job_id,provider,provider_account_id,amount_cents,status,idempotency_key,payment_method_type,currency,net_amount_cents) values(v_payment,p_business_id,p_customer_id,p_invoice_id,p_job_id,'stripe',p_provider_account_id,p_amount_cents,'pending',v_key,'card',upper(p_currency),0);
 insert into public.payment_attempts(id,business_id,invoice_id,payment_id,payment_method_id,attempt_number,idempotency_key,status) values(v_attempt,p_business_id,p_invoice_id,v_payment,p_payment_method_id,1,v_key,'pending');
 insert into public.completed_job_payment_operations(id,business_id,job_id,invoice_id,provider_account_id,obligation_key,payment_id,payment_attempt_id,local_idempotency_key,stripe_idempotency_key) values(v_operation.id,p_business_id,p_job_id,p_invoice_id,p_provider_account_id,p_obligation_key,v_payment,v_attempt,v_key,v_key);
 return query select v_operation.id,v_payment,v_attempt,v_key,v_key,'ready'::text,now()+interval '24 hours';
end $$;

create or replace function public.claim_booking_amendment_refund_intent(p_business_id uuid,p_intent_id uuid)
returns table(intent_id uuid,payment_id uuid,allocation_cents bigint,provider text,provider_idempotency_key text,status text,manual_review boolean)
language plpgsql security definer set search_path=public as $$
declare i public.booking_amendment_refund_intents%rowtype; p public.payments%rowtype; used bigint; available bigint;
begin
 if auth.role()<>'service_role' then raise exception 'Service role is required' using errcode='42501'; end if;
 select * into i from public.booking_amendment_refund_intents where id=p_intent_id and business_id=p_business_id for update;
 if not found then raise exception 'Refund intent not found' using errcode='P0002'; end if;
 if i.status in ('succeeded','failed','manual_review','unknown') then return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,i.status,i.status in ('failed','manual_review','unknown'); return; end if;
 if i.status='processing' and i.updated_at>now()-interval '5 minutes' then return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,i.status,false; return; end if;
 if i.status='processing' then
   if exists(select 1 from public.payment_refunds where business_id=p_business_id and id=i.id and status='pending') then
     update public.booking_amendment_refund_intents set status='unknown',updated_at=now(),failure_reason='Abandoned provider operation requires reconciliation before retry' where id=i.id;
     return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,'unknown'::text,true; return;
   end if;
   update public.booking_amendment_refund_intents set status='pending',updated_at=now(),failure_reason='Recovered abandoned processing claim' where id=i.id; i.status:='pending';
 end if;
 perform public.lock_booking_financial_operations(p_business_id,i.booking_id);
 select * into p from public.payments where id=i.payment_id and business_id=p_business_id for update;
 if not found or p.status not in ('succeeded','partially_refunded','refunded') then
  update public.booking_amendment_refund_intents set status='manual_review',failure_reason='Collected payment is unavailable',updated_at=now() where id=i.id;
  return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,'manual_review'::text,true; return;
 end if;
 select coalesce(sum(amount_cents),0)::bigint into used from public.payment_refunds where business_id=p_business_id and payment_id=p.id and id<>i.id and status='pending';
 available:=greatest(0,p.amount_cents-coalesce(p.refunded_amount_cents,0)-used);
 if i.allocation_cents>available then
  update public.booking_amendment_refund_intents set status='manual_review',failure_reason='Refund allocation exceeds collected refundable payment capacity',updated_at=now() where id=i.id;
  return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,'manual_review'::text,true; return;
 end if;
 insert into public.payment_refunds(id,business_id,payment_id,idempotency_key,amount_cents,status,refund_method,reason,internal_notes)
 values(i.id,p_business_id,p.id,i.provider_idempotency_key,i.allocation_cents,'pending','provider','Automatic setup amendment refund','Linked to booking amendment refund intent') on conflict (id) do nothing;
 update public.booking_amendment_refund_intents set status='processing',updated_at=now() where id=i.id;
 return query select i.id,i.payment_id,i.allocation_cents,i.provider,i.provider_idempotency_key,'processing'::text,false;
end $$;

create or replace function public.apply_ticket39_committed_fulfillment_revision()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.status='pending' and exists(select 1 from public.booking_amendment_financial_adjustments a where a.business_id=new.business_id and a.revision_id=new.revision_id) then
   new.status:='applied'; new.applied_at:=now();
 end if;
 return new;
end $$;
drop trigger if exists ticket39_apply_committed_fulfillment on public.booking_amendment_fulfillment_revisions;
create trigger ticket39_apply_committed_fulfillment before insert on public.booking_amendment_fulfillment_revisions
for each row execute function public.apply_ticket39_committed_fulfillment_revision();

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
drop trigger if exists ticket39_apply_inventory_delta on public.booking_amendment_financial_adjustments;
create trigger ticket39_apply_inventory_delta after insert on public.booking_amendment_financial_adjustments
for each row execute function public.apply_ticket39_inventory_delta();

create or replace function public.commit_booking_amendment_setup_derived(
 p_business_id uuid,p_amendment_id uuid,p_revision_id uuid,p_booking_id uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.booking_amendment_revisions; s public.booking_amendment_financial_snapshots; a public.booking_amendment_acceptances; proposed jsonb; value text; fingerprint text;
 subtotal bigint; discount bigint; tax bigint; total bigint; balance bigint; setup bigint; minimum bigint; due bigint; overpayment bigint; tax_snapshot jsonb; adjustment jsonb; fulfillment jsonb;
 collected bigint; pending_claims bigint; net_collected bigint; revised_outstanding bigint; existing_outstanding bigint; payment_count integer; refund_payment uuid; refund_provider text; eligible bigint;
begin
 if auth.role()<>'service_role' then raise exception 'Trusted backend is required' using errcode='42501'; end if;
 perform public.lock_booking_financial_operations(p_business_id,p_booking_id);
 select * into r from public.booking_amendment_revisions where business_id=p_business_id and id=p_revision_id and amendment_id=p_amendment_id and booking_id=p_booking_id for update;
 if not found or r.status not in ('awaiting_acceptance','ready_to_commit') or r.preview_expires_at<=now() then raise exception 'Amendment revision is stale or unavailable' using errcode='40001'; end if;
 select * into a from public.booking_amendment_acceptances where business_id=p_business_id and revision_id=r.id and expires_at>now() and invalidated_at is null for update;
 if not found then raise exception 'Accepted amendment evidence is required' using errcode='42501'; end if;
 fingerprint:=encode(digest(convert_to(r.proposal_fingerprint||':'||a.displayed_summary_hash,'utf8'),'sha256'),'hex');
 if a.agreement_fingerprint<>fingerprint then raise exception 'Amendment acceptance fingerprint mismatch' using errcode='22023'; end if;
 select * into s from public.booking_amendment_financial_snapshots where business_id=p_business_id and amendment_id=p_amendment_id and revision_id=r.id and booking_id=p_booking_id for update;
 if not found then raise exception 'Accepted financial evidence is stale or inconsistent' using errcode='40001'; end if;
 proposed:=s.proposed_financial_snapshot;
 value:=proposed->>'subtotal_cents'; if value is null then raise exception 'Accepted subtotal evidence is incomplete' using errcode='23514'; end if; subtotal:=value::bigint;
 value:=proposed->>'discount_cents'; if value is null then raise exception 'Accepted discount evidence is incomplete' using errcode='23514'; end if; discount:=value::bigint;
 value:=proposed->>'tax_cents'; if value is null then raise exception 'Accepted tax evidence is incomplete' using errcode='23514'; end if; tax:=value::bigint;
 value:=proposed->>'total_cents'; if value is null then raise exception 'Accepted total evidence is incomplete' using errcode='23514'; end if; total:=value::bigint;
 value:=proposed->>'balance_due_cents'; if value is null then raise exception 'Accepted balance evidence is incomplete' using errcode='23514'; end if; balance:=value::bigint;
 value:=coalesce(proposed->>'setup_principal_cents',proposed->>'setup_principal_adjustment_cents'); if value is null then raise exception 'Accepted setup evidence is incomplete' using errcode='23514'; end if; setup:=value::bigint;
 value:=coalesce(proposed->>'minimum_adjustment_cents',proposed->>'minimum_charge_adjustment_cents'); if value is null then raise exception 'Accepted minimum evidence is incomplete' using errcode='23514'; end if; minimum:=value::bigint;
 select coalesce(sum(greatest(p.amount_cents-coalesce(p.refunded_amount_cents,0),0)),0)::bigint into net_collected from public.payments p join public.bookings b on b.id=p_booking_id and b.business_id=p_business_id where p.business_id=p_business_id and p.job_id=b.job_id and p.status in ('succeeded','partially_refunded','refunded');
 select coalesce(sum(pr.amount_cents),0)::bigint into pending_claims from public.payment_refunds pr join public.payments p on p.id=pr.payment_id and p.business_id=p_business_id join public.bookings b on b.id=p_booking_id and b.business_id=p_business_id where pr.business_id=p_business_id and p.job_id=b.job_id and pr.status='pending';
 collected:=greatest(0,net_collected-pending_claims);
 select balance_due_cents into existing_outstanding from public.bookings where id=p_booking_id and business_id=p_business_id for update;
 revised_outstanding:=greatest(0,total-collected);
 due:=greatest(0,revised_outstanding-existing_outstanding);
 overpayment:=greatest(0,collected-total);
 if balance<>revised_outstanding then raise exception 'Accepted revised outstanding balance is inconsistent with current obligations and collected payments' using errcode='40001'; end if;
 value:=coalesce(proposed->>'additional_amount_due_cents','0'); if value::bigint<>due then raise exception 'Accepted incremental amount due is inconsistent with current obligations and collected payments' using errcode='40001'; end if;
 select count(*) into payment_count from public.payments p join public.bookings b on b.id=p_booking_id and b.business_id=p_business_id where p.business_id=p_business_id and p.job_id=b.job_id and p.status in ('succeeded','partially_refunded','refunded') and greatest(p.amount_cents-coalesce(p.refunded_amount_cents,0),0)>0;
 select p.id,p.provider into refund_payment,refund_provider from public.payments p join public.bookings b on b.id=p_booking_id and b.business_id=p_business_id where p.business_id=p_business_id and p.job_id=b.job_id and p.status in ('succeeded','partially_refunded','refunded') and greatest(p.amount_cents-coalesce(p.refunded_amount_cents,0),0)>0 order by coalesce(p.paid_at,p.received_at,p.created_at),p.id limit 1;
 if overpayment>0 then
   if payment_count<>1 or refund_payment is null or nullif(trim(refund_provider),'') is null then raise exception 'Refund allocation requires manual review' using errcode='55000'; end if;
   select greatest(p.amount_cents-coalesce(p.refunded_amount_cents,0)-coalesce((select sum(pr.amount_cents) from public.payment_refunds pr where pr.business_id=p_business_id and pr.payment_id=p.id and pr.status='pending'),0),0) into eligible from public.payments p where p.id=refund_payment and p.business_id=p_business_id for update;
   if eligible<overpayment then raise exception 'Refund allocation requires manual review' using errcode='55000'; end if;
 end if;
 tax_snapshot:=s.tax_snapshot; if jsonb_typeof(tax_snapshot)<>'object' then raise exception 'Accepted tax evidence is invalid' using errcode='23514'; end if;
 adjustment:=jsonb_build_object('subtotal_delta_cents',subtotal-(s.original_financial_snapshot->>'subtotal_cents')::bigint,'discount_delta_cents',discount-(s.original_financial_snapshot->>'discount_cents')::bigint,'tax_delta_cents',tax-(s.original_financial_snapshot->>'tax_cents')::bigint,'total_delta_cents',total-(s.original_financial_snapshot->>'total_cents')::bigint,'setup_principal_adjustment_cents',setup,'minimum_adjustment_cents',minimum,'outstanding_adjustment_cents',revised_outstanding-existing_outstanding,'inventoryDelta',coalesce(s.proposed_setup_snapshot->'inventoryDelta','[]'::jsonb));
 fulfillment:=coalesce((select fulfillment_snapshot from public.booking_amendment_fulfillment_revisions where business_id=p_business_id and revision_id=r.id),'{}'::jsonb);
 perform set_config('servonas.amendment_commit_derived','true',true);
 return public.commit_booking_amendment_setup(p_business_id,p_amendment_id,p_revision_id,p_booking_id,subtotal,discount,tax,total,balance,tax_snapshot,s.financial_fingerprint,adjustment,fulfillment,setup,minimum,0,tax-(s.original_financial_snapshot->>'tax_cents')::bigint,revised_outstanding-existing_outstanding,due,overpayment,'verified',refund_provider,refund_payment);
end $$;

create or replace function public.commit_booking_amendment_setup(
 p_business_id uuid,p_amendment_id uuid,p_revision_id uuid,p_booking_id uuid,
 p_new_subtotal_cents bigint,p_new_discount_cents bigint,p_new_tax_cents bigint,
 p_new_total_cents bigint,p_new_balance_due_cents bigint,p_new_tax_snapshot jsonb,
 p_financial_fingerprint text,p_adjustment_snapshot jsonb,p_fulfillment_snapshot jsonb,
 p_setup_principal_adjustment_cents bigint,p_minimum_adjustment_cents bigint,
 p_discount_adjustment_cents bigint,p_tax_adjustment_cents bigint,
 p_outstanding_adjustment_cents bigint,p_additional_amount_due_cents bigint,
 p_collected_overpayment_cents bigint,p_tax_reconciliation_status text,
 p_provider text default null,p_payment_id uuid default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.booking_amendment_revisions; b public.bookings; a public.booking_amendment_financial_adjustments; f public.booking_amendment_fulfillment_revisions; ri public.booking_amendment_refund_intents; v_actor uuid:=auth.uid(); v_result jsonb;
begin
 if auth.role()<>'service_role' or coalesce(current_setting('servonas.amendment_commit_derived',true),'')<>'true' then raise exception 'Server-derived amendment commit is required' using errcode='42501'; end if;
 if p_tax_reconciliation_status<>'verified' then raise exception 'Authoritative tax reconciliation is required' using errcode='23514'; end if;
 if p_new_subtotal_cents<0 or p_new_discount_cents<0 or p_new_tax_cents<0 or p_new_total_cents<0 or p_new_balance_due_cents<0 or p_additional_amount_due_cents<0 or p_collected_overpayment_cents<0 then raise exception 'Financial amounts are invalid' using errcode='22023'; end if;
 if jsonb_typeof(p_new_tax_snapshot)<>'object' or jsonb_typeof(p_adjustment_snapshot)<>'object' or jsonb_typeof(p_fulfillment_snapshot)<>'object' then raise exception 'Amendment snapshots must be objects' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||':'||p_booking_id::text||':'||p_revision_id::text,0));
 select * into r from public.booking_amendment_revisions where business_id=p_business_id and id=p_revision_id and amendment_id=p_amendment_id and booking_id=p_booking_id for update;
 if not found then raise exception 'Amendment revision identity mismatch' using errcode='23503'; end if;
 if r.status='committed' then select jsonb_build_object('committed',true,'revision_id',r.id,'adjustment_id',x.id) into v_result from public.booking_amendment_financial_adjustments x where x.business_id=p_business_id and x.revision_id=r.id; return coalesce(v_result,jsonb_build_object('committed',true,'revision_id',r.id)); end if;
 if r.status<>'ready_to_commit' or r.preview_expires_at<=now() then raise exception 'Amendment revision is stale or not ready to commit' using errcode='40001'; end if;
 if not exists(select 1 from public.booking_amendment_acceptances x where x.business_id=p_business_id and x.revision_id=r.id and x.agreement_fingerprint=encode(digest(convert_to(r.proposal_fingerprint||':'||x.displayed_summary_hash,'utf8'),'sha256'),'hex') and x.expires_at>now() and x.invalidated_at is null) and p_additional_amount_due_cents>0 then raise exception 'Valid customer acceptance is required' using errcode='42501'; end if;
 select * into b from public.bookings where business_id=p_business_id and id=p_booking_id for update;
 if not found then raise exception 'Booking identity mismatch' using errcode='23503'; end if;
 select * into a from public.booking_amendment_financial_adjustments where business_id=p_business_id and revision_id=r.id for update;
 if found then return jsonb_build_object('committed',false,'adjustment_id',a.id,'reason','idempotent evidence exists'); end if;
 insert into public.booking_amendment_financial_adjustments(business_id,amendment_id,revision_id,booking_id,setup_principal_adjustment_cents,minimum_adjustment_cents,discount_adjustment_cents,tax_adjustment_cents,outstanding_adjustment_cents,additional_amount_due_cents,collected_overpayment_cents,tax_reconciliation_status,adjustment_snapshot) values(p_business_id,p_amendment_id,p_revision_id,p_booking_id,p_setup_principal_adjustment_cents,p_minimum_adjustment_cents,p_discount_adjustment_cents,p_tax_adjustment_cents,p_outstanding_adjustment_cents,p_additional_amount_due_cents,p_collected_overpayment_cents,p_tax_reconciliation_status,p_adjustment_snapshot) returning * into a;
 update public.bookings set subtotal_cents=p_new_subtotal_cents,discount_cents=p_new_discount_cents,tax_cents=p_new_tax_cents,total_cents=p_new_total_cents,balance_due_cents=p_new_balance_due_cents,tax_snapshot=p_new_tax_snapshot,updated_at=now() where id=b.id and business_id=p_business_id;
 insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,old_values,new_values,resulting_total_cents,resulting_balance_due_cents) values(b.id,p_business_id,'system','setup_amendment_committed',jsonb_build_object('subtotal_cents',b.subtotal_cents,'discount_cents',b.discount_cents,'tax_cents',b.tax_cents,'total_cents',b.total_cents,'balance_due_cents',b.balance_due_cents),jsonb_build_object('amendment_id',p_amendment_id,'revision_id',p_revision_id,'financial_fingerprint',p_financial_fingerprint),p_new_total_cents,p_new_balance_due_cents);
 insert into public.booking_amendment_fulfillment_revisions(business_id,amendment_id,revision_id,booking_id,fulfillment_snapshot,status) values(p_business_id,p_amendment_id,p_revision_id,p_booking_id,p_fulfillment_snapshot,'pending') returning * into f;
 if p_collected_overpayment_cents>0 then if p_provider is null or p_payment_id is null then raise exception 'Collected overpayment requires a supported payment allocation' using errcode='23514'; end if; insert into public.booking_amendment_refund_intents(business_id,amendment_id,revision_id,booking_id,payment_id,allocation_cents,provider,provider_idempotency_key) values(p_business_id,p_amendment_id,p_revision_id,p_booking_id,p_payment_id,p_collected_overpayment_cents,p_provider,encode(digest(p_business_id::text||':'||p_booking_id::text||':'||p_revision_id::text||':'||p_payment_id::text,'sha256'),'hex')) returning * into ri; end if;
 insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status) values(txid_current(),r.id,r.status,'committing'); update public.booking_amendment_revisions set status='committing' where id=r.id; delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id; insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status) values(txid_current(),r.id,'committing','committed'); update public.booking_amendment_revisions set status='committed' where id=r.id; delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id; insert into public.booking_amendment_revision_events(business_id,revision_id,amendment_id,booking_id,from_status,to_status,actor_user_id) values(p_business_id,r.id,p_amendment_id,p_booking_id,'ready_to_commit','committed',v_actor);
 return jsonb_build_object('committed',true,'adjustment_id',a.id,'fulfillment_revision_id',f.id,'refund_intent_id',ri.id);
end $$;

revoke all on function public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text),public.claim_booking_amendment_refund_intent(uuid,uuid),public.commit_booking_amendment_setup_derived(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text),public.claim_booking_amendment_refund_intent(uuid,uuid),public.commit_booking_amendment_setup_derived(uuid,uuid,uuid,uuid) to service_role;

notify pgrst,'reload schema';
commit;
