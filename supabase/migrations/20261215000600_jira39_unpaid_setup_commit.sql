-- Jira #39: commit accepted setup changes only while the booking has no
-- collected payments or issued invoice. Existing derived commit stays gated.
begin;
-- PostgREST timestamps are ISO strings; compare their instants rather than text formats.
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
 if not found or b.status not in ('pending_payment','paid','confirmed') or b.updated_at is distinct from p_base_booking_revision::timestamptz then raise exception 'Booking changed; refresh the setup preview' using errcode='40001'; end if;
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
create or replace function public.protect_booking_tax_snapshot() returns trigger
language plpgsql set search_path=public as $$
declare v_revision uuid;
begin
 if old.tax_snapshot is not null and new.tax_snapshot is distinct from old.tax_snapshot then
  if tg_table_name<>'bookings' or auth.role()<>'service_role'
   or coalesce(current_setting('servonas.amendment_commit_derived',true),'')<>'true'
   or nullif(current_setting('servonas.ticket39_revision_id',true),'') is null
   then raise exception 'Booked tax snapshots cannot be replaced'; end if;
  v_revision:=current_setting('servonas.ticket39_revision_id',true)::uuid;
  if (new.tax_snapshot->>'version')::integer is distinct from 2 or not exists(
   select 1 from public.booking_amendment_financial_snapshots s
   where s.business_id=new.business_id and s.booking_id=new.id and s.revision_id=v_revision
    and s.tax_snapshot=new.tax_snapshot
    and (s.original_financial_snapshot->>'total_cents')::bigint=old.total_cents::bigint
  ) then raise exception 'Amendment tax evidence is stale or incomplete'; end if;
 end if;
 return new;
end $$;
create or replace function public.commit_ticket39_unpaid_setup_amendment(
 p_business_id uuid,p_amendment_id uuid,p_revision_id uuid,p_booking_id uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare b public.bookings; r public.booking_amendment_revisions; s public.booking_amendment_financial_snapshots; v_result jsonb; v_discount_delta bigint;
begin
 if auth.role()<>'service_role' then raise exception 'Trusted backend is required' using errcode='42501'; end if;
 perform public.lock_booking_financial_operations(p_business_id,p_booking_id);
 select * into r from public.booking_amendment_revisions where business_id=p_business_id and amendment_id=p_amendment_id and id=p_revision_id and booking_id=p_booking_id for update;
 if not found then raise exception 'Amendment identity mismatch' using errcode='23503'; end if;
 if r.status='committed' then
  select jsonb_build_object('committed',true,'revision_id',r.id,'adjustment_id',a.id,'idempotent',true) into v_result
   from public.booking_amendment_financial_adjustments a where a.business_id=p_business_id and a.revision_id=r.id;
  return coalesce(v_result,jsonb_build_object('committed',true,'revision_id',r.id,'idempotent',true));
 end if;
 select * into b from public.bookings where business_id=p_business_id and id=p_booking_id for update;
 if not found or b.status<>'pending_payment' or coalesce(b.amount_paid_cents,0)<>0 or coalesce(b.refunded_cents,0)<>0
  or exists(select 1 from public.payments p where p.business_id=p_business_id and (p.booking_id=p_booking_id or p.job_id=b.job_id) and p.status in ('succeeded','partially_refunded','refunded'))
  then raise exception 'Only unpaid bookings can use this setup commit' using errcode='55000'; end if;
 if exists(select 1 from public.invoices i where i.business_id=p_business_id and i.job_id=b.job_id and not i.is_deleted and i.status<>'void')
  then raise exception 'An existing invoice requires separate financial reconciliation' using errcode='55000'; end if;
 if r.base_booking_revision::timestamptz is distinct from b.updated_at or r.preview_expires_at<=now() or r.acceptance_expires_at<=now()
  then raise exception 'The setup amendment preview is stale or expired' using errcode='40001'; end if;
 if not exists(select 1 from public.booking_amendment_acceptances a where a.business_id=p_business_id and a.revision_id=p_revision_id and a.expires_at>now() and a.invalidated_at is null)
  then raise exception 'Valid customer acceptance is required' using errcode='42501'; end if;
 select * into s from public.booking_amendment_financial_snapshots where business_id=p_business_id and revision_id=r.id for update;
 if not found or (s.original_financial_snapshot->>'total_cents')::bigint is distinct from b.total_cents::bigint
  or (s.original_financial_snapshot->>'discount_cents')::bigint is distinct from coalesce(b.discount_cents,0)::bigint
  or (s.original_financial_snapshot->>'tax_cents')::bigint is distinct from coalesce(b.tax_cents,0)::bigint
  then raise exception 'Accepted financial evidence is stale' using errcode='40001'; end if;
 if jsonb_typeof(s.tax_snapshot)<>'object' or (s.tax_snapshot->>'version')::integer is distinct from 2
  then raise exception 'Versioned tax evidence is required' using errcode='23514'; end if;
 v_discount_delta:=(s.proposed_financial_snapshot->>'discount_cents')::bigint-(s.original_financial_snapshot->>'discount_cents')::bigint;
 if r.status='awaiting_acceptance' then
  insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status) values(txid_current(),r.id,'awaiting_acceptance','ready_to_commit');
  update public.booking_amendment_revisions set status='ready_to_commit' where id=r.id;
  delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id;
  insert into public.booking_amendment_revision_events(business_id,revision_id,amendment_id,booking_id,from_status,to_status,actor_user_id)
   values(p_business_id,r.id,p_amendment_id,p_booking_id,'awaiting_acceptance','ready_to_commit',auth.uid());
 elsif r.status<>'ready_to_commit' then raise exception 'Amendment revision is unavailable' using errcode='40001'; end if;
 perform set_config('servonas.ticket39_revision_id',p_revision_id::text,true);
 v_result:=public.commit_booking_amendment_setup_derived(p_business_id,p_amendment_id,p_revision_id,p_booking_id);
 if coalesce((v_result->>'committed')::boolean,false) is not true then raise exception 'Amendment commit was incomplete' using errcode='40001'; end if;
 update public.booking_amendment_financial_adjustments set discount_adjustment_cents=v_discount_delta
  where business_id=p_business_id and revision_id=p_revision_id;
 update public.bookings set discount_snapshot=s.proposed_financial_snapshot->'discount_snapshot'
  where business_id=p_business_id and id=p_booking_id;
 return v_result;
end $$;
revoke all on function public.commit_ticket39_unpaid_setup_amendment(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.commit_ticket39_unpaid_setup_amendment(uuid,uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
