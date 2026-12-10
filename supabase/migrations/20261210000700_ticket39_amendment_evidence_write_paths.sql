-- Jira #39 Phase 5: guarded evidence write paths.
-- These functions persist evidence only. They do not commit booking changes,
-- alter invoices/payments/reservations, or call external providers.
begin;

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
notify pgrst,'reload schema';
commit;
