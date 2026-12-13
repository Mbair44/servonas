-- Jira #39 setup amendments are durable, non-mutating proposals only.
-- They never enter payment/hold states and cannot change booking totals.
begin;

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

notify pgrst,'reload schema';
commit;
