begin;

-- Jira #127: assignment is operational authority, not financial authority.
alter table public.technician_profiles
  add column if not exists can_collect_cash_check boolean not null default false;

create or replace function public.can_collect_assigned_job_payment(p_business_id uuid,p_job_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists (
    select 1
    from public.job_assignments a
    join public.technician_profiles t on t.business_id=a.business_id and t.id=a.technician_id
    join public.employees e on e.business_id=t.business_id and e.id=t.employee_id
    where a.business_id=p_business_id and a.job_id=p_job_id and a.is_active
      and a.assignment_role='primary' and t.member_user_id=auth.uid()
      and t.is_active and t.is_technician and t.can_be_assigned_jobs
      and t.can_collect_cash_check and e.is_active
  );
$$;
revoke all on function public.can_collect_assigned_job_payment(uuid,uuid) from public,anon;
grant execute on function public.can_collect_assigned_job_payment(uuid,uuid) to authenticated,service_role;

create or replace function public.technician_collection_summary(p_job_id uuid)
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object(
    'collection_required',i.balance_due_cents>0,
    'authorized_amount_cents',greatest(0,i.balance_due_cents),
    'collection_state',case when i.balance_due_cents=0 then 'confirmed' else 'collection_required' end,
    'permitted_methods',jsonb_build_array('cash','check')
  )
  from public.invoices i
  join public.jobs j on j.business_id=i.business_id and j.id=i.job_id and not j.is_deleted
  where i.job_id=p_job_id and i.business_id=j.business_id and not i.is_deleted
    and i.status in('sent','viewed','partially_paid','overdue')
    and public.can_collect_assigned_job_payment(j.business_id,p_job_id)
  order by i.created_at desc limit 1;
$$;
revoke all on function public.technician_collection_summary(uuid) from public,anon;
grant execute on function public.technician_collection_summary(uuid) to authenticated;

create or replace function public.technician_collection_receipt_context(p_payment_id uuid)
returns table(invoice_id uuid, invoice_status text) language sql stable security definer set search_path=public as $$
  select p.invoice_id,i.status
  from public.payments p
  join public.invoices i on i.id=p.invoice_id and i.business_id=p.business_id
  join public.jobs j on j.id=p.job_id and j.business_id=p.business_id and not j.is_deleted
  where p.id=p_payment_id and p.provider='offline'
    and public.can_collect_assigned_job_payment(p.business_id,p.job_id)
  limit 1;
$$;
revoke all on function public.technician_collection_receipt_context(uuid) from public,anon;
grant execute on function public.technician_collection_receipt_context(uuid) to authenticated;

create or replace function public.technician_record_job_payment(p_job_id uuid,p_amount bigint,p_method text,p_received_at timestamptz,p_reference text,p_key text)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_job public.jobs%rowtype; v_invoice public.invoices%rowtype; v_payment uuid; v_balance bigint;
begin
  if auth.uid() is null or p_key is null or length(trim(p_key))<1 then raise exception 'Authentication and idempotency key are required' using errcode='42501'; end if;
  if p_method not in('cash','check') or p_amount<=0 then raise exception 'Only valid cash or check payments are permitted' using errcode='22023'; end if;
  select * into v_job from public.jobs where id=p_job_id and not is_deleted for update;
  if not found or not public.can_collect_assigned_job_payment(v_job.business_id,p_job_id) then raise exception 'Authorized collection is not enabled for this assigned job' using errcode='42501'; end if;
  select id into v_payment from public.payments where business_id=v_job.business_id and idempotency_key=p_key;
  if v_payment is not null then return v_payment; end if;
  select * into v_invoice from public.invoices where business_id=v_job.business_id and job_id=p_job_id and status in('sent','viewed','partially_paid','overdue') and not is_deleted for update;
  if not found or p_amount>v_invoice.balance_due_cents then raise exception 'Payment exceeds the current payable balance' using errcode='23514'; end if;
  if not coalesce(v_invoice.allow_partial_payments,false) and p_amount<>v_invoice.balance_due_cents then raise exception 'Partial employee collection is not enabled for this obligation' using errcode='23514'; end if;
  if coalesce(v_invoice.allow_partial_payments,false) and p_amount<coalesce(v_invoice.minimum_partial_payment_cents,1) then raise exception 'Employee collection is below the permitted minimum' using errcode='23514'; end if;
  insert into public.payments(business_id,customer_id,invoice_id,job_id,provider,amount_cents,status,idempotency_key,payment_method_type,currency,net_amount_cents,paid_at,received_at,offline_reference,recorded_by)
  values(v_job.business_id,v_invoice.customer_id,v_invoice.id,p_job_id,'offline',p_amount,'succeeded',p_key,p_method,v_invoice.currency,p_amount,coalesce(p_received_at,now()),coalesce(p_received_at,now()),nullif(trim(p_reference),''),auth.uid()) returning id into v_payment;
  v_balance:=v_invoice.balance_due_cents-p_amount;
  update public.invoices set amount_paid_cents=amount_paid_cents+p_amount,balance_due_cents=v_balance,status=case when v_balance=0 then 'paid' else 'partially_paid' end,paid_at=case when v_balance=0 then coalesce(p_received_at,now()) else null end,updated_by=auth.uid() where id=v_invoice.id;
  insert into public.invoice_events(business_id,invoice_id,event_type,actor_user_id,metadata) values(v_job.business_id,v_invoice.id,case when v_balance=0 then 'paid' else 'offline_payment_recorded' end,auth.uid(),jsonb_build_object('source','authorized_employee_collection','payment_id',v_payment,'method',p_method,'amount_cents',p_amount,'idempotency_key',p_key));
  return v_payment;
end $$;
revoke all on function public.technician_record_job_payment(uuid,bigint,text,timestamptz,text,text) from public,anon;
grant execute on function public.technician_record_job_payment(uuid,bigint,text,timestamptz,text,text) to authenticated;
revoke all on function public.technician_generate_job_invoice(uuid),public.technician_add_invoice_item(uuid,uuid,numeric),public.technician_present_job_invoice(uuid,bytea,timestamptz) from public,anon,authenticated;

drop policy if exists "assigned technicians read job invoices" on public.invoices;
drop policy if exists "assigned technicians read job invoice lines" on public.invoice_line_items;
drop policy if exists "assigned technicians read job payments" on public.payments;
drop policy if exists "assigned technicians read approved price book" on public.price_book_items;
drop policy if exists "office reads job pricing snapshots" on public.job_pricing_snapshots;
create policy "office reads job pricing snapshots" on public.job_pricing_snapshots for select to authenticated
  using(public.has_business_role(business_id,array['owner','admin']));

commit;
