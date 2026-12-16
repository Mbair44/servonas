-- Jira #39 paid setup amendments. The application route remains gated and
-- continues to call only the unpaid commit. No provider call is made here.
begin;

create table public.booking_amendment_invoice_adjustments (
 id uuid primary key default gen_random_uuid(), business_id uuid not null,
 amendment_id uuid not null, revision_id uuid not null, booking_id uuid not null,
 invoice_id uuid, original_total_cents bigint not null, revised_total_cents bigint not null,
 original_balance_cents bigint not null, revised_balance_cents bigint not null,
 gross_paid_cents bigint not null, net_collected_cents bigint not null,
 additional_amount_due_cents bigint not null, collected_overpayment_cents bigint not null,
 original_tax_snapshot jsonb not null, revised_tax_snapshot jsonb not null,
 created_at timestamptz not null default now(), unique(business_id,id),unique(business_id,revision_id),
 foreign key(business_id,amendment_id,revision_id,booking_id)
  references public.booking_amendment_revisions(business_id,amendment_id,id,booking_id) on delete restrict,
 foreign key(business_id,invoice_id) references public.invoices(business_id,id) on delete restrict,
 check(original_total_cents>=0 and revised_total_cents>=0 and original_balance_cents>=0 and revised_balance_cents>=0
  and gross_paid_cents>0 and net_collected_cents>=0 and additional_amount_due_cents>=0 and collected_overpayment_cents>=0),
 check(jsonb_typeof(original_tax_snapshot)='object' and jsonb_typeof(revised_tax_snapshot)='object')
);
create index booking_amendment_invoice_adjustments_booking_idx on public.booking_amendment_invoice_adjustments(business_id,booking_id,created_at);
alter table public.booking_amendment_invoice_adjustments enable row level security;
create policy "paid amendment adjustments staff read" on public.booking_amendment_invoice_adjustments
 for select to authenticated using(public.has_business_role(business_id,array['owner','admin','manager']));
revoke all on public.booking_amendment_invoice_adjustments from public,anon,authenticated,service_role;
grant select on public.booking_amendment_invoice_adjustments to authenticated,service_role;

create function public.commit_ticket39_paid_setup_amendment(
 p_business_id uuid,p_amendment_id uuid,p_revision_id uuid,p_booking_id uuid
) returns jsonb language plpgsql security definer set search_path=public,extensions as $$
declare
 b public.bookings; r public.booking_amendment_revisions; a public.booking_amendments;
 s public.booking_amendment_financial_snapshots; acceptance public.booking_amendment_acceptances;
 i public.invoices; prior_invoice_adjustment public.booking_amendment_invoice_adjustments;
 first_invoice_adjustment public.booking_amendment_invoice_adjustments;
 adjustment_id uuid; invoice_adjustment_id uuid; fulfillment_id uuid;
 gross_paid bigint; refunded bigint; net_collected bigint; new_subtotal bigint; new_discount bigint;
 new_tax bigint; new_total bigint; new_balance bigint; additional_due bigint; overpayment bigint;
 invoice_count int; pending_count int; tax_sum bigint; expected_total bigint; v_result jsonb;
begin
 if auth.role()<>'service_role' then raise exception 'Trusted backend is required' using errcode='42501'; end if;
 perform public.lock_booking_financial_operations(p_business_id,p_booking_id);
 select * into r from public.booking_amendment_revisions
  where business_id=p_business_id and amendment_id=p_amendment_id and id=p_revision_id and booking_id=p_booking_id for update;
 if not found then raise exception 'Amendment identity mismatch' using errcode='23503'; end if;
 if r.status='committed' then
  select jsonb_build_object('committed',true,'idempotent',true,'revision_id',r.id,'adjustment_id',f.id,'invoice_adjustment_id',x.id)
   into v_result from public.booking_amendment_financial_adjustments f
   join public.booking_amendment_invoice_adjustments x on x.business_id=f.business_id and x.revision_id=f.revision_id
   where f.business_id=p_business_id and f.revision_id=r.id;
  if v_result is null then raise exception 'Committed amendment evidence is incomplete' using errcode='40001'; end if;
  return v_result;
 end if;
 if r.status not in ('awaiting_acceptance','ready_to_commit') or r.preview_expires_at<=now() or r.acceptance_expires_at<=now()
  or exists(select 1 from public.booking_amendment_revisions newer where newer.business_id=p_business_id and newer.supersedes_revision_id=r.id)
  then raise exception 'Amendment revision is stale or expired' using errcode='40001'; end if;
 select * into a from public.booking_amendments where business_id=p_business_id and id=p_amendment_id and booking_id=p_booking_id for update;
 if not found or a.amendment_type<>'setup_change' or a.actor_user_id is null or not exists(
  select 1 from public.business_members m where m.business_id=p_business_id and m.user_id=a.actor_user_id and m.role in ('owner','admin'))
  then raise exception 'Authorized staff proposal is required' using errcode='42501'; end if;
 select * into acceptance from public.booking_amendment_acceptances
  where business_id=p_business_id and amendment_id=p_amendment_id and revision_id=r.id and booking_id=p_booking_id
   and expires_at>now() and invalidated_at is null for update;
 if not found or acceptance.agreement_fingerprint is distinct from
  encode(digest(convert_to(r.proposal_fingerprint||':'||acceptance.displayed_summary_hash,'utf8'),'sha256'),'hex')
  then raise exception 'Valid acceptance for the exact revision is required' using errcode='42501'; end if;
 if acceptance.acceptance_method='staff_recorded' and nullif(trim(acceptance.acceptance_reason),'') is null
  then raise exception 'Staff acceptance reason is required' using errcode='42501'; end if;
 select * into b from public.bookings where business_id=p_business_id and id=p_booking_id for update;
 if not found or b.status not in ('pending_payment','paid','confirmed') or coalesce(b.amount_paid_cents,0)<=0
  then raise exception 'A paid booking is required' using errcode='55000'; end if;
 if r.base_booking_revision::timestamptz is distinct from b.updated_at then raise exception 'Booking changed after acceptance' using errcode='40001'; end if;
 select * into s from public.booking_amendment_financial_snapshots
  where business_id=p_business_id and amendment_id=p_amendment_id and revision_id=r.id and booking_id=p_booking_id for update;
 if not found or s.financial_fingerprint is distinct from a.proposal_fingerprint
  or not(s.original_financial_snapshot ? 'tax_snapshot')
  or s.original_financial_snapshot->'tax_snapshot' is distinct from b.tax_snapshot
  or (s.original_financial_snapshot->>'subtotal_cents')::bigint is distinct from b.subtotal_cents::bigint
  or (s.original_financial_snapshot->>'discount_cents')::bigint is distinct from b.discount_cents::bigint
  or (s.original_financial_snapshot->>'tax_cents')::bigint is distinct from b.tax_cents::bigint
  or (s.original_financial_snapshot->>'total_cents')::bigint is distinct from b.total_cents::bigint
  or (s.original_financial_snapshot->>'amount_paid_cents')::bigint is distinct from b.amount_paid_cents::bigint
  or (s.original_financial_snapshot->>'refunded_cents')::bigint is distinct from coalesce(b.refunded_cents,0)::bigint
  or (s.original_financial_snapshot->>'balance_due_cents')::bigint is distinct from b.balance_due_cents::bigint
  then raise exception 'Accepted original financial or tax evidence is stale' using errcode='40001'; end if;
 if jsonb_typeof(s.tax_snapshot)<>'object' or (s.tax_snapshot->>'version')::int is distinct from 2
  or jsonb_typeof(s.tax_snapshot->'lines')<>'array'
  then raise exception 'Versioned proposed tax evidence is required' using errcode='23514'; end if;
 -- Keep Jira #8's accepted booking recognition contract attached to its
 -- original transaction; a setup amendment cannot create or rewrite it.
 if s.tax_snapshot->'taxLifecycle' is distinct from b.tax_snapshot->'taxLifecycle'
  then raise exception 'Original tax recognition evidence changed' using errcode='23514'; end if;
 -- Jira #8 must supply a recorded Stripe Tax transaction before automatic-tax
 -- paid amendments can pass this boundary. A calculation alone is insufficient.
 if exists(select 1 from public.business_billing_settings bs where bs.business_id=p_business_id and bs.tax_enabled and bs.tax_calculation_method='automatic')
  or b.tax_snapshot#>>'{settings,calculationMethod}'='automatic' or s.tax_snapshot#>>'{settings,calculationMethod}'='automatic'
  then raise exception 'Stripe Tax transaction recording is required for paid amendments' using errcode='0A000'; end if;
 if exists(select 1 from jsonb_array_elements(s.tax_snapshot->'lines') line
  where coalesce(line->>'taxCents','') !~ '^[0-9]+$' or coalesce(line->>'amountCents','') !~ '^[0-9]+$')
  then raise exception 'Proposed tax lines are incomplete' using errcode='23514'; end if;
 if (select count(*) from jsonb_array_elements(s.tax_snapshot->'lines') line)<>
    (select count(distinct line->>'id') from jsonb_array_elements(s.tax_snapshot->'lines') line)
  then raise exception 'Proposed tax line identities are duplicated' using errcode='23514'; end if;
 if exists(
  select 1 from jsonb_array_elements(coalesce(b.tax_snapshot->'lines','[]'::jsonb)) old_line
  left join jsonb_array_elements(s.tax_snapshot->'lines') new_line on new_line->>'id'=old_line->>'id'
  where old_line->>'id'<>'rental_setup_service' and not starts_with(old_line->>'id','rental_setup_service:')
   and (new_line is null or coalesce((new_line->>'amountCents')::bigint,0)+coalesce((new_line->>'discountCents')::bigint,0)
    is distinct from coalesce((old_line->>'amountCents')::bigint,0)+coalesce((old_line->>'discountCents')::bigint,0))
 ) or exists(
  select 1 from jsonb_array_elements(s.tax_snapshot->'lines') new_line
  where new_line->>'id'<>'rental_setup_service' and not starts_with(new_line->>'id','rental_setup_service:')
   and not exists(select 1 from jsonb_array_elements(coalesce(b.tax_snapshot->'lines','[]'::jsonb)) old_line where old_line->>'id'=new_line->>'id')
 ) then raise exception 'Accepted rental and delivery amounts changed outside setup' using errcode='23514'; end if;
 select coalesce(sum((line->>'taxCents')::bigint),0) into tax_sum from jsonb_array_elements(s.tax_snapshot->'lines') line;
 new_subtotal:=(s.proposed_financial_snapshot->>'subtotal_cents')::bigint;
 new_discount:=(s.proposed_financial_snapshot->>'discount_cents')::bigint;
 new_tax:=(s.proposed_financial_snapshot->>'tax_cents')::bigint;
 new_total:=(s.proposed_financial_snapshot->>'total_cents')::bigint;
 new_balance:=(s.proposed_financial_snapshot->>'balance_due_cents')::bigint;
 if (select coalesce(sum((line->>'amountCents')::bigint+coalesce((line->>'discountCents')::bigint,0)),0)
      from jsonb_array_elements(s.tax_snapshot->'lines') line where line->>'id'<>'delivery') is distinct from new_subtotal
  or (select coalesce(sum(coalesce((line->>'discountCents')::bigint,0)),0)
      from jsonb_array_elements(s.tax_snapshot->'lines') line) is distinct from new_discount
  then raise exception 'Proposed tax line amounts do not reconcile with booking subtotal and discount' using errcode='23514'; end if;
 expected_total:=new_subtotal-new_discount+coalesce(b.delivery_fee_cents,0)+
  (case when s.tax_snapshot#>>'{settings,displayMode}'='inclusive' then 0 else new_tax end);
 if new_subtotal is null or new_discount is null or new_tax is null or new_total is null or new_balance is null
  or least(new_subtotal,new_discount,new_tax,new_total,new_balance)<0 or new_discount>new_subtotal or tax_sum<>new_tax
  or new_total<>expected_total
  then raise exception 'Accepted revised financial and tax totals do not reconcile' using errcode='23514'; end if;
 -- All related payment rows are locked before the ledger is read. Collection
 -- writers share lock_booking_financial_operations with this RPC.
 perform 1 from public.payments p where p.business_id=p_business_id
  and (p.booking_id=p_booking_id or (b.job_id is not null and p.job_id=b.job_id)) for update;
 select count(*) into pending_count from public.payments p where p.business_id=p_business_id
  and (p.booking_id=p_booking_id or (b.job_id is not null and p.job_id=b.job_id))
  and p.status in ('pending','requires_action','processing');
 if pending_count>0 then raise exception 'Concurrent payment requires a new preview' using errcode='40001'; end if;
 select coalesce(sum(p.amount_cents),0),coalesce(sum(p.refunded_amount_cents),0)
  into gross_paid,refunded from public.payments p where p.business_id=p_business_id
   and (p.booking_id=p_booking_id or (b.job_id is not null and p.job_id=b.job_id))
   and p.status in ('succeeded','partially_refunded','refunded');
 if exists(select 1 from public.payments p where p.business_id=p_business_id
   and (p.booking_id=p_booking_id or (b.job_id is not null and p.job_id=b.job_id))
   and p.status in ('succeeded','partially_refunded','refunded') and p.currency<>'USD')
  then raise exception 'Payment currency requires financial review' using errcode='55000'; end if;
 net_collected:=gross_paid-refunded;
 if gross_paid is distinct from b.amount_paid_cents::bigint or refunded is distinct from coalesce(b.refunded_cents,0)::bigint
  or refunded>0 or b.balance_due_cents is distinct from greatest(0,b.total_cents-net_collected)
  then raise exception 'Payment ledger changed or prior refund requires manual review' using errcode='40001'; end if;
 perform 1 from public.payment_refunds pr join public.payments p on p.business_id=pr.business_id and p.id=pr.payment_id
  where pr.business_id=p_business_id and (p.booking_id=p_booking_id or (b.job_id is not null and p.job_id=b.job_id)) for update of pr;
 if exists(select 1 from public.payment_refunds pr join public.payments p on p.business_id=pr.business_id and p.id=pr.payment_id
   where pr.business_id=p_business_id and (p.booking_id=p_booking_id or (b.job_id is not null and p.job_id=b.job_id)) and pr.status='pending')
  or exists(select 1 from public.booking_amendment_refund_intents ri where ri.business_id=p_business_id and ri.booking_id=p_booking_id and ri.status in ('pending','processing','unknown'))
  then raise exception 'Pending refund requires financial review' using errcode='55000'; end if;
 new_balance:=greatest(0,new_total-net_collected);
 additional_due:=greatest(0,new_balance-b.balance_due_cents);
 overpayment:=greatest(0,net_collected-new_total);
 if additional_due>0 and (b.balance_charge_scheduled_for is not null or b.final_payment_authorized_at is not null)
  then raise exception 'Existing automatic balance collection requires renewed authorization' using errcode='55000'; end if;
 if (s.proposed_financial_snapshot->>'balance_due_cents')::bigint is distinct from new_balance
  or (s.proposed_financial_snapshot->>'additional_amount_due_cents')::bigint is distinct from additional_due
  or (s.proposed_financial_snapshot->>'collected_overpayment_cents')::bigint is distinct from overpayment
  then raise exception 'Accepted balance changed after preview' using errcode='40001'; end if;
 if exists(select 1 from public.invoices x where x.business_id=p_business_id and x.job_id=b.job_id
   and not x.is_deleted and x.status in ('void','uncollectible','refunded'))
  then raise exception 'Immutable invoice requires manual review' using errcode='55000'; end if;
 select count(*) into invoice_count from public.invoices x where x.business_id=p_business_id and x.job_id=b.job_id and not x.is_deleted and x.status<>'void';
 if invoice_count>1 then raise exception 'Multiple invoices require manual review' using errcode='55000'; end if;
 if invoice_count=1 then
  select * into i from public.invoices x where x.business_id=p_business_id and x.job_id=b.job_id and not x.is_deleted and x.status<>'void' for update;
  select * into prior_invoice_adjustment from public.booking_amendment_invoice_adjustments x
   where x.business_id=p_business_id and x.booking_id=p_booking_id order by x.created_at desc,x.id desc limit 1 for update;
  if found then
   select * into first_invoice_adjustment from public.booking_amendment_invoice_adjustments x
    where x.business_id=p_business_id and x.booking_id=p_booking_id order by x.created_at,x.id limit 1;
  end if;
  if i.currency<>'USD' or (prior_invoice_adjustment.id is null and (i.grand_total_cents is distinct from b.total_cents::bigint
      or i.balance_due_cents is distinct from b.balance_due_cents::bigint))
   or (prior_invoice_adjustment.id is not null and (prior_invoice_adjustment.invoice_id is distinct from i.id
      or prior_invoice_adjustment.revised_total_cents is distinct from b.total_cents::bigint
      or prior_invoice_adjustment.revised_balance_cents is distinct from b.balance_due_cents::bigint
      or i.grand_total_cents is distinct from first_invoice_adjustment.original_total_cents
      or i.balance_due_cents is distinct from first_invoice_adjustment.original_balance_cents))
   or i.amount_paid_cents is distinct from gross_paid or coalesce(i.amount_refunded_cents,0)<>0
   then raise exception 'Existing invoice differs from accepted booking' using errcode='40001'; end if;
 end if;
 if exists(select 1 from public.booking_amendment_financial_adjustments f where f.business_id=p_business_id and f.revision_id=r.id)
  then raise exception 'Conflicting amendment execution evidence' using errcode='40001'; end if;
 if r.status='awaiting_acceptance' then
  insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status) values(txid_current(),r.id,'awaiting_acceptance','ready_to_commit');
  update public.booking_amendment_revisions set status='ready_to_commit' where id=r.id;
  delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id;
  insert into public.booking_amendment_revision_events(business_id,revision_id,amendment_id,booking_id,from_status,to_status,actor_user_id)
   values(p_business_id,r.id,p_amendment_id,p_booking_id,'awaiting_acceptance','ready_to_commit',a.actor_user_id);
 end if;
 perform set_config('servonas.amendment_commit_derived','true',true);
 perform set_config('servonas.ticket39_revision_id',p_revision_id::text,true);
 insert into public.booking_amendment_financial_adjustments(
  business_id,amendment_id,revision_id,booking_id,setup_principal_adjustment_cents,minimum_adjustment_cents,
  discount_adjustment_cents,tax_adjustment_cents,outstanding_adjustment_cents,additional_amount_due_cents,
  collected_overpayment_cents,tax_reconciliation_status,adjustment_snapshot)
 values(p_business_id,p_amendment_id,p_revision_id,p_booking_id,
  coalesce((s.proposed_financial_snapshot->>'setup_principal_adjustment_cents')::bigint,0),
  coalesce((s.proposed_financial_snapshot->>'minimum_adjustment_cents')::bigint,0),
  new_discount-b.discount_cents,new_tax-b.tax_cents,new_balance-b.balance_due_cents,
  additional_due,overpayment,'verified',jsonb_build_object('kind','paid_setup_change','originalTotalCents',b.total_cents,
   'revisedTotalCents',new_total,'grossPaidCents',gross_paid,'netCollectedCents',net_collected,
   'additionalAmountDueCents',additional_due,'collectedOverpaymentCents',overpayment,'inventoryDelta','[]'::jsonb))
 returning id into adjustment_id;
 update public.bookings set subtotal_cents=new_subtotal,discount_cents=new_discount,tax_cents=new_tax,total_cents=new_total,
  balance_due_cents=new_balance,balance_charge_scheduled_for=case when new_balance=0 then null else b.balance_charge_scheduled_for end,
  tax_snapshot=s.tax_snapshot,
  discount_snapshot=case when s.proposed_financial_snapshot ? 'discount_snapshot' then s.proposed_financial_snapshot->'discount_snapshot' else b.discount_snapshot end,updated_at=now()
  where business_id=p_business_id and id=p_booking_id;
 insert into public.booking_amendment_invoice_adjustments(business_id,amendment_id,revision_id,booking_id,invoice_id,
  original_total_cents,revised_total_cents,original_balance_cents,revised_balance_cents,gross_paid_cents,net_collected_cents,
  additional_amount_due_cents,collected_overpayment_cents,original_tax_snapshot,revised_tax_snapshot)
 values(p_business_id,p_amendment_id,p_revision_id,p_booking_id,i.id,b.total_cents,new_total,b.balance_due_cents,new_balance,
  gross_paid,net_collected,additional_due,overpayment,b.tax_snapshot,s.tax_snapshot) returning id into invoice_adjustment_id;
 insert into public.booking_change_audit(booking_id,business_id,change_source,change_type,old_values,new_values,resulting_total_cents,resulting_balance_due_cents)
 values(p_booking_id,p_business_id,'system','setup_amendment_committed',
  jsonb_build_object('total_cents',b.total_cents,'tax_cents',b.tax_cents,'balance_due_cents',b.balance_due_cents,'amount_paid_cents',b.amount_paid_cents),
  jsonb_build_object('revision_id',r.id,'invoice_adjustment_id',invoice_adjustment_id,'additional_amount_due_cents',additional_due,'collected_overpayment_cents',overpayment),new_total,new_balance);
 insert into public.booking_amendment_fulfillment_revisions(business_id,amendment_id,revision_id,booking_id,fulfillment_snapshot,status)
 values(p_business_id,p_amendment_id,p_revision_id,p_booking_id,coalesce(s.proposed_setup_snapshot,'{}'::jsonb),'pending') returning id into fulfillment_id;
 insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status) values(txid_current(),r.id,'ready_to_commit','committing');
 update public.booking_amendment_revisions set status='committing' where id=r.id;
 delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id;
 insert into public.booking_amendment_transition_context(transaction_id,revision_id,from_status,to_status) values(txid_current(),r.id,'committing','committed');
 update public.booking_amendment_revisions set status='committed' where id=r.id;
 delete from public.booking_amendment_transition_context where transaction_id=txid_current() and revision_id=r.id;
 insert into public.booking_amendment_revision_events(business_id,revision_id,amendment_id,booking_id,from_status,to_status,actor_user_id)
 values(p_business_id,r.id,p_amendment_id,p_booking_id,'ready_to_commit','committed',a.actor_user_id);
 return jsonb_build_object('committed',true,'revision_id',r.id,'adjustment_id',adjustment_id,'invoice_adjustment_id',invoice_adjustment_id,
  'fulfillment_revision_id',fulfillment_id,'additional_amount_due_cents',additional_due,'collected_overpayment_cents',overpayment,
  'collection_initialized',false,'refund_initialized',false);
end; $$;
revoke all on function public.commit_ticket39_paid_setup_amendment(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.commit_ticket39_paid_setup_amendment(uuid,uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
