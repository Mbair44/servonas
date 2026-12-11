-- Jira #39 Phase 5: server-derived amendment commit boundary.
-- Callers provide identities only. Financial values are read from accepted,
-- immutable evidence and never accepted from the client.
begin;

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
commit;
