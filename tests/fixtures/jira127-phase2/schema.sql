-- Synthetic PostgreSQL schema for the candidate authorization migration.
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
end $$;
create schema auth;
create table auth.users(id uuid primary key,deleted_at timestamptz,banned_until timestamptz);
create function auth.uid() returns uuid language sql stable as $$
 select coalesce(nullif(current_setting('test.uid',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$$;
create function auth.role() returns text language sql stable as $$
 select coalesce(nullif(current_setting('test.role',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role','authenticated')
$$;
-- The isolated fixture exercises the collection boundary. Full ledger projection
-- behavior is exercised by the coordinated native-schema rehearsal.
create function public.booking_job_payment_projection(uuid,uuid) returns text language sql stable as $$select 'unpaid'::text$$;
create table public.businesses(id uuid primary key,is_deleted boolean default false);
create table public.business_members(business_id uuid,user_id uuid,role text,primary key(business_id,user_id));
create function public.seed_synthetic_identity() returns trigger language plpgsql as $$
begin insert into auth.users(id) values(new.user_id) on conflict do nothing; return new; end $$;
create trigger seed_synthetic_identity after insert on public.business_members
 for each row execute function public.seed_synthetic_identity();
create table public.employees(id uuid primary key,business_id uuid,auth_user_id uuid,is_active boolean,employment_status text,termination_date date);
create function public.is_servonas_platform_admin() returns boolean language sql stable as $$select false$$;
create function public.has_business_role(p_business_id uuid,p_roles text[]) returns boolean language sql stable security definer as $$
 select exists(select 1 from public.business_members where business_id=p_business_id and user_id=auth.uid() and role=any(p_roles))
$$;
create table public.technician_profiles(id uuid primary key,business_id uuid,employee_id uuid,member_user_id uuid,is_active boolean,is_technician boolean,can_be_assigned_jobs boolean,can_collect_cash_check boolean default false);
create table public.job_assignments(business_id uuid,job_id uuid,technician_id uuid,is_active boolean,assignment_role text);
create function public.is_assigned_technician(p_business_id uuid,p_job_id uuid) returns boolean language sql stable security definer as $$
 select exists(select 1 from public.job_assignments a join public.technician_profiles t
 on t.id=a.technician_id and t.business_id=a.business_id join public.employees e
 on e.id=t.employee_id and e.business_id=t.business_id where a.business_id=p_business_id
 and a.job_id=p_job_id and a.is_active and t.member_user_id=auth.uid() and t.is_active and e.is_active)
$$;

create table public.jobs(id uuid primary key,business_id uuid,status text,is_deleted boolean,discount_snapshot jsonb);
create table public.invoices(id uuid primary key,business_id uuid,job_id uuid,status text,is_deleted boolean,
 balance_due_cents bigint,grand_total_cents bigint,amount_paid_cents bigint,deposit_required_cents bigint,
 allow_partial_payments boolean,minimum_partial_payment_cents bigint,currency text,created_at timestamptz default now());
create table public.bookings(id uuid primary key,business_id uuid,booking_number int,customer_id uuid,job_id uuid,
 status text,rental_starts_at timestamptz,rental_ends_at timestamptz,delivery_address text,delivery_city text,
 delivery_state text,delivery_zip text,notes text,event_start_time time,event_end_time time,created_at timestamptz,
 updated_at timestamptz,is_test_booking boolean,total_cents bigint,balance_due_cents bigint,stripe_customer_id text);
create table public.customers(id uuid primary key,business_id uuid,first_name text,stripe_customer_id text);
create table public.inventory_items(id uuid primary key,business_id uuid,name text,purchase_cost_cents bigint);
create table public.booking_items(id uuid primary key,booking_id uuid references public.bookings(id),quantity integer,unit_price_cents bigint);
create table public.booking_bundle_selections(id uuid primary key,business_id uuid,weekday_price_cents bigint);
create table public.booking_bundle_item_allocations(id uuid primary key,business_id uuid,allocated_rental_revenue_cents bigint);
create table public.payments(id uuid primary key,business_id uuid,invoice_id uuid,amount_cents bigint,
 refunded_amount_cents bigint,status text,currency text);
create table public.invoice_line_items(id uuid primary key,business_id uuid);
create table public.invoice_fees(id uuid primary key,business_id uuid);
create table public.invoice_events(id uuid primary key,business_id uuid);
create table public.estimates(id uuid primary key,business_id uuid);
create table public.estimate_line_items(id uuid primary key,business_id uuid);
create table public.estimate_fees(id uuid primary key,business_id uuid);
create table public.estimate_versions(id uuid primary key,business_id uuid);
create table public.estimate_events(id uuid primary key,business_id uuid);
create table public.payment_refunds(id uuid primary key,business_id uuid);
create table public.payment_attempts(id uuid primary key,business_id uuid,invoice_id uuid,status text,attempted_at timestamptz default now(),created_at timestamptz default now());
create table public.price_book_items(id uuid primary key,business_id uuid);
create table public.price_book_categories(id uuid primary key,business_id uuid);
create table public.tax_rates(id uuid primary key,business_id uuid);
create table public.job_pricing_snapshots(id uuid primary key,business_id uuid);
create table public.customer_billing_profiles(id uuid primary key,business_id uuid);
create table public.booking_amendment_fulfillment_revisions(id uuid primary key,business_id uuid,booking_id uuid,status text,created_at timestamptz,fulfillment_snapshot jsonb);
grant select on public.booking_amendment_fulfillment_revisions to authenticated;
create table public.booking_amendment_financial_snapshots(id uuid primary key,business_id uuid);
create table public.booking_amendment_financial_adjustments(id uuid primary key,business_id uuid);
create table public.booking_amendment_invoice_adjustments(id uuid primary key,business_id uuid);
create table public.booking_amendment_refund_intents(id uuid primary key,business_id uuid);
create table public.booking_amendments(id uuid primary key,business_id uuid);
create table public.booking_amendment_revisions(id uuid primary key,business_id uuid);
create table public.booking_amendment_revision_events(id uuid primary key,business_id uuid);
create table public.booking_amendment_recovery_claims(id uuid primary key,business_id uuid);
create table public.booking_charge_lines(id uuid primary key,business_id uuid);
create table public.booking_profitability_snapshots(id uuid primary key,business_id uuid);
create table public.booking_profitability_cost_audits(id uuid primary key,business_id uuid);
create table public.financial_notification_events(id uuid primary key,business_id uuid);
create table public.estimate_communication_events(id uuid primary key,business_id uuid);
create table public.business_payment_accounts(id uuid primary key,business_id uuid);
create table public.customer_payment_methods(id uuid primary key,business_id uuid);
create function public.financial_dashboard_summary(p_business_id uuid,p_as_of date) returns boolean language sql stable as $$
 select public.has_business_role(p_business_id,array['owner','admin','manager'])
$$;
create function public.financial_collected_payment_details(p_business_id uuid) returns bigint language sql stable as $$
 select case when public.has_business_role(p_business_id,array['owner','admin','manager'])
 then (select sum(total_cents)::bigint from public.bookings where business_id=p_business_id) else null end
$$;
create function public.sales_performance_summary(p_business_id uuid,p_from date,p_through date) returns boolean language sql stable as $$
 select public.has_business_role(p_business_id,array['owner','admin','manager'])
$$;
create function public.sales_performance_details(p_business_id uuid,p_from date,p_through date) returns boolean language sql stable as $$
 select public.has_business_role(p_business_id,array['owner','admin','manager'])
$$;
create function public.financial_collected_payments(p_business_id uuid) returns bigint language sql stable as $$select public.financial_collected_payment_details(p_business_id)$$;
create function public.mobile_dashboard_financials(p_business_id uuid) returns boolean language plpgsql stable as $$
declare v_role text;
begin if (v_role in ('owner','admin')) is not true then return false; end if; return true; end $$;
create table public.business_offline_campaign_costs(id uuid primary key,business_id uuid);
create table public.business_billing_settings(id uuid primary key,business_id uuid);
create table public.business_platform_subscriptions(id uuid primary key,business_id uuid);
create function public.record_invoice_offline_payment(p_business_id uuid) returns boolean language sql stable as $$
 select public.has_business_role(p_business_id,array['owner','admin','manager'])
$$;
create function public.void_invoice_offline_payment(p_business_id uuid) returns boolean language sql stable as $$
 select public.has_business_role(p_business_id,array['owner','admin','manager'])
$$;
create function public.resolve_rental_payment_reconciliation(p_business_id uuid) returns boolean language sql stable as $$
 select public.has_business_role(p_business_id,array['owner','admin','manager'])
$$;
create function public.create_invoice_refund_request(p_business_id uuid) returns boolean language sql stable as $$select true$$;
create function public.reconcile_invoice_refund(p_business_id uuid) returns boolean language sql stable as $$select true$$;
grant usage on schema public,auth to authenticated,anon,service_role;
grant execute on all functions in schema public,auth to authenticated,anon,service_role;
grant select,insert,update,delete on all tables in schema public to authenticated,anon,service_role;
alter table public.bookings enable row level security;
create policy original_manager on public.bookings for all to authenticated
 using(public.has_business_role(business_id,array['owner','admin','manager']))
 with check(public.has_business_role(business_id,array['owner','admin','manager']));

-- Model existing operational tenant policies for mixed records.
create table public.services(id uuid primary key,business_id uuid,price_amount numeric);
create table public.recurring_service_series(id uuid primary key,business_id uuid,recurring_price numeric);
create table public.rental_bundles(id uuid primary key,business_id uuid,weekday_price_cents bigint);
create table public.rental_bundle_group_items(id uuid primary key,business_id uuid,upgrade_price_cents bigint);
create table public.rental_bundle_addons(id uuid primary key,business_id uuid,price_adjustment_cents bigint);
create table public.discounts(id uuid primary key,business_id uuid,amount_cents bigint);
create table public.booking_change_audit(id uuid primary key,business_id uuid,old_values jsonb,new_values jsonb);
grant select,insert,update,delete on public.services,public.recurring_service_series,public.rental_bundles,public.rental_bundle_group_items,public.rental_bundle_addons,public.discounts,public.booking_change_audit to authenticated,anon,service_role;
do $$ declare t text; begin
 foreach t in array array['jobs','customers','inventory_items','booking_bundle_selections','booking_bundle_item_allocations'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('create policy tenant_read on public.%I for select to authenticated using (public.has_business_role(business_id,array[''owner'',''admin'',''manager'',''staff'']))',t);
 end loop;
end $$;

alter table public.booking_items enable row level security;
create policy tenant_read on public.booking_items for select to authenticated using
 (exists(select 1 from public.bookings b where b.id=booking_id and public.has_business_role(b.business_id,array['owner','admin','manager','staff'])));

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

-- Additional financial surfaces used by the forward migration.
create table public.business_rental_profitability_settings(business_id uuid);
create table public.business_smart_upsell_settings(business_id uuid);
create table public.rental_item_pricing_rules(business_id uuid,fixed_price_cents bigint);
create table public.revenue_events(business_id uuid,amount_cents bigint);
create table public.revenue_event_attribution_issues(business_id uuid);
create table public.job_addon_audit_events(business_id uuid);
create table public.pricing_tenant_migration_audit(business_id uuid);
create table public.job_addons(id uuid primary key,business_id uuid,unit_price_cents bigint);
create table public.job_addon_catalog(id uuid primary key,business_id uuid,default_unit_price_cents bigint);
create table public.booking_equipment_allocations(business_id uuid,revenue_cents bigint);
create table public.smart_upsell_offers(id uuid primary key,business_id uuid,discount_cents bigint);
create function public.create_completed_job_invoice_legacy(p_job_id uuid) returns uuid language sql as $$select null::uuid$$;
create function public.create_completed_job_invoice(p_job_id uuid) returns uuid language plpgsql as $$begin return public.create_completed_job_invoice_legacy(p_job_id); end$$;

create table public.booking_themed_banner_reservations(business_id uuid,unit_price_cents bigint);
create table public.rental_setup_service_settings(business_id uuid);
create table public.business_pricing_profiles(business_id uuid);
create table public.refund_review_requests(business_id uuid);
create table public.refund_review_events(business_id uuid);

create table public.discount_audit_events(business_id uuid);
create table public.discount_items(business_id uuid);
create table public.discount_redemptions(business_id uuid);
create table public.promotions(business_id uuid);
create table public.rental_delivery_rules(business_id uuid);
create table public.booking_settings(business_id uuid,deposit_cents bigint);
create table public.delivery_fee_settings(business_id uuid,fee_cents bigint);
create table public.rental_themed_banners(business_id uuid,acquisition_cost_cents bigint);
create table public.inventory_item_booking_option_choices(business_id uuid,price_adjustment_cents bigint);
create table public.booking_inventory_reservations(business_id uuid,revenue_allocation_weight numeric);
create table public.booking_funnel_events(business_id uuid,booking_total_cents bigint);
create table public.business_website_settings(business_id uuid,discount_value numeric);

create table public.business_website_management_periods(business_id uuid,cost_cents bigint);
create table public.business_ad_platform_daily_performance(business_id uuid,spend_amount numeric);
create table public.business_google_ads_campaigns(business_id uuid,monthly_budget_estimate_cents bigint);
create table public.business_website_management(business_id uuid,monthly_cost_cents bigint);
create table public.event_giveaway_events(business_id uuid,booked_revenue_cents bigint);
create table public.website_discount_leads(business_id uuid,minimum_subtotal_cents bigint);

create table public.financial_document_sequences(business_id uuid);
create table public.business_messaging_billing_periods(business_id uuid);
create table public.billing_audit_events(business_id uuid);

create table public.workforce_metric_facts(id uuid primary key,business_id uuid,amount_cents bigint,metadata jsonb);
-- Exercise the amendment boundary even when a legacy row policy permits writes.
create policy legacy_item_write on public.booking_items for update to authenticated
 using (exists(select 1 from public.bookings b where b.id=booking_id
  and public.has_business_role(b.business_id,array['owner','admin','manager'])))
 with check (exists(select 1 from public.bookings b where b.id=booking_id
  and public.has_business_role(b.business_id,array['owner','admin','manager'])));

create table public.booking_amendment_acceptances(id uuid primary key,business_id uuid);
alter table public.bookings add column balance_charge_scheduled_for timestamptz,
 add column final_payment_authorization_version text,add column final_payment_authorized_at timestamptz;

-- Synthetic legacy entry points used to verify retirement in the candidate.
create table public.booking_manage_tokens(id uuid primary key,booking_id uuid,business_id uuid,token_hash text);
grant all on public.booking_manage_tokens to authenticated,anon,service_role;
grant select(token_hash) on public.booking_manage_tokens to authenticated;
create function public.swap_booking_rental_item(uuid,uuid,uuid,uuid) returns boolean language sql as $$select true$$;
grant execute on function public.swap_booking_rental_item(uuid,uuid,uuid,uuid) to authenticated,service_role;
