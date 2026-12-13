begin;

-- Versioned contract: deployed clients can continue using v1 while new clients
-- receive an explicit, fail-closed operational state.
create or replace function public.technician_operational_payment_summary_v2(p_job_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  v_job public.jobs%rowtype;
  v_invoice public.invoices%rowtype;
  v_booking public.bookings%rowtype;
  v_can_collect boolean := false;
  v_due bigint;
  v_state text;
  v_reason text := null;
begin
  select * into v_job from public.jobs where id=p_job_id and not is_deleted;
  if not found then
    return jsonb_build_object('version',2,'payment_state','financial_state_unavailable','collection_authorized',false,'permitted_methods','[]'::jsonb,'authorized_amount_cents',null,'partial_payments_allowed',false,'minimum_partial_payment_cents',null,'reason','job_not_found');
  end if;

  if auth.uid() is null or not (
    public.has_business_role(v_job.business_id,array['owner','admin'])
    or public.is_assigned_technician(v_job.business_id,p_job_id)
  ) then
    return jsonb_build_object('version',2,'payment_state','financial_state_unavailable','collection_authorized',false,'permitted_methods','[]'::jsonb,'authorized_amount_cents',null,'partial_payments_allowed',false,'minimum_partial_payment_cents',null,'reason','access_denied');
  end if;

  v_can_collect := public.can_collect_assigned_job_payment(v_job.business_id,p_job_id);
  select * into v_booking from public.bookings where business_id=v_job.business_id and job_id=p_job_id order by created_at desc limit 1;
  select * into v_invoice from public.invoices where business_id=v_job.business_id and job_id=p_job_id and not is_deleted order by created_at desc limit 1;
  if found then
    if v_booking.id is not null and v_invoice.balance_due_cents=0 and v_booking.balance_due_cents>0 then
      v_state := 'financial_state_unavailable'; v_reason := 'booking_invoice_balance_conflict';
    elsif v_invoice.status in ('void','refunded','draft') then
      v_state := 'office_attention_required'; v_reason := 'invoice_not_collectible';
    else
      v_due := greatest(0,coalesce(v_invoice.balance_due_cents,0));
      if v_due=0 then v_state := 'fully_paid';
      elsif v_job.status in ('scheduled','confirmed','dispatched','en_route','arrived','in_progress') and v_invoice.deposit_required_cents>0 and v_invoice.amount_paid_cents < v_invoice.deposit_required_cents then v_state := 'payment_required_before_delivery';
      else v_state := 'outstanding_balance'; end if;
    end if;
  else
    if v_booking.id is null then
      v_state := 'financial_state_unavailable'; v_reason := 'invoice_and_booking_missing';
    elsif coalesce(v_booking.balance_due_cents,0)=0 then
      v_state := case when coalesce(v_booking.total_cents,0)=0 then 'no_payment_required' else 'fully_paid' end;
    elsif coalesce(v_booking.balance_due_cents,0)>0 then
      v_state := 'office_attention_required'; v_reason := 'booking_without_invoice';
    else
      v_state := 'financial_state_unavailable'; v_reason := 'negative_booking_balance';
    end if;
  end if;

  return jsonb_build_object(
    'version',2,
    'payment_state',coalesce(v_state,'financial_state_unavailable'),
    'collection_authorized',v_state not in ('financial_state_unavailable','office_attention_required') and v_can_collect and v_invoice.id is not null and v_invoice.balance_due_cents>0 and v_invoice.status in ('sent','viewed','partially_paid','overdue'),
    'permitted_methods',case when v_can_collect then jsonb_build_array('cash','check') else '[]'::jsonb end,
    'authorized_amount_cents',case when v_invoice.id is not null and v_invoice.balance_due_cents>0 then v_invoice.balance_due_cents else null end,
    'partial_payments_allowed',case when v_invoice.id is not null then coalesce(v_invoice.allow_partial_payments,false) else false end,
    'minimum_partial_payment_cents',case when v_invoice.id is not null then v_invoice.minimum_partial_payment_cents else null end,
    'reason',v_reason
  );
end;
$$;
revoke all on function public.technician_operational_payment_summary_v2(uuid) from public,anon;
grant execute on function public.technician_operational_payment_summary_v2(uuid) to authenticated;

-- Remove direct technician reads of restricted financial rows. The v2 RPC is
-- the operational projection for assigned employees.
drop policy if exists "assigned technicians read job invoices" on public.invoices;
drop policy if exists "assigned technicians read job invoice lines" on public.invoice_line_items;
drop policy if exists "assigned technicians read job payments" on public.payments;
drop policy if exists "assigned technicians read approved price book" on public.price_book_items;

-- Checkpoint 1 originally granted the manager role broad financial policies.
-- Remove those forward-only policies before installing the owner/admin boundary.
do $$
declare t text;
begin
  foreach t in array array[
    'price_book_categories','tax_rates','price_book_items',
    'financial_document_sequences','estimates','estimate_line_items',
    'estimate_versions','estimate_events','invoices','invoice_line_items',
    'invoice_events','payments','payment_refunds','business_payment_accounts',
    'invoice_fees'
  ] loop
    execute format('drop policy if exists %I on public.%I','financial office reads '||t,t);
    execute format('drop policy if exists %I on public.%I','financial office creates '||t,t);
    execute format('drop policy if exists %I on public.%I','financial office updates '||t,t);
  end loop;
end $$;

drop policy if exists "financial office deletes draft invoice lines" on public.invoice_line_items;
drop policy if exists "financial office deletes draft invoice fees" on public.invoice_fees;
drop policy if exists "financial office deletes draft estimate lines" on public.estimate_line_items;
drop policy if exists "financial office deletes estimate_fees" on public.estimate_fees;
drop policy if exists "financial office reads estimate_fees" on public.estimate_fees;
drop policy if exists "financial office creates estimate_fees" on public.estimate_fees;
drop policy if exists "financial office updates estimate_fees" on public.estimate_fees;
drop policy if exists "office manages customer billing profiles" on public.customer_billing_profiles;
drop policy if exists "office reads job pricing snapshots" on public.job_pricing_snapshots;
drop policy if exists "office reads payment attempts" on public.payment_attempts;
drop policy if exists "office reads billing audit" on public.billing_audit_events;
drop policy if exists "office manages customer payment references" on public.customer_payment_methods;

create policy "authorized administrators read invoices" on public.invoices for select to authenticated
  using (public.has_business_role(business_id,array['owner','admin']));
create policy "authorized administrators read invoice lines" on public.invoice_line_items for select to authenticated
  using (public.has_business_role(business_id,array['owner','admin']));
create policy "authorized administrators read payments" on public.payments for select to authenticated
  using (public.has_business_role(business_id,array['owner','admin']));

create policy "authorized administrators read price book" on public.price_book_items for select to authenticated
  using (public.has_business_role(business_id,array['owner','admin']));
create policy "authorized administrators read estimates" on public.estimates for select to authenticated
  using (public.has_business_role(business_id,array['owner','admin']));
create policy "authorized administrators read estimate lines" on public.estimate_line_items for select to authenticated
  using (public.has_business_role(business_id,array['owner','admin']));
create policy "authorized administrators read billing accounts" on public.business_payment_accounts for select to authenticated
  using (public.has_business_role(business_id,array['owner','admin']));
create policy "authorized administrators read job pricing snapshots" on public.job_pricing_snapshots for select to authenticated
  using (public.has_business_role(business_id,array['owner','admin']));
create policy "authorized administrators read payment attempts" on public.payment_attempts for select to authenticated
  using (public.has_business_role(business_id,array['owner','admin']));
create policy "authorized administrators read billing audit" on public.billing_audit_events for select to authenticated
  using (public.has_business_role(business_id,array['owner','admin']));
create policy "authorized administrators manage customer payment references" on public.customer_payment_methods for all to authenticated
  using (public.has_business_role(business_id,array['owner','admin']))
  with check (public.has_business_role(business_id,array['owner','admin']));

create policy "authorized administrators create invoices" on public.invoices for insert to authenticated
  with check (public.has_business_role(business_id,array['owner','admin']));
create policy "authorized administrators update invoices" on public.invoices for update to authenticated
  using (public.has_business_role(business_id,array['owner','admin']))
  with check (public.has_business_role(business_id,array['owner','admin']));

create policy "authorized administrators manage estimate fees" on public.estimate_fees for all to authenticated
  using (public.has_business_role(business_id,array['owner','admin']))
  with check (public.has_business_role(business_id,array['owner','admin']));
create policy "authorized administrators manage customer billing profiles" on public.customer_billing_profiles for all to authenticated
  using (public.has_business_role(business_id,array['owner','admin']))
  with check (public.has_business_role(business_id,array['owner','admin']));

do $$
declare t text;
begin
  foreach t in array array[
    'price_book_categories','tax_rates','price_book_items','financial_document_sequences',
    'estimates','estimate_line_items','estimate_versions','estimate_events','invoices',
    'invoice_line_items','invoice_events','payments','payment_refunds','business_payment_accounts',
    'invoice_fees'
  ] loop
    execute format('drop policy if exists %I on public.%I','authorized administrators manage '||t,t);
    execute format('create policy %I on public.%I for all to authenticated using (public.has_business_role(business_id,array[''owner'',''admin''])) with check (public.has_business_role(business_id,array[''owner'',''admin'']))','authorized administrators manage '||t,t);
  end loop;
end $$;

commit;
