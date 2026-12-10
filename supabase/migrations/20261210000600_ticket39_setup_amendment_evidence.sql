-- Jira #39 Phase 5A: immutable setup-amendment evidence only.
-- This migration intentionally does not mutate bookings, invoices, payments,
-- reservations, fulfillment projections, or provider state.
begin;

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

commit;
