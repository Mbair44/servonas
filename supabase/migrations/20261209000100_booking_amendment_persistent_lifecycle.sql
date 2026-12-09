-- Jira #9B Phase 3 PR 1: persistent non-financial amendment evidence.
-- This migration deliberately has no financial commit path and never changes
-- booking, invoice, payment, inventory, tax, or scheduled-payment state.
begin;

do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.bookings'::regclass
      and conname='bookings_business_id_id_key'
  ) then
    alter table public.bookings add constraint bookings_business_id_id_key unique (business_id,id);
  end if;
end $$;

do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.booking_amendments'::regclass
      and conname='booking_amendments_business_id_id_booking_id_key'
  ) then
    alter table public.booking_amendments add constraint booking_amendments_business_id_id_booking_id_key unique (business_id,id,booking_id);
  end if;
end $$;

create table public.booking_amendment_revisions(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  amendment_id uuid not null,
  booking_id uuid not null,
  amendment_revision integer not null check(amendment_revision>0),
  base_booking_revision text not null,
  pricing_mode text not null check(pricing_mode in ('keep_original','new_date','custom')),
  normalized_proposal jsonb not null check(jsonb_typeof(normalized_proposal)='object'),
  fingerprint_version text not null default 'proposal-v2' check(fingerprint_version='proposal-v2'),
  proposal_fingerprint text not null check(proposal_fingerprint ~ '^[0-9a-f]{64}$'),
  status text not null default 'draft' check(status in ('draft','previewed','awaiting_acceptance','ready_to_commit','recovery_required','rejected','expired','cancelled')),
  idempotency_key text not null,
  preview_expires_at timestamptz not null,
  supersedes_revision_id uuid,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  rejected_at timestamptz,
  expired_at timestamptz,
  cancelled_at timestamptz,
  unique(business_id,id),
  unique(business_id,amendment_id,amendment_revision),
  unique(business_id,amendment_id,idempotency_key),
  unique(business_id,amendment_id,id,booking_id),
  foreign key(business_id,amendment_id,booking_id) references public.booking_amendments(business_id,id,booking_id) on delete cascade,
  foreign key(business_id,booking_id) references public.bookings(business_id,id) on delete cascade,
  foreign key(business_id,supersedes_revision_id) references public.booking_amendment_revisions(business_id,id) on delete restrict
);

create table public.booking_amendment_acceptances(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  amendment_id uuid not null,
  revision_id uuid not null,
  booking_id uuid not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  customer_id uuid,
  acceptance_method text not null check(acceptance_method in ('customer','staff_recorded')),
  acceptance_reason text,
  method_details jsonb not null default '{}'::jsonb check(jsonb_typeof(method_details)='object'),
  agreement_fingerprint text not null check(agreement_fingerprint ~ '^[0-9a-f]{64}$'),
  displayed_summary_hash text not null check(displayed_summary_hash ~ '^[0-9a-f]{64}$'),
  accepted_at timestamptz not null default now(),
  expires_at timestamptz not null,
  token_hash text,
  consumed_at timestamptz,
  invalidated_at timestamptz,
  invalidation_reason text,
  unique(business_id,id),
  unique(business_id,revision_id),
  foreign key(business_id,amendment_id,revision_id,booking_id) references public.booking_amendment_revisions(business_id,amendment_id,id,booking_id) on delete restrict,
  check((actor_user_id is not null) or (customer_id is not null))
);

create table public.booking_amendment_recovery_claims(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  amendment_id uuid not null,
  revision_id uuid not null,
  booking_id uuid not null,
  claimed_by uuid references auth.users(id) on delete set null,
  provider text not null check(length(trim(provider)) between 1 and 80),
  provider_object_id text not null check(length(trim(provider_object_id)) between 1 and 255),
  operation_key text not null check(length(trim(operation_key)) between 1 and 255),
  claim_reason text not null check(length(trim(claim_reason)) between 1 and 2000),
  created_at timestamptz not null default now(),
  unique(business_id,id),
  unique(business_id,amendment_id,operation_key),
  foreign key(business_id,amendment_id,revision_id,booking_id) references public.booking_amendment_revisions(business_id,amendment_id,id,booking_id) on delete restrict
);

create table public.booking_amendment_revision_events(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  revision_id uuid not null,
  amendment_id uuid not null,
  booking_id uuid not null,
  from_status text not null,
  to_status text not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(business_id,id),
  foreign key(business_id,revision_id,amendment_id,booking_id) references public.booking_amendment_revisions(business_id,id,amendment_id,booking_id) on delete cascade
);

create index booking_amendment_revisions_lookup_idx on public.booking_amendment_revisions(business_id,amendment_id,created_at desc);
create index booking_amendment_acceptances_lookup_idx on public.booking_amendment_acceptances(business_id,amendment_id,accepted_at desc);
create index booking_amendment_recovery_claims_lookup_idx on public.booking_amendment_recovery_claims(business_id,amendment_id,created_at desc);
create index booking_amendment_revision_events_lookup_idx on public.booking_amendment_revision_events(business_id,revision_id,created_at desc);

create table public.booking_amendment_transition_context(
  transaction_id bigint not null,
  revision_id uuid not null,
  from_status text not null,
  to_status text not null,
  primary key(transaction_id,revision_id)
);
revoke all on public.booking_amendment_transition_context from public,anon,authenticated,service_role;

create or replace function public.prevent_booking_amendment_evidence_mutation()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_op='UPDATE' and tg_table_name='booking_amendment_revisions' then
    if new.business_id is distinct from old.business_id or new.amendment_id is distinct from old.amendment_id or new.booking_id is distinct from old.booking_id or new.amendment_revision is distinct from old.amendment_revision or new.base_booking_revision is distinct from old.base_booking_revision or new.pricing_mode is distinct from old.pricing_mode or new.normalized_proposal is distinct from old.normalized_proposal or new.fingerprint_version is distinct from old.fingerprint_version or new.proposal_fingerprint is distinct from old.proposal_fingerprint or new.idempotency_key is distinct from old.idempotency_key or new.preview_expires_at is distinct from old.preview_expires_at or new.supersedes_revision_id is distinct from old.supersedes_revision_id or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then raise exception 'Amendment proposal fields are immutable' using errcode='55000'; end if;
    if new.status is distinct from old.status and not exists(select 1 from public.booking_amendment_transition_context c where c.transaction_id=txid_current() and c.revision_id=old.id and c.from_status=old.status and c.to_status=new.status) then raise exception 'Lifecycle status changes must use the authorized transition RPC' using errcode='42501'; end if;
    return new;
  end if;
  raise exception 'Amendment evidence is immutable' using errcode='55000';
end $$;

create trigger booking_amendment_revisions_immutable
before update or delete on public.booking_amendment_revisions
for each row execute function public.prevent_booking_amendment_evidence_mutation();
create trigger booking_amendment_acceptances_immutable
before update or delete on public.booking_amendment_acceptances
for each row execute function public.prevent_booking_amendment_evidence_mutation();
create trigger booking_amendment_recovery_claims_immutable
before update or delete on public.booking_amendment_recovery_claims
for each row execute function public.prevent_booking_amendment_evidence_mutation();
create trigger booking_amendment_revision_events_immutable
before update or delete on public.booking_amendment_revision_events
for each row execute function public.prevent_booking_amendment_evidence_mutation();

create or replace function public.create_booking_amendment_revision(
  p_business_id uuid,p_amendment_id uuid,p_booking_id uuid,
  p_base_booking_revision text,p_pricing_mode text,p_normalized_proposal jsonb,
  p_idempotency_key text
) returns public.booking_amendment_revisions
language plpgsql security definer set search_path=public as $$
declare v public.booking_amendment_revisions; v_previous public.booking_amendment_revisions; v_fingerprint text; v_actor uuid:=auth.uid(); v_revision integer;
begin
  if auth.role()<>'service_role' and (auth.uid() is null or coalesce(public.has_business_role(p_business_id,array['owner','admin']),false)=false) then raise exception 'Permission denied' using errcode='42501'; end if;
  if p_pricing_mode not in ('keep_original','new_date','custom') or jsonb_typeof(p_normalized_proposal)<>'object' or length(trim(coalesce(p_base_booking_revision,'')))=0 or length(trim(coalesce(p_idempotency_key,'')))=0 then raise exception 'Invalid non-financial amendment proposal' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||':'||p_amendment_id::text||':'||p_idempotency_key,0));
  perform 1 from public.booking_amendments where business_id=p_business_id and id=p_amendment_id and booking_id=p_booking_id for update;
  if not found then raise exception 'Amendment identity not found' using errcode='P0002'; end if;
  select * into v from public.booking_amendment_revisions where business_id=p_business_id and amendment_id=p_amendment_id and idempotency_key=p_idempotency_key for update;
  select * into v_previous from public.booking_amendment_revisions where business_id=p_business_id and amendment_id=p_amendment_id order by amendment_revision desc limit 1;
  v_revision:=case when v.id is not null then v.amendment_revision else coalesce(v_previous.amendment_revision,0)+1 end;
  v_fingerprint:=encode(digest(convert_to(jsonb_build_object('fingerprint_version','proposal-v2','business_id',p_business_id,'amendment_id',p_amendment_id,'booking_id',p_booking_id,'amendment_revision',v_revision,'base_booking_revision',p_base_booking_revision,'pricing_mode',p_pricing_mode,'normalized_proposal',p_normalized_proposal)::text,'utf8'),'sha256'),'hex');
  if v.id is not null then
    if v.proposal_fingerprint<>v_fingerprint then raise exception 'Idempotency key conflicts with an existing proposal' using errcode='23505'; end if;
    return v;
  end if;
  insert into public.booking_amendment_revisions(business_id,amendment_id,booking_id,amendment_revision,base_booking_revision,pricing_mode,normalized_proposal,proposal_fingerprint,idempotency_key,preview_expires_at,supersedes_revision_id,created_by)
  values(p_business_id,p_amendment_id,p_booking_id,v_revision,p_base_booking_revision,p_pricing_mode,p_normalized_proposal,v_fingerprint,p_idempotency_key,now()+interval '15 minutes',v_previous.id,v_actor)
  returning * into v;
  return v;
end $$;

create or replace function public.transition_booking_amendment_revision(
  p_business_id uuid,p_revision_id uuid,p_expected_status text,p_to_status text
) returns public.booking_amendment_revisions
language plpgsql security definer set search_path=public as $$
declare v public.booking_amendment_revisions; v_actor uuid:=auth.uid();
begin
  if auth.role()<>'service_role' and not public.has_business_role(p_business_id,array['owner','admin']) then raise exception 'Permission denied' using errcode='42501'; end if;
  if p_to_status in ('committing','committed') then raise exception 'Financial lifecycle states are unavailable in PR 1' using errcode='42501'; end if;
  select * into v from public.booking_amendment_revisions where business_id=p_business_id and id=p_revision_id for update;
  if not found or v.status<>p_expected_status then raise exception 'Stale amendment revision' using errcode='40001'; end if;
  if v.preview_expires_at<=now() and p_to_status not in ('expired','cancelled','rejected') then raise exception 'Expired amendment revision cannot advance' using errcode='23514'; end if;
  if exists(select 1 from public.booking_amendment_revisions newer where newer.business_id=v.business_id and newer.supersedes_revision_id=v.id) then raise exception 'Superseded amendment revision cannot advance' using errcode='23514'; end if;
  if not ((v.status='draft' and p_to_status in ('previewed','cancelled','expired','rejected')) or
          (v.status='previewed' and p_to_status in ('awaiting_acceptance','cancelled','expired','rejected')) or
          (v.status='awaiting_acceptance' and p_to_status in ('cancelled','expired','rejected'))) then
    raise exception 'Illegal amendment lifecycle transition' using errcode='23514';
  end if;
  insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status) values(txid_current(),v.id,v.status,p_to_status);
  update public.booking_amendment_revisions set status=p_to_status,rejected_at=case when p_to_status='rejected' then now() else rejected_at end,expired_at=case when p_to_status='expired' then now() else expired_at end,cancelled_at=case when p_to_status='cancelled' then now() else cancelled_at end where id=v.id returning * into v;
  insert into public.booking_amendment_revision_events(business_id,revision_id,amendment_id,booking_id,from_status,to_status,actor_user_id) values(v.business_id,v.id,v.amendment_id,v.booking_id,p_expected_status,p_to_status,v_actor);
  delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=v.id;
  return v;
end $$;

create or replace function public.record_booking_amendment_acceptance_evidence(
  p_business_id uuid,p_amendment_id uuid,p_revision_id uuid,
  p_acceptance_method text,p_customer_id uuid,p_displayed_summary jsonb,p_token_hash text default null,p_acceptance_reason text default null,p_method_details jsonb default '{}'::jsonb
) returns public.booking_amendment_acceptances
language plpgsql security definer set search_path=public as $$
declare v public.booking_amendment_acceptances; r public.booking_amendment_revisions; v_actor uuid:=auth.uid(); v_summary_hash text; v_agreement text;
begin
  select * into r from public.booking_amendment_revisions where business_id=p_business_id and id=p_revision_id and amendment_id=p_amendment_id for update;
  if not found or r.status not in ('previewed','awaiting_acceptance') or r.preview_expires_at<=now() or exists(select 1 from public.booking_amendment_revisions newer where newer.business_id=r.business_id and newer.supersedes_revision_id=r.id) then raise exception 'Revision is unavailable for acceptance evidence' using errcode='23514'; end if;
  if p_acceptance_method='staff_recorded' then
    if auth.role()<>'service_role' and (auth.uid() is null or coalesce(public.has_business_role(p_business_id,array['owner','admin']),false)=false) then raise exception 'Permission denied' using errcode='42501'; end if;
    if v_actor is null and auth.role()<>'service_role' then raise exception 'Actor identity required' using errcode='42501'; end if;
    if length(trim(coalesce(p_acceptance_reason,'')))=0 then raise exception 'Staff acceptance reason required' using errcode='22023'; end if;
  elsif p_acceptance_method='customer' then
    if auth.role()<>'service_role' or p_customer_id is null then raise exception 'Customer acceptance is backend-only in PR 1' using errcode='42501'; end if;
  else raise exception 'Invalid acceptance method' using errcode='22023'; end if;
  if jsonb_typeof(coalesce(p_displayed_summary,'null'::jsonb))<>'object' then raise exception 'Displayed summary evidence must be an object' using errcode='22023'; end if;
  v_summary_hash:=encode(digest(convert_to(p_displayed_summary::text,'utf8'),'sha256'),'hex');
  v_agreement:=encode(digest(convert_to(r.proposal_fingerprint||':'||v_summary_hash,'utf8'),'sha256'),'hex');
  select * into v from public.booking_amendment_acceptances where business_id=p_business_id and revision_id=p_revision_id for update;
  if found then
    if v.agreement_fingerprint<>v_agreement or v.acceptance_method<>p_acceptance_method or v.actor_user_id is distinct from (case when p_acceptance_method='staff_recorded' then v_actor else null end) or v.customer_id is distinct from (case when p_acceptance_method='customer' then p_customer_id else null end) or v.token_hash is distinct from p_token_hash or v.acceptance_reason is distinct from p_acceptance_reason or v.method_details is distinct from coalesce(p_method_details,'{}'::jsonb) then raise exception 'Conflicting acceptance evidence' using errcode='23505'; end if;
    return v;
  end if;
  insert into public.booking_amendment_acceptances(business_id,amendment_id,revision_id,booking_id,actor_user_id,customer_id,acceptance_method,acceptance_reason,method_details,agreement_fingerprint,displayed_summary_hash,expires_at,token_hash)
  values(p_business_id,p_amendment_id,p_revision_id,r.booking_id,case when p_acceptance_method='staff_recorded' then v_actor end,case when p_acceptance_method='customer' then p_customer_id end,p_acceptance_method,nullif(trim(p_acceptance_reason),''),coalesce(p_method_details,'{}'::jsonb),v_agreement,v_summary_hash,least(r.preview_expires_at,now()+interval '30 minutes'),p_token_hash) returning * into v;
  return v;
end $$;

create or replace function public.record_booking_amendment_recovery_claim(
  p_business_id uuid,p_amendment_id uuid,p_revision_id uuid,
  p_provider text,p_provider_object_id text,p_operation_key text,p_claim_reason text
) returns public.booking_amendment_recovery_claims
language plpgsql security definer set search_path=public as $$
declare v public.booking_amendment_recovery_claims; a public.booking_amendments; actor uuid:=auth.uid();
begin
  raise exception 'Recovery evidence is deferred until a revision-aware provider recovery contract is approved' using errcode='0A000';
  if auth.role()<>'service_role' then raise exception 'Recovery evidence recording is restricted to the trusted backend' using errcode='42501'; end if;
  select * into a from public.booking_amendments where business_id=p_business_id and id=p_amendment_id for update;
  if not found or a.status<>'recovery_required' then raise exception 'Recovery evidence requires an existing recovery-required amendment' using errcode='23514'; end if;
  perform 1 from public.booking_amendment_revisions where business_id=p_business_id and id=p_revision_id and amendment_id=p_amendment_id;
  if not found then raise exception 'Revision identity mismatch' using errcode='23503'; end if;
  select * into v from public.booking_amendment_recovery_claims where business_id=p_business_id and amendment_id=p_amendment_id and operation_key=p_operation_key for update;
  if found then
    if v.revision_id<>p_revision_id or v.provider<>trim(p_provider) or v.provider_object_id<>trim(p_provider_object_id) or v.claim_reason<>trim(p_claim_reason) then raise exception 'Conflicting recovery claim retry' using errcode='23505'; end if;
    return v;
  end if;
  insert into public.booking_amendment_recovery_claims(business_id,amendment_id,revision_id,booking_id,claimed_by,provider,provider_object_id,operation_key,claim_reason) values(p_business_id,p_amendment_id,p_revision_id,(select booking_id from public.booking_amendment_revisions where business_id=p_business_id and id=p_revision_id),actor,trim(p_provider),trim(p_provider_object_id),trim(p_operation_key),trim(p_claim_reason)) returning * into v;
  return v;
end $$;

alter table public.booking_amendment_revisions enable row level security;
alter table public.booking_amendment_acceptances enable row level security;
alter table public.booking_amendment_recovery_claims enable row level security;
alter table public.booking_amendment_revision_events enable row level security;
create policy "amendment evidence staff read" on public.booking_amendment_revisions for select to authenticated using(public.has_business_role(business_id,array['owner','admin','manager']));
create policy "amendment acceptance evidence staff read" on public.booking_amendment_acceptances for select to authenticated using(public.has_business_role(business_id,array['owner','admin','manager']));
create policy "amendment recovery evidence staff read" on public.booking_amendment_recovery_claims for select to authenticated using(public.has_business_role(business_id,array['owner','admin','manager']));
create policy "amendment revision events staff read" on public.booking_amendment_revision_events for select to authenticated using(public.has_business_role(business_id,array['owner','admin','manager']));

revoke all on public.booking_amendment_revisions,public.booking_amendment_acceptances,public.booking_amendment_recovery_claims,public.booking_amendment_revision_events from public,anon,authenticated;
grant select on public.booking_amendment_revisions,public.booking_amendment_acceptances,public.booking_amendment_recovery_claims,public.booking_amendment_revision_events to authenticated;
revoke all on public.booking_amendment_revisions,public.booking_amendment_acceptances,public.booking_amendment_recovery_claims,public.booking_amendment_revision_events from service_role;
grant select on public.booking_amendment_revisions,public.booking_amendment_acceptances,public.booking_amendment_recovery_claims,public.booking_amendment_revision_events to service_role;
revoke all on function public.create_booking_amendment_revision(uuid,uuid,uuid,text,text,jsonb,text) from public,anon;
revoke all on function public.transition_booking_amendment_revision(uuid,uuid,text,text) from public,anon;
revoke all on function public.record_booking_amendment_acceptance_evidence(uuid,uuid,uuid,text,uuid,jsonb,text,text,jsonb) from public,anon;
revoke all on function public.record_booking_amendment_recovery_claim(uuid,uuid,uuid,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.create_booking_amendment_revision(uuid,uuid,uuid,text,text,jsonb,text) to authenticated,service_role;
grant execute on function public.transition_booking_amendment_revision(uuid,uuid,text,text) to authenticated,service_role;
grant execute on function public.record_booking_amendment_acceptance_evidence(uuid,uuid,uuid,text,uuid,jsonb,text,text,jsonb) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
