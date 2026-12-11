-- Jira #39 Phase 5: atomic setup-amendment commit.
-- Requires a server-created, verified tax/financial snapshot. Provider calls
-- remain outside this transaction; this function creates only durable intents.
begin;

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
notify pgrst,'reload schema';
commit;
