-- Jira #9B Phase 2B: additive, non-financial amendment proposal foundation.
-- Existing staged item amendments remain valid. No booking, invoice, payment,
-- scheduled-collection, or inventory-reservation mutation is performed here.
begin;

alter table public.booking_amendments
  add column if not exists amendment_revision integer not null default 1 check(amendment_revision>0),
  add column if not exists base_booking_revision text,
  add column if not exists pricing_mode text,
  add column if not exists actor_user_id uuid,
  add column if not exists proposal_payload jsonb not null default '{}'::jsonb check(jsonb_typeof(proposal_payload)='object'),
  add column if not exists proposal_fingerprint text,
  add column if not exists fingerprint_version text,
  add column if not exists preview_expires_at timestamptz,
  add column if not exists acceptance_expires_at timestamptz,
  add column if not exists cancelled_at timestamptz,
  add column if not exists rejected_at timestamptz;

alter table public.booking_amendments drop constraint if exists booking_amendments_amendment_type_check;
alter table public.booking_amendments add constraint booking_amendments_amendment_type_check
  check(amendment_type in ('add_items','proposal','reschedule','pricing_proposal','custom_pricing_proposal'));

alter table public.booking_amendments drop constraint if exists booking_amendments_status_check;
alter table public.booking_amendments add constraint booking_amendments_status_check
  check(status in ('draft','previewed','awaiting_acceptance','ready_to_commit','committing','committed','recovery_required','rejected','expired','cancelled','pending_payment','payment_processing','applying','paid','applied','failed','application_failed'));

alter table public.booking_amendments drop constraint if exists booking_amendments_pricing_mode_check;
alter table public.booking_amendments add constraint booking_amendments_pricing_mode_check
  check(pricing_mode is null or pricing_mode in ('keep_original','new_date','custom'));

alter table public.booking_amendments drop constraint if exists booking_amendments_fingerprint_version_check;
alter table public.booking_amendments add constraint booking_amendments_fingerprint_version_check
  check(fingerprint_version is null or fingerprint_version='proposal-v1');

-- Proposal content is not an identity constraint: an expired/cancelled proposal
-- may be recreated with a new operation identity. Existing
-- unique(booking_id,idempotency_key) remains the retry boundary.
drop index if exists public.booking_amendments_proposal_fingerprint_idx;
do $$ begin
 if not exists(select 1 from pg_constraint where conname='booking_amendments_business_id_id_key') then
  alter table public.booking_amendments add constraint booking_amendments_business_id_id_key unique(business_id,id);
 end if;
end $$;

create table if not exists public.booking_amendment_lifecycle_events(
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 amendment_id uuid not null,
 from_status text,
 to_status text not null,
 amendment_revision integer not null,
 actor_user_id uuid,
 event_metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(event_metadata)='object'),
 created_at timestamptz not null default now()
);
alter table public.booking_amendment_lifecycle_events
 add constraint booking_amendment_lifecycle_events_amendment_identity_fk
 foreign key (business_id,amendment_id) references public.booking_amendments(business_id,id) on delete cascade;
create index if not exists booking_amendment_lifecycle_events_lookup_idx on public.booking_amendment_lifecycle_events(business_id,amendment_id,created_at);

alter table public.booking_amendment_lifecycle_events enable row level security;
create policy "staff view amendment lifecycle events" on public.booking_amendment_lifecycle_events for select to authenticated
 using(public.has_business_role(business_id,array['owner','admin','manager']));

commit;
