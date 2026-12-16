-- Forward-only Stripe Tax outbox. No historical backfill or provider calls.
begin;
create table public.stripe_tax_lifecycle_jobs (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete restrict,
 booking_id uuid not null references public.bookings(id) on delete restrict,
 connected_account_id text not null check(connected_account_id ~ '^acct_[A-Za-z0-9]+$'),
 kind text not null check(kind in ('booking','amendment','refund')),
 source_id uuid not null,
 calculation_id text,
 original_job_id uuid references public.stripe_tax_lifecycle_jobs(id) on delete restrict,
 reference text not null unique,
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 status text not null check(status in ('pending','processing','retry','posted','review')),
 stripe_transaction_id text,
 attempts integer not null default 0,
 first_attempt_at timestamptz,
 next_attempt_at timestamptz not null default now(),
 lease_token uuid,
 lease_until timestamptz,
 last_error text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(business_id,kind,source_id),
 unique(connected_account_id,stripe_transaction_id)
);
create unique index stripe_tax_lifecycle_calculation_unique on public.stripe_tax_lifecycle_jobs(connected_account_id,calculation_id) where calculation_id is not null;
create index stripe_tax_lifecycle_ready on public.stripe_tax_lifecycle_jobs(next_attempt_at) where status in ('pending','retry','processing');
alter table public.stripe_tax_lifecycle_jobs enable row level security;
revoke all on public.stripe_tax_lifecycle_jobs from public,anon,authenticated,service_role;
grant select on public.stripe_tax_lifecycle_jobs to service_role;

-- A successful ledger payment is the recognition event only for explicitly
-- opted-in new bookings. Subsequent deposits/balances share the same job.
create function public.enqueue_forward_booking_tax() returns trigger
language plpgsql security definer set search_path=public as $$
declare b public.bookings; e jsonb; valid boolean;
begin
 if new.provider<>'stripe' or new.status<>'succeeded' or new.booking_id is null then return new; end if;
 select * into b from public.bookings where id=new.booking_id and business_id=new.business_id;
 if not found then return new; end if;
 e:=b.tax_snapshot->'taxLifecycle';
 if e is null or e->>'version'<>'1' or e->>'recognition'<>'first_successful_payment' then return new; end if;
 if coalesce(e->>'startAt','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' then return new; end if;
 if b.created_at < (e->>'startAt')::timestamptz then return new; end if;
 valid:=coalesce(e->>'connectedAccountId'=new.provider_account_id
   and e->>'calculationId'=b.tax_snapshot->>'calculationId'
   and e->>'taxCents'=b.tax_cents::text
   and exists(select 1 from public.business_payment_accounts a where a.business_id=b.business_id and a.provider='stripe' and a.provider_account_id=new.provider_account_id),false);
 insert into public.stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,calculation_id,reference,payload,status,last_error)
 values(b.business_id,b.id,coalesce(e->>'connectedAccountId',new.provider_account_id),'booking',b.id,
   e->>'calculationId','servonas:booking:'||b.id,e||jsonb_build_object('recognizedAt',now()),case when valid then 'pending' else 'review' end,
   case when valid then null else 'Accepted tax or account changed before recognition' end)
 on conflict do nothing;
 if not exists(select 1 from public.stripe_tax_lifecycle_jobs where business_id=b.business_id and kind='booking' and source_id=b.id) then
  insert into public.stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,reference,payload,status,last_error)
  values(b.business_id,b.id,e->>'connectedAccountId','booking',b.id,'servonas:booking:'||b.id,e,'review','Calculation already assigned to another source');
 end if;
 return new;
end $$;
create trigger enqueue_forward_booking_tax after insert or update of status on public.payments
 for each row execute function public.enqueue_forward_booking_tax();

-- Only separately calculated, strictly additive paid amendments can post.
-- Other committed tax changes remain visible for accounting review.
create function public.enqueue_forward_amendment_tax() returns trigger
language plpgsql security definer set search_path=public as $$
declare o public.stripe_tax_lifecycle_jobs; s public.booking_amendment_financial_snapshots;
 a public.booking_amendment_financial_adjustments; m public.booking_amendments;
 e jsonb; verified boolean; delta bigint;
begin
 if new.status<>'committed' or old.status='committed' then return new; end if;
 select * into o from public.stripe_tax_lifecycle_jobs where business_id=new.business_id and kind='booking' and source_id=new.booking_id;
 if not found then return new; end if;
 select * into a from public.booking_amendment_financial_adjustments where business_id=new.business_id and revision_id=new.id;
 if not found or a.tax_adjustment_cents=0 then return new; end if;
 delta:=a.tax_adjustment_cents;
 select * into s from public.booking_amendment_financial_snapshots where business_id=new.business_id and revision_id=new.id;
 select * into m from public.booking_amendments where business_id=new.business_id and id=new.amendment_id;
 e:=s.tax_snapshot->'taxLifecycleAmendment';
 verified:=coalesce(delta>0 and e->>'version'='1' and e->>'connectedAccountId'=o.connected_account_id
  and e->>'taxCents'=delta::text and e->>'calculationId' is not null
  and e->>'calculationId'=s.tax_snapshot->>'calculationId'
  and exists(select 1 from public.payments p where p.business_id=new.business_id and p.booking_id=new.booking_id
   and p.provider='stripe' and p.provider_account_id=o.connected_account_id and p.status='succeeded'
   and p.provider_payment_intent_id=m.stripe_payment_intent_id),false);
 insert into public.stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,original_job_id,calculation_id,reference,payload,status,last_error)
 values(new.business_id,new.booking_id,o.connected_account_id,'amendment',new.id,o.id,
   case when verified then e->>'calculationId' else null end,'servonas:amendment:'||new.id,
   coalesce(e,'{}'::jsonb)||jsonb_build_object('taxAdjustmentCents',delta,'recognizedAt',now()),
   case when verified then 'pending' else 'review' end,
   case when verified then null else 'Separate additive calculation or verified payment required' end)
 on conflict do nothing;
 if not exists(select 1 from public.stripe_tax_lifecycle_jobs where business_id=new.business_id and kind='amendment' and source_id=new.id) then
  insert into public.stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,original_job_id,reference,payload,status,last_error)
  values(new.business_id,new.booking_id,o.connected_account_id,'amendment',new.id,o.id,'servonas:amendment:'||new.id,
   coalesce(e,'{}'::jsonb),'review','Calculation already assigned to another source');
 end if;
 return new;
end $$;
create trigger enqueue_forward_amendment_tax after update of status on public.booking_amendment_revisions
 for each row execute function public.enqueue_forward_amendment_tax();

-- Refunds require an explicit allocation from #116/#39. No proportional
-- estimate is made from the refunded payment amount.
create function public.enqueue_forward_refund_tax() returns trigger
language plpgsql security definer set search_path=public as $$
declare p public.payments; j public.stripe_tax_lifecycle_jobs;
begin
 if new.status<>'succeeded' then return new; end if;
 select * into p from public.payments where id=new.payment_id and business_id=new.business_id;
 if not found or p.provider<>'stripe' or p.booking_id is null then return new; end if;
 select * into j from public.stripe_tax_lifecycle_jobs where business_id=new.business_id and kind='booking' and source_id=p.booking_id;
 if not found or j.connected_account_id is distinct from p.provider_account_id then return new; end if;
 insert into public.stripe_tax_lifecycle_jobs(business_id,booking_id,connected_account_id,kind,source_id,original_job_id,reference,payload,status,last_error)
 values(j.business_id,j.booking_id,j.connected_account_id,'refund',new.id,j.id,'servonas:refund:'||new.id,
   jsonb_build_object('refundCents',new.amount_cents),'review','Tax allocation required')
 on conflict (business_id,kind,source_id) do nothing;
 return new;
end $$;
create trigger enqueue_forward_refund_tax after insert or update of status on public.payment_refunds
 for each row execute function public.enqueue_forward_refund_tax();

-- Server-only allocation contract. Lines use original calculation references,
-- amountCents in the original tax behavior, and taxCents separately.
create function public.allocate_forward_tax_refund(p_business_id uuid,p_refund_id uuid,p_lines jsonb,p_non_tax_cents bigint,p_original_job_id uuid default null)
returns void language plpgsql security definer set search_path=public as $$
declare j public.stripe_tax_lifecycle_jobs; o public.stripe_tax_lifecycle_jobs;
 l jsonb; original jsonb; used_amount bigint; used_tax bigint; a bigint; t bigint; total bigint:=0;
begin
 select * into j from public.stripe_tax_lifecycle_jobs where business_id=p_business_id and kind='refund' and source_id=p_refund_id for update;
 if not found then raise exception 'Forward refund not found'; end if;
 select * into o from public.stripe_tax_lifecycle_jobs where id=coalesce(p_original_job_id,j.original_job_id)
   and business_id=p_business_id and booking_id=j.booking_id and connected_account_id=j.connected_account_id
   and kind in ('booking','amendment') for update;
 if not found or o.status<>'posted' then raise exception 'Original transaction is not posted'; end if;
 if j.status<>'review' or j.payload ? 'lines' then
   if j.original_job_id=o.id and j.payload->'lines'=p_lines and (j.payload->>'nonTaxCents')::bigint=p_non_tax_cents then return; end if;
   raise exception 'Refund allocation already set';
 end if;
 if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines)=0 or p_non_tax_cents is null or p_non_tax_cents<0
   or (select count(*)<>count(distinct x->>'reference') from jsonb_array_elements(p_lines) x) then raise exception 'Invalid allocation'; end if;
 for l in select value from jsonb_array_elements(p_lines) loop
   select value into original from jsonb_array_elements(o.payload->'lines') where value->>'reference'=l->>'reference';
   if not found or coalesce(l->>'amountCents','') !~ '^[0-9]+$' or coalesce(l->>'taxCents','') !~ '^[0-9]+$' then raise exception 'Invalid tax line'; end if;
   a:=(l->>'amountCents')::bigint; t:=(l->>'taxCents')::bigint;
   select coalesce(sum((x->>'amountCents')::bigint),0),coalesce(sum((x->>'taxCents')::bigint),0)
     into used_amount,used_tax from public.stripe_tax_lifecycle_jobs r
     cross join lateral jsonb_array_elements(coalesce(r.payload->'lines','[]'::jsonb)) x
     where r.original_job_id=o.id and r.kind='refund' and r.id<>j.id and x->>'reference'=l->>'reference';
   if a+t=0 or used_amount+a>(original->>'amountCents')::bigint or used_tax+t>(original->>'taxCents')::bigint then raise exception 'Refund exceeds original tax line'; end if;
   total:=total+a+case when o.payload->>'displayMode'='exclusive' then t else 0 end;
 end loop;
 if total+p_non_tax_cents<>(j.payload->>'refundCents')::bigint then raise exception 'Refund amount does not reconcile'; end if;
 update public.stripe_tax_lifecycle_jobs set original_job_id=o.id,payload=payload||jsonb_build_object('lines',p_lines,'nonTaxCents',p_non_tax_cents,
  'fullReversal',jsonb_array_length(p_lines)=jsonb_array_length(o.payload->'lines') and not exists(
   select 1 from jsonb_array_elements(o.payload->'lines') orig
   where not exists(select 1 from jsonb_array_elements(p_lines) x where x->>'reference'=orig->>'reference'
    and x->>'amountCents'=orig->>'amountCents' and x->>'taxCents'=orig->>'taxCents'))),status='pending',last_error=null,updated_at=now() where id=j.id;
end $$;

create function public.claim_forward_tax_job() returns setof public.stripe_tax_lifecycle_jobs
language plpgsql security definer set search_path=public as $$
declare j public.stripe_tax_lifecycle_jobs;
begin
 select * into j from public.stripe_tax_lifecycle_jobs
 where (status in ('pending','retry') and next_attempt_at<=now()) or (status='processing' and lease_until<=now())
 order by created_at for update skip locked limit 1;
 if not found then return; end if;
 if j.first_attempt_at is not null and j.first_attempt_at<now()-interval '23 hours' then
   update public.stripe_tax_lifecycle_jobs set status='review',last_error='Idempotency window elapsed; reconcile with Stripe before retry',updated_at=now() where id=j.id;
   return;
 end if;
 update public.stripe_tax_lifecycle_jobs set status='processing',attempts=attempts+1,
   first_attempt_at=coalesce(first_attempt_at,now()),lease_token=gen_random_uuid(),lease_until=now()+interval '5 minutes',updated_at=now()
 where id=j.id returning * into j;
 return next j;
end $$;

create function public.finish_forward_tax_job(p_id uuid,p_lease uuid,p_status text,p_transaction text,p_error text)
returns boolean language plpgsql security definer set search_path=public as $$
begin
 if p_status not in ('posted','retry','review') or (p_status='posted' and p_transaction is null) then raise exception 'Invalid result'; end if;
 update public.stripe_tax_lifecycle_jobs set status=p_status,stripe_transaction_id=p_transaction,last_error=left(p_error,500),
   next_attempt_at=now()+interval '5 minutes',lease_token=null,lease_until=null,updated_at=now()
 where id=p_id and status='processing' and lease_token=p_lease;
 return found;
end $$;
revoke all on function public.enqueue_forward_booking_tax(),public.enqueue_forward_refund_tax(),public.enqueue_forward_amendment_tax(),
 public.allocate_forward_tax_refund(uuid,uuid,jsonb,bigint,uuid),public.claim_forward_tax_job(),
 public.finish_forward_tax_job(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.allocate_forward_tax_refund(uuid,uuid,jsonb,bigint,uuid),
 public.claim_forward_tax_job(),public.finish_forward_tax_job(uuid,uuid,text,text,text) to service_role;
commit;
