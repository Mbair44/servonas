-- Local proposal. Preserve reporting calculations while enforcing Jira 127 at direct RPC boundaries.
begin;

create function public.jira173_can_read_financials(p_business_id uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, public, pg_temp as $$
 select auth.uid() is not null and
  (public.booking_notification_workspace_role(p_business_id,auth.uid()) in ('owner','admin')) is true
$$;
alter function public.jira173_can_read_financials(uuid) owner to postgres;
revoke all on function public.jira173_can_read_financials(uuid) from public,anon;
grant execute on function public.jira173_can_read_financials(uuid) to authenticated,service_role;

create or replace function public.financial_collected_payment_details(p_business_id uuid)
returns table(amount_cents bigint,refunded_amount_cents bigint,collected_at timestamptz,customer_id uuid,booking_id uuid,invoice_id uuid)
language plpgsql stable security invoker set search_path=pg_catalog,public,pg_temp as $$
begin
 if (auth.role()='service_role' or public.jira173_can_read_financials(p_business_id)) is not true then raise exception 'Financial dashboard denied' using errcode='42501'; end if;
 return query
 select p.amount_cents::bigint,least(p.amount_cents,p.refunded_amount_cents)::bigint,coalesce(p.paid_at,p.received_at),p.customer_id,p.booking_id,p.invoice_id
 from public.payments p where p.business_id=p_business_id and p.status in('succeeded','partially_refunded','refunded')
  and (p.booking_id is null or p.invoice_id is not null)
 union all
 select b.amount_paid_cents::bigint,least(b.amount_paid_cents,coalesce(b.refunded_cents,0))::bigint,b.paid_at,b.customer_id,b.id,null::uuid
 from public.bookings b where b.business_id=p_business_id and b.paid_at is not null and coalesce(b.amount_paid_cents,0)>0;
end;$$;

create or replace function public.sales_performance_summary(p_business_id uuid,p_from date,p_through date)
returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,public,pg_temp as $$
declare v_timezone text; v_today date; v_result jsonb; v_outstanding bigint;
begin
 if (auth.role()='service_role' or public.jira173_can_read_financials(p_business_id)) is not true then raise exception 'Sales performance denied' using errcode='42501'; end if;
 select coalesce(timezone,'UTC') into v_timezone from public.businesses where id=p_business_id;
 v_today=(now() at time zone v_timezone)::date;
 if p_from is null or p_through is null or p_from>p_through or p_from<date '1900-01-01' or p_through>v_today then raise exception 'Invalid sales date range' using errcode='22023'; end if;
 with receipts as materialized (
  select (collected_at at time zone v_timezone)::date receipt_date,greatest(amount_cents-refunded_amount_cents,0) cents
  from public.financial_collected_payments(p_business_id)
  where collected_at is not null and collected_at<((p_through+1)::timestamp at time zone v_timezone)
 ), daily as (
  select receipt_date,sum(cents)::bigint cents from receipts where receipt_date>=p_from group by receipt_date
 ) select jsonb_build_object('firstCollectedDate',(select min(receipt_date) from receipts),
  'daily',coalesce((select jsonb_agg(jsonb_build_object('date',receipt_date,'cents',cents) order by receipt_date) from daily),'[]'::jsonb)) into v_result;

 -- An invoice becomes the source of truth once a booking is invoiced. A paid,
 -- refunded or written-off invoice must not revive an old booking balance.
 with active_bookings as (
  select b.* from public.bookings b where b.business_id=p_business_id and b.status in('confirmed','paid','completed')
   and not exists(select 1 from public.jobs j where j.id=b.job_id and j.business_id=p_business_id and (j.is_deleted or j.status='canceled'))
 ), invoice_balances as (
  select greatest(least(i.balance_due_cents,greatest(i.grand_total_cents-i.amount_paid_cents,0)),0)::bigint cents
  from public.invoices i where i.business_id=p_business_id and not i.is_deleted
   and (i.status in('ready','sent','viewed','partially_paid','overdue') or (i.status='draft'
    and exists(select 1 from active_bookings b where b.job_id=i.job_id)
    and not exists(select 1 from public.invoices other where other.business_id=p_business_id and other.job_id=i.job_id and not other.is_deleted and other.status not in('draft','void'))))
   and not exists(select 1 from public.jobs j where j.business_id=p_business_id and j.id=i.job_id and (j.is_deleted or j.status='canceled'))
   and not exists(select 1 from public.bookings b where b.business_id=p_business_id and b.job_id=i.job_id and b.status in('cancelled','canceled','expired','refunded'))
 ), booking_balances as (
  select greatest(least(coalesce(b.balance_due_cents,0),greatest(b.total_cents-coalesce(b.amount_paid_cents,0),0)),0)::bigint cents
  from active_bookings b where not exists(select 1 from public.invoices i where i.business_id=p_business_id and i.job_id=b.job_id and not i.is_deleted and i.status<>'void')
 ) select coalesce(sum(cents),0) into v_outstanding from (select cents from invoice_balances union all select cents from booking_balances) amounts;
 return v_result||jsonb_build_object('outstandingCents',v_outstanding);
end;$$;

create or replace function public.sales_performance_details(p_business_id uuid,p_from date,p_through date)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_timezone text; v_result jsonb;
begin
 if (auth.role()='service_role' or public.jira173_can_read_financials(p_business_id)) is not true then raise exception 'Sales performance denied' using errcode='42501'; end if;
 select coalesce(timezone,'UTC') into v_timezone from public.businesses where id=p_business_id;
 if p_from is null or p_through is null or p_from>p_through or p_from<date '1900-01-01' or p_through>(now() at time zone v_timezone)::date then raise exception 'Invalid sales date range' using errcode='22023'; end if;
 select coalesce(jsonb_agg(jsonb_build_object(
  'date',(r.collected_at at time zone v_timezone)::date,
  'cents',greatest(r.amount_cents-r.refunded_amount_cents,0),
  'customerKey',case when nullif(lower(btrim(c.email)),'') is not null then 'email:'||md5(nullif(lower(btrim(c.email)),'')) else 'customer:'||coalesce(c.id,r.customer_id,b.customer_id,i.customer_id)::text end,
  'weights',coalesce(w.weights,'[]'::jsonb),
  'itemWeights',coalesce(w.item_weights,'[]'::jsonb)
  )), '[]'::jsonb) into v_result
 from public.financial_collected_payment_details(p_business_id) r
 left join public.invoices i on i.id=r.invoice_id and i.business_id=p_business_id
 left join lateral (select booking.* from public.bookings booking where booking.business_id=p_business_id and (booking.id=r.booking_id or (i.job_id is not null and booking.job_id=i.job_id)) order by (booking.id=r.booking_id) desc nulls last,booking.id limit 1) b on true
 left join public.customers c on c.id=coalesce(r.customer_id,b.customer_id,i.customer_id) and c.business_id=p_business_id
 left join lateral (
  with parts as (
   select coalesce(nullif(rc.name,''),nullif(ii.category,''),'Uncategorized') category,
    coalesce(nullif(bi.item_name_snapshot,''),nullif(ii.name,''),'Uncategorized item') item_name,
    (bi.unit_price_cents::numeric*bi.quantity+coalesce(bi.operator_charge_cents,0))*greatest(coalesce(b.subtotal_cents,b.total_cents)-coalesce(b.discount_cents,0),0)::numeric/nullif(sum(bi.unit_price_cents::numeric*bi.quantity+coalesce(bi.operator_charge_cents,0)) over (),0) weight
   from public.booking_items bi
   left join public.inventory_items ii on ii.id=bi.inventory_item_id and ii.business_id=p_business_id
   left join public.rental_inventory_categories rc on rc.id=ii.category_id and rc.business_id=p_business_id
   where bi.booking_id=b.id
   union all select 'Delivery / Fees','Delivery / Fees',coalesce(b.delivery_fee_cents,0) where b.id is not null
   union all select 'Tax','Tax',coalesce(b.tax_cents,0) where b.id is not null
   union all select coalesce(nullif(pc.name,''),nullif(s.name,''),'Uncategorized'),coalesce(nullif(li.name_snapshot,''),'Uncategorized item'),greatest(li.line_total_cents-li.tax_amount_cents,0)
   from public.invoice_line_items li
   left join public.price_book_items pi on pi.id=li.price_book_item_id and pi.business_id=p_business_id
   left join public.price_book_categories pc on pc.id=pi.category_id and pc.business_id=p_business_id
   left join public.services s on s.id=coalesce(li.service_id,pi.service_id) and s.business_id=p_business_id
   where li.invoice_id=i.id and li.business_id=p_business_id and b.id is null
   union all select 'Delivery / Fees','Delivery / Fees',i.fee_total_cents where b.id is null and i.id is not null
   union all select 'Tax','Tax',i.tax_total_cents where b.id is null and i.id is not null
  ), known as (select category,item_name,weight from parts where weight>0), reconciled as (
   select category,item_name,weight from known
   union all select 'Uncategorized','Uncategorized charge',greatest(coalesce(b.total_cents,i.grand_total_cents,r.amount_cents)-(select coalesce(sum(weight),0) from known),0)
  )
  select
   (select coalesce(jsonb_agg(jsonb_build_object('category',category,'cents',cents) order by category),'[]'::jsonb) from (select category,sum(weight) cents from reconciled where weight>0 group by category) category_weights) as weights,
   (select coalesce(jsonb_agg(jsonb_build_object('category',category,'item',item_name,'cents',cents) order by category,item_name),'[]'::jsonb) from (select category,item_name,sum(weight) cents from reconciled where weight>0 group by category,item_name) item_weights) as item_weights
 ) w on true
 where r.collected_at>=(p_from::timestamp at time zone v_timezone) and r.collected_at<((p_through+1)::timestamp at time zone v_timezone);
 return v_result;
end;$$;

create or replace function public.financial_dashboard_summary(p_business_id uuid,p_as_of date default current_date)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare result jsonb; v_timezone text;
begin
 if (auth.role()='service_role' or public.jira173_can_read_financials(p_business_id)) is not true then raise exception 'Financial dashboard denied' using errcode='42501'; end if;
 select jsonb_build_object(
  'draft_estimates',count(*) filter(where kind='estimate' and status='draft'),
  'sent_estimates',count(*) filter(where kind='estimate' and status in('sent','viewed')),
  'accepted_estimates',count(*) filter(where kind='estimate' and status in('accepted','converted')),
  'decided_estimates',count(*) filter(where kind='estimate' and status in('accepted','converted','declined')),
  'outstanding_estimate_cents',coalesce(sum(total) filter(where kind='estimate' and status in('sent','viewed')),0),
  'draft_invoices',count(*) filter(where kind='invoice' and status='draft'),
  'outstanding_invoice_cents',coalesce(sum(balance) filter(where kind='invoice' and status in('sent','viewed','partially_paid','overdue')),0),
  'overdue_cents',coalesce(sum(balance) filter(where kind='invoice' and due_date<p_as_of and status in('sent','viewed','partially_paid','overdue')),0),
  'aging_current_cents',coalesce(sum(balance) filter(where kind='invoice' and (due_date is null or due_date>=p_as_of) and status in('sent','viewed','partially_paid','overdue')),0),
  'aging_1_30_cents',coalesce(sum(balance) filter(where kind='invoice' and p_as_of-due_date between 1 and 30 and status in('sent','viewed','partially_paid','overdue')),0),
  'aging_31_60_cents',coalesce(sum(balance) filter(where kind='invoice' and p_as_of-due_date between 31 and 60 and status in('sent','viewed','partially_paid','overdue')),0),
  'aging_61_90_cents',coalesce(sum(balance) filter(where kind='invoice' and p_as_of-due_date between 61 and 90 and status in('sent','viewed','partially_paid','overdue')),0),
  'aging_90_plus_cents',coalesce(sum(balance) filter(where kind='invoice' and p_as_of-due_date>90 and status in('sent','viewed','partially_paid','overdue')),0)
 ) into result from (
  select 'estimate' kind,status,grand_total_cents total,0::bigint balance,null::date due_date from public.estimates where business_id=p_business_id and not is_deleted
  union all select 'invoice',status,grand_total_cents,balance_due_cents,due_date from public.invoices where business_id=p_business_id and not is_deleted
 ) d;
 select timezone into v_timezone from public.businesses where id=p_business_id;
 return result || (select jsonb_build_object(
  'payments_today_cents',coalesce(sum(amount_cents-refunded_amount_cents) filter(where (collected_at at time zone coalesce(v_timezone,'UTC'))::date=p_as_of),0),
  'payments_month_cents',coalesce(sum(amount_cents-refunded_amount_cents) filter(where date_trunc('month',collected_at at time zone coalesce(v_timezone,'UTC'))=date_trunc('month',p_as_of::timestamp)),0),
  'refunds_month_cents',coalesce(sum(refunded_amount_cents) filter(where date_trunc('month',collected_at at time zone coalesce(v_timezone,'UTC'))=date_trunc('month',p_as_of::timestamp)),0),
  'average_ticket_cents',coalesce(round(avg(amount_cents)),0)
 ) from public.financial_collected_payments(p_business_id));
end;$$;

create or replace function public.sales_performance_booked_attribution(p_business_id uuid,p_from date,p_through date)
returns table(booking_date date,new_booked_cents bigint,smart_upsell_cents bigint,booking_count bigint,incomplete_booking_count bigint)
language plpgsql stable security invoker set search_path=pg_catalog,public,pg_temp as $$
declare v_timezone text; v_today date;
begin
 if (auth.role()='service_role' or public.jira173_can_read_financials(p_business_id)) is not true then raise exception 'Sales performance denied' using errcode='42501'; end if;
 select coalesce(timezone,'UTC') into v_timezone from public.businesses where id=p_business_id;
 v_today=(now() at time zone v_timezone)::date;
 if p_from is null or p_through is null or p_from>p_through or p_from<date '1900-01-01' or p_through>v_today then raise exception 'Invalid sales date range' using errcode='22023'; end if;
 return query
 with accepted_smart as (
   select a.id,a.business_id,a.booking_id,a.applied_at,
     case when (a.old_totals->>'total_cents')~'^[0-9]+$' and (a.new_totals->>'total_cents')~'^[0-9]+$' then greatest(0,(a.new_totals->>'total_cents')::bigint-(a.old_totals->>'total_cents')::bigint) end amount_cents
   from public.booking_amendments a join public.smart_upsell_offers o on o.id::text=a.pricing_snapshot->>'smart_upsell_offer_id' and o.business_id=a.business_id
   where a.business_id=p_business_id and a.status='applied' and a.applied_at is not null and o.status='accepted'
 ), rows as (
   select (b.created_at at time zone v_timezone)::date as booking_date,greatest(0,b.total_cents-coalesce(s.total_cents,0))::bigint new_cents,0::bigint smart_cents,1::bigint bookings,0::bigint incomplete
   from public.bookings b left join (select business_id,booking_id,sum(amount_cents)::bigint total_cents from accepted_smart where amount_cents is not null group by business_id,booking_id) s on s.business_id=b.business_id and s.booking_id=b.id
   where b.business_id=p_business_id and b.status in ('confirmed','paid','completed') and b.created_at>=(p_from::timestamp at time zone v_timezone) and b.created_at<((p_through+1)::timestamp at time zone v_timezone)
     and not exists(select 1 from public.booking_amendments a where a.booking_id=b.id and a.business_id=b.business_id and a.status='applied' and not(a.pricing_snapshot?'smart_upsell_offer_id'))
     and not exists(select 1 from accepted_smart invalid where invalid.booking_id=b.id and invalid.amount_cents is null)
   union all
   select (s.applied_at at time zone v_timezone)::date as booking_date,0::bigint,s.amount_cents,0::bigint,0::bigint from accepted_smart s where s.amount_cents is not null and s.applied_at>=(p_from::timestamp at time zone v_timezone) and s.applied_at<((p_through+1)::timestamp at time zone v_timezone)
   union all
   select (b.created_at at time zone v_timezone)::date as booking_date,0::bigint,0::bigint,0::bigint,1::bigint from public.bookings b where b.business_id=p_business_id and b.created_at>=(p_from::timestamp at time zone v_timezone) and b.created_at<((p_through+1)::timestamp at time zone v_timezone)
     and exists(select 1 from public.booking_amendments a where a.booking_id=b.id and a.business_id=b.business_id and a.status='applied' and not(a.pricing_snapshot?'smart_upsell_offer_id'))
 ) select rows.booking_date,sum(rows.new_cents)::bigint,sum(rows.smart_cents)::bigint,sum(rows.bookings)::bigint,sum(rows.incomplete)::bigint from rows group by rows.booking_date order by rows.booking_date;
end;$$;


revoke all on function public.financial_collected_payment_details(uuid),
 public.sales_performance_summary(uuid,date,date),public.sales_performance_details(uuid,date,date),
 public.financial_dashboard_summary(uuid,date),public.sales_performance_booked_attribution(uuid,date,date) from public,anon;
grant execute on function public.financial_collected_payment_details(uuid),
 public.sales_performance_summary(uuid,date,date),public.sales_performance_details(uuid,date,date),
 public.financial_dashboard_summary(uuid,date),public.sales_performance_booked_attribution(uuid,date,date) to authenticated,service_role;

alter function public.sales_performance_details(uuid,date,date) owner to postgres;

-- Restrict direct access to attribution evidence as well.
alter policy "members view revenue events" on public.revenue_events
  using (public.jira173_can_read_financials(business_id));
alter policy "members view revenue attribution issues" on public.revenue_event_attribution_issues
  using (public.jira173_can_read_financials(business_id));

create function public.mobile_dashboard_financials(p_business_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public, pg_temp as $$
declare
 v_role text; v_tz text; v_today date; v_month date; v_summary jsonb;
 v_today_cash bigint; v_month_cash bigint; v_booked bigint; v_count bigint; v_incomplete bigint;
begin
 v_role := public.booking_notification_workspace_role(p_business_id,auth.uid());
 if auth.uid() is null or (v_role in ('owner','admin')) is not true then
  raise exception 'Financial dashboard denied' using errcode='42501';
 end if;
 select coalesce(timezone,'UTC') into v_tz from public.businesses where id=p_business_id and not is_deleted;
 if not found then raise exception 'Financial dashboard denied' using errcode='42501'; end if;
 v_today := (now() at time zone v_tz)::date;
 v_month := date_trunc('month',v_today::timestamp)::date;
 -- Existing reporting sums cents without currency grouping. Fail closed for mixed
 -- or unsupported currencies. Booking totals are USD in the current booking contract.
 if exists(select 1 from public.payments where business_id=p_business_id
     and status in ('succeeded','partially_refunded','refunded') and upper(coalesce(currency,''))<>'USD')
    or exists(select 1 from public.invoices where business_id=p_business_id and not is_deleted
     and upper(coalesce(currency,''))<>'USD') then
  return jsonb_build_object('schemaVersion',1,'available',false,'timezone',v_tz,'asOfDate',v_today,
    'currency',null,'collectedTodayCents',null,'collectedMonthCents',null,'outstandingCents',null,
    'bookedMonthCents',null,'confirmedMonthCount',null,'upcoming30DayCents',null);
 end if;
 v_summary := public.sales_performance_summary(p_business_id,v_month,v_today);
 select coalesce(sum((d->>'cents')::bigint) filter(where (d->>'date')::date=v_today),0),
        coalesce(sum((d->>'cents')::bigint),0)
 into v_today_cash,v_month_cash from jsonb_array_elements(v_summary->'daily') d;
 select coalesce(sum(new_booked_cents+smart_upsell_cents),0),coalesce(sum(booking_count),0),
        coalesce(sum(incomplete_booking_count),0)
 into v_booked,v_count,v_incomplete
 from public.sales_performance_booked_attribution(p_business_id,v_month,v_today);
 -- Malformed accepted smart amendments are omitted by the legacy attribution
 -- function. Mark the dashboard value unavailable when that evidence is incomplete.
 if exists(select 1 from public.booking_amendments a
   join public.smart_upsell_offers o on o.id::text=a.pricing_snapshot->>'smart_upsell_offer_id'
     and o.business_id=a.business_id and o.status='accepted'
   where a.business_id=p_business_id and a.status='applied'
     and a.applied_at>=(v_month::timestamp at time zone v_tz)
     and a.applied_at<((v_today+1)::timestamp at time zone v_tz)
     and ((a.old_totals->>'total_cents') is null or (a.new_totals->>'total_cents') is null
       or (a.old_totals->>'total_cents') !~ '^[0-9]+$' or (a.new_totals->>'total_cents') !~ '^[0-9]+$'))
 then v_incomplete := v_incomplete+1; end if;
 -- The legacy attribution report does not exclude canceled jobs from every
 -- branch. Do not present a total when those records affect this period.
 if exists(select 1 from public.bookings b join public.jobs j
     on j.id=b.job_id and j.business_id=b.business_id
   where b.business_id=p_business_id and (j.is_deleted or j.status='canceled')
     and ((b.status in ('confirmed','paid','completed') and b.created_at>=(v_month::timestamp at time zone v_tz)
       and b.created_at<((v_today+1)::timestamp at time zone v_tz))
      or exists(select 1 from public.booking_amendments a join public.smart_upsell_offers o
       on o.id::text=a.pricing_snapshot->>'smart_upsell_offer_id' and o.business_id=a.business_id and o.status='accepted'
       where a.business_id=b.business_id and a.booking_id=b.id and a.status='applied'
       and a.applied_at>=(v_month::timestamp at time zone v_tz)
       and a.applied_at<((v_today+1)::timestamp at time zone v_tz))))
 then v_incomplete := v_incomplete+1; end if;
 return jsonb_build_object('schemaVersion',1,'available',true,'timezone',v_tz,'asOfDate',v_today,'currency','USD',
  'collectedTodayCents',v_today_cash,'collectedMonthCents',v_month_cash,
  'outstandingCents',(v_summary->>'outstandingCents')::bigint,
  'bookedMonthCents',case when v_incomplete=0 then v_booked else null end,
  'confirmedMonthCount',case when v_incomplete=0 then v_count else null end,
  'upcoming30DayCents',null);
end;
$$;
alter function public.mobile_dashboard_financials(uuid) owner to postgres;
revoke all on function public.mobile_dashboard_financials(uuid) from public,anon,authenticated;
grant execute on function public.mobile_dashboard_financials(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
