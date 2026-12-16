-- Forward correction to 20261216000100. No backfill, activation or provider calls.
begin;

-- Earlier-policy jobs need explicit reconciliation before changing recognition.
do $$ begin
 if exists(select 1 from public.stripe_tax_lifecycle_jobs) then
  raise exception 'Tax lifecycle jobs exist; reconcile prior recognition before applying this migration';
 end if;
end $$;

-- A booking's cached balance alone is insufficient. Count successful,
-- tenant-scoped collections net of refunds. Cash/check are accepted only when
-- recorded as successful offline payments. Invoice-only links must resolve
-- unambiguously to this booking's job.
create function public.forward_tax_booking_fully_paid(p_business_id uuid,p_booking_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select coalesce((
  select b.status in ('confirmed','paid','completed') and b.total_cents>0
   and b.amount_paid_cents>=b.total_cents and b.balance_due_cents=0
   and coalesce((
    select sum(greatest(p.amount_cents-coalesce(p.refunded_amount_cents,0),0))
    from public.payments p
    where p.business_id=b.business_id and p.status in ('succeeded','partially_refunded')
     and ((p.provider='stripe' and p.provider_account_id=b.tax_snapshot#>>'{taxLifecycle,connectedAccountId}')
       or (p.provider='offline' and p.payment_method_type in ('cash','check')))
     and (p.booking_id=b.id or (p.booking_id is null and b.job_id is not null
       and (select count(*) from public.bookings other where other.business_id=b.business_id and other.job_id=b.job_id)=1
       and (p.job_id=b.job_id or exists(select 1 from public.invoices i
        where i.id=p.invoice_id and i.business_id=b.business_id and i.job_id=b.job_id))))
   ),0)>=b.total_cents
  from public.bookings b where b.id=p_booking_id and b.business_id=p_business_id
 ),false)
$$;

create function public.enqueue_final_booking_tax(p_business_id uuid,p_booking_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare b public.bookings; e jsonb; expected_tax bigint; valid boolean;
begin
 select * into b from public.bookings where id=p_booking_id and business_id=p_business_id
  and tax_snapshot#>>'{taxLifecycle,recognition}'='final_payment' for update;
 if not found then return; end if;
 e:=b.tax_snapshot->'taxLifecycle';
 if e is null or e->>'version'<>'1' or e->>'recognition'<>'final_payment' then return; end if;
 if coalesce(e->>'startAt','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' then return; end if;
 if b.created_at < (e->>'startAt')::timestamptz then return; end if;
 if not public.forward_tax_booking_fully_paid(p_business_id,p_booking_id) then return; end if;
 -- #39 can update the current snapshot before its revision commits. Defer
 -- until committed adjustment evidence reconciles with the accepted total.
 select coalesce(sum(a.tax_adjustment_cents),0) into expected_tax
 from public.booking_amendment_financial_adjustments a
 join public.booking_amendment_revisions r on r.id=a.revision_id and r.business_id=a.business_id
 where a.business_id=p_business_id and a.booking_id=p_booking_id and r.status='committed';
 if coalesce(e->>'taxCents','') !~ '^[0-9]+$' or
    (e->>'taxCents')::bigint+expected_tax is distinct from b.tax_cents then return; end if;
 valid:=coalesce(exists(select 1 from public.business_payment_accounts a
  where a.business_id=b.business_id and a.provider='stripe' and a.provider_account_id=e->>'connectedAccountId'),false);
 insert into public.stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,calculation_id,reference,payload,status,last_error)
 values(b.business_id,b.id,e->>'connectedAccountId','booking',b.id,e->>'calculationId','servonas:booking:'||b.id,
  e||jsonb_build_object('recognizedAt',now()),case when valid then 'pending' else 'review' end,
  case when valid then null else 'Connected account ownership changed before final payment' end)
 on conflict do nothing;
 if not exists(select 1 from public.stripe_tax_lifecycle_jobs where business_id=b.business_id and kind='booking' and source_id=b.id) then
  insert into public.stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,reference,payload,status,last_error)
  values(b.business_id,b.id,e->>'connectedAccountId','booking',b.id,'servonas:booking:'||b.id,e,'review','Calculation already assigned');
 end if;
end $$;

-- Payment and booking triggers can run in either order. The second check
-- catches checkout finalization and invoice/cash/check aggregate updates.
create or replace function public.enqueue_forward_booking_tax() returns trigger
language plpgsql security definer set search_path=public as $$
declare target uuid; job uuid;
begin
 if new.status<>'succeeded' then return new; end if;
 target:=new.booking_id;
 if target is null then
  job:=new.job_id;
  if job is null and new.invoice_id is not null then
   select i.job_id into job from public.invoices i where i.id=new.invoice_id and i.business_id=new.business_id;
  end if;
  if job is not null then
   select id into target from public.bookings where business_id=new.business_id and job_id=job
    and (select count(*) from public.bookings b where b.business_id=new.business_id and b.job_id=job)=1;
  end if;
 end if;
 if target is not null then
  perform public.enqueue_final_booking_tax(new.business_id,target);
  perform public.enqueue_final_amendment_tax(new.business_id,target);
 end if;
 return new;
end $$;

create function public.enqueue_final_booking_tax_on_update() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if new.tax_snapshot#>>'{taxLifecycle,recognition}' is distinct from 'final_payment' then return new; end if;
 perform public.enqueue_final_booking_tax(new.business_id,new.id);
 perform public.enqueue_final_amendment_tax(new.business_id,new.id);
 return new;
end $$;

-- #39 revisions wait for the entire revised booking to settle. A standalone
-- additive calculation and matching paid amendment evidence are still required.
create function public.enqueue_final_amendment_tax(p_business_id uuid,p_booking_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare o public.stripe_tax_lifecycle_jobs; a public.booking_amendment_financial_adjustments;
 s public.booking_amendment_financial_snapshots; m public.booking_amendments;
 e jsonb; verified boolean;
begin
 if not public.forward_tax_booking_fully_paid(p_business_id,p_booking_id) then return; end if;
 select * into o from public.stripe_tax_lifecycle_jobs where business_id=p_business_id and kind='booking' and source_id=p_booking_id;
 if not found then return; end if;
 for a in select x.* from public.booking_amendment_financial_adjustments x
  join public.booking_amendment_revisions r on r.id=x.revision_id and r.business_id=x.business_id
  where x.business_id=p_business_id and x.booking_id=p_booking_id and r.status='committed' and x.tax_adjustment_cents<>0
 loop
  select * into s from public.booking_amendment_financial_snapshots where business_id=p_business_id and revision_id=a.revision_id;
  select * into m from public.booking_amendments where business_id=p_business_id and id=a.amendment_id;
  e:=s.tax_snapshot->'taxLifecycleAmendment';
  verified:=coalesce(a.tax_adjustment_cents>0 and e->>'version'='1' and e->>'recognition'='final_payment'
   and e->>'connectedAccountId'=o.connected_account_id and e->>'taxCents'=a.tax_adjustment_cents::text
   and e->>'calculationId' is not null and e->>'calculationId'=s.tax_snapshot->>'calculationId'
   and exists(select 1 from public.payments p where p.business_id=p_business_id and p.booking_id=p_booking_id
    and p.provider='stripe' and p.provider_account_id=o.connected_account_id and p.status='succeeded'
    and p.provider_payment_intent_id=m.stripe_payment_intent_id),false);
  insert into public.stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,original_job_id,calculation_id,reference,payload,status,last_error)
  values(p_business_id,p_booking_id,o.connected_account_id,'amendment',a.revision_id,o.id,
   case when verified then e->>'calculationId' end,'servonas:amendment:'||a.revision_id,
   coalesce(e,'{}'::jsonb)||jsonb_build_object('taxAdjustmentCents',a.tax_adjustment_cents,'recognizedAt',now()),
   case when verified then 'pending' else 'review' end,
   case when not verified then 'Separate additive calculation or verified payment required' end)
  on conflict do nothing;
 end loop;
end $$;

create or replace function public.enqueue_forward_amendment_tax() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if new.status='committed' then
  perform public.enqueue_final_booking_tax(new.business_id,new.booking_id);
  perform public.enqueue_final_amendment_tax(new.business_id,new.booking_id);
 end if;
 return new;
end $$;

create trigger enqueue_final_booking_tax_on_update
 after update of amount_paid_cents,balance_due_cents,total_cents,status,tax_snapshot on public.bookings
 for each row execute function public.enqueue_final_booking_tax_on_update();

-- A confirmed offline refund can also require a tax reversal. Allocation
-- remains explicit and is checked against the posted original transaction.
create or replace function public.enqueue_forward_refund_tax() returns trigger
language plpgsql security definer set search_path=public as $$
declare p public.payments; j public.stripe_tax_lifecycle_jobs; target uuid; job uuid;
begin
 if new.status<>'succeeded' then return new; end if;
 select * into p from public.payments where id=new.payment_id and business_id=new.business_id;
 if not found or not (p.provider='stripe' or (p.provider='offline' and p.payment_method_type in ('cash','check'))) then return new; end if;
 target:=p.booking_id;
 if target is null then
  job:=p.job_id;
  if job is null and p.invoice_id is not null then select i.job_id into job from public.invoices i where i.id=p.invoice_id and i.business_id=new.business_id; end if;
  if job is not null then
   select id into target from public.bookings where business_id=new.business_id and job_id=job
    and (select count(*) from public.bookings b where b.business_id=new.business_id and b.job_id=job)=1;
  end if;
 end if;
 select * into j from public.stripe_tax_lifecycle_jobs where business_id=new.business_id and kind='booking' and source_id=target;
 if not found or (p.provider='stripe' and j.connected_account_id is distinct from p.provider_account_id) then return new; end if;
 insert into public.stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,original_job_id,reference,payload,status,last_error)
 values(j.business_id,j.booking_id,j.connected_account_id,'refund',new.id,j.id,'servonas:refund:'||new.id,
  jsonb_build_object('refundCents',new.amount_cents),'review','Tax allocation required')
 on conflict (business_id,kind,source_id) do nothing;
 return new;
end $$;

revoke all on function public.forward_tax_booking_fully_paid(uuid,uuid),
 public.enqueue_final_booking_tax(uuid,uuid),public.enqueue_final_amendment_tax(uuid,uuid),
 public.enqueue_final_booking_tax_on_update() from public,anon,authenticated;
grant execute on function public.forward_tax_booking_fully_paid(uuid,uuid),
 public.enqueue_final_booking_tax(uuid,uuid),public.enqueue_final_amendment_tax(uuid,uuid) to service_role;
commit;
