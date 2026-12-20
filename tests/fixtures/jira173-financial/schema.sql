alter table public.businesses add column timezone text;
create function auth.role() returns text language sql stable as $$select nullif(current_setting('request.jwt.claim.role',true),'')$$;
create function public.is_servonas_platform_admin() returns boolean language sql stable as $$select false$$;
create table public.jobs(id uuid primary key,business_id uuid,is_deleted boolean,status text);
create table public.bookings(id uuid primary key,business_id uuid,job_id uuid,customer_id uuid,status text,
 total_cents bigint,amount_paid_cents bigint,balance_due_cents bigint,refunded_cents bigint,paid_at timestamptz,created_at timestamptz);
create table public.invoices(id uuid primary key,business_id uuid,job_id uuid,is_deleted boolean,status text,
 grand_total_cents bigint,amount_paid_cents bigint,balance_due_cents bigint,due_date date,currency text);
create table public.payments(id uuid primary key,business_id uuid,customer_id uuid,booking_id uuid,invoice_id uuid,
 amount_cents bigint,refunded_amount_cents bigint,paid_at timestamptz,received_at timestamptz,status text,currency text);
create table public.booking_amendments(id uuid primary key,business_id uuid,booking_id uuid,status text,applied_at timestamptz,
 old_totals jsonb,new_totals jsonb,pricing_snapshot jsonb);
create table public.smart_upsell_offers(id uuid primary key,business_id uuid,status text);
create table public.revenue_events(business_id uuid);
create table public.revenue_event_attribution_issues(business_id uuid);
alter table public.revenue_events enable row level security;
alter table public.revenue_event_attribution_issues enable row level security;
grant select on public.revenue_events,public.revenue_event_attribution_issues to authenticated;
create policy "members view revenue events" on public.revenue_events for select to authenticated using(true);
create policy "members view revenue attribution issues" on public.revenue_event_attribution_issues for select to authenticated using(true);
set check_function_bodies=false;
create or replace function public.financial_collected_payments(p_business_id uuid)
returns table(amount_cents bigint,refunded_amount_cents bigint,collected_at timestamptz)
language sql stable security invoker set search_path=public as $$
 select d.amount_cents,d.refunded_amount_cents,d.collected_at from public.financial_collected_payment_details(p_business_id) d;
$$;
reset check_function_bodies;
