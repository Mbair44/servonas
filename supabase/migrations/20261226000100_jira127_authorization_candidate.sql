-- Local candidate. Review against Phase 1C catalog before any release.
begin;
create table public.employee_financial_permissions (
 business_id uuid not null references public.businesses(id),
 employee_id uuid not null references public.employees(id),
 enabled boolean not null default false,
 updated_by uuid not null,
 updated_at timestamptz not null default now(),
 primary key (business_id,employee_id)
);
alter table public.employee_financial_permissions enable row level security;
revoke all on public.employee_financial_permissions from public,anon,authenticated,service_role;
create table public.employee_financial_permission_audit (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id),
 employee_id uuid not null references public.employees(id),
 actor_user_id uuid not null,
 previous_value boolean not null,
 new_value boolean not null,
 created_at timestamptz not null default now()
);
alter table public.employee_financial_permission_audit enable row level security;
revoke all on public.employee_financial_permission_audit from public,anon,authenticated,service_role;

-- Private transaction context for derived writes made by the validated cash/check
-- RPC. It exists only until that RPC returns and cannot be set by API roles.
create table public.employee_collection_write_context (
 transaction_id bigint primary key, business_id uuid not null, job_id uuid not null,
 booking_id uuid, actor_id uuid not null, amount_cents bigint not null
);
alter table public.employee_collection_write_context enable row level security;
revoke all on public.employee_collection_write_context from public,anon,authenticated,service_role;

create function public.has_active_financial_identity()
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=auth.uid() and u.deleted_at is null
  and (u.banned_until is null or u.banned_until<=now()));
$$;
revoke all on function public.has_active_financial_identity() from public,anon;
grant execute on function public.has_active_financial_identity() to authenticated,service_role;

create function public.can_manage_ordinary_financials(p_business_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.has_active_financial_identity() and (
   public.is_servonas_platform_admin() or exists (
    select 1 from public.business_members m join public.businesses b on b.id=m.business_id
    where m.business_id=p_business_id and m.user_id=auth.uid() and not b.is_deleted
      and (m.role in ('owner','admin') or (m.role='manager' and exists (
       select 1 from public.employees e join public.employee_financial_permissions f
        on f.business_id=e.business_id and f.employee_id=e.id and f.enabled
       where e.business_id=m.business_id and e.auth_user_id=m.user_id and e.is_active
         and e.employment_status='active' and e.termination_date is null
      )))
   )
 );
$$;
create function public.can_administer_financial_permissions(p_business_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.has_active_financial_identity() and exists (
  select 1 from public.business_members m join public.businesses b on b.id=m.business_id
  where m.business_id=p_business_id and m.user_id=auth.uid()
    and m.role in ('owner','admin') and not b.is_deleted
 );
$$;
create function public.financial_authorization(p_business_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'ordinary',public.can_manage_ordinary_financials(p_business_id),
  'administration',public.can_administer_financial_permissions(p_business_id),
  'stripe',public.can_administer_financial_permissions(p_business_id),
  'subscription',public.can_administer_financial_permissions(p_business_id),
  'refund',public.can_administer_financial_permissions(p_business_id),
  'permission_admin',public.can_administer_financial_permissions(p_business_id)
 );
$$;
create function public.set_employee_financial_permission(p_business_id uuid,p_employee_id uuid,p_enabled boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_user uuid; v_previous boolean;
begin
 if not public.can_administer_financial_permissions(p_business_id) then
  raise exception 'Permission administration denied' using errcode='42501';
 end if;
 -- Serialize changes to the same employee, including the first grant.
 select e.auth_user_id into v_user from public.employees e
 where e.business_id=p_business_id and e.id=p_employee_id and e.is_active
   and e.employment_status='active' and e.termination_date is null for update;
 if not found or v_user is null or v_user=auth.uid() or p_enabled is null or not exists (
  select 1 from public.business_members m where m.business_id=p_business_id
   and m.user_id=v_user and m.role='manager'
 ) then raise exception 'An active, distinct manager is required' using errcode='42501'; end if;
 select f.enabled into v_previous from public.employee_financial_permissions f
 where f.business_id=p_business_id and f.employee_id=p_employee_id;
 v_previous:=coalesce(v_previous,false);
 insert into public.employee_financial_permissions(business_id,employee_id,enabled,updated_by)
 values(p_business_id,p_employee_id,p_enabled,auth.uid())
 on conflict(business_id,employee_id) do update set enabled=excluded.enabled,
   updated_by=excluded.updated_by,updated_at=now();
 insert into public.employee_financial_permission_audit(business_id,employee_id,actor_user_id,previous_value,new_value)
 values(p_business_id,p_employee_id,auth.uid(),v_previous,p_enabled);
 return p_enabled;
end $$;
create function public.employee_financial_permission_status(p_business_id uuid,p_employee_id uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if not public.can_administer_financial_permissions(p_business_id) then
  raise exception 'Permission administration denied' using errcode='42501';
 end if;
 return coalesce((select f.enabled from public.employee_financial_permissions f
  where f.business_id=p_business_id and f.employee_id=p_employee_id),false);
end $$;
revoke all on function public.can_manage_ordinary_financials(uuid),
 public.can_administer_financial_permissions(uuid),public.financial_authorization(uuid),
 public.set_employee_financial_permission(uuid,uuid,boolean),
 public.employee_financial_permission_status(uuid,uuid) from public,anon;
grant execute on function public.can_manage_ordinary_financials(uuid),
 public.can_administer_financial_permissions(uuid),public.financial_authorization(uuid),
 public.set_employee_financial_permission(uuid,uuid,boolean),
 public.employee_financial_permission_status(uuid,uuid) to authenticated,service_role;

-- Reconcile the exact predicates observed in Phase 1C. Fail closed on drift.
do $migration$
declare sig text; original text; corrected text;
begin
 foreach sig in array array[
  'public.financial_dashboard_summary(uuid,date)',
  'public.financial_collected_payment_details(uuid)',
  'public.sales_performance_summary(uuid,date,date)',
  'public.sales_performance_details(uuid,date,date)'
 ] loop
  if to_regprocedure(sig) is null then raise exception 'Missing expected function %',sig; end if;
  select pg_get_functiondef(to_regprocedure(sig)) into original;
  corrected:=regexp_replace(original,
   'public\.has_business_role\(p_business_id,\s*array\[\s*''owner''\s*,\s*''admin''\s*,\s*''manager''\s*\]\)',
   'public.can_manage_ordinary_financials(p_business_id)','gi');
  if corrected=original then raise exception 'Unexpected authorization predicate in %',sig; end if;
  execute corrected;
  -- The mixed-table column boundary requires guarded reporting functions to
  -- read the protected columns with their owner's privileges.
  execute format('alter function %s security definer',sig);
  execute format('alter function %s set search_path = public, pg_temp',sig);
  execute format('revoke all on function %s from public,anon',sig);
  execute format('grant execute on function %s to authenticated,service_role',sig);
 end loop;
end $migration$;
revoke all on function public.financial_collected_payments(uuid) from public,anon;
grant execute on function public.financial_collected_payments(uuid) to authenticated,service_role;

-- Restrictive policies intersect all existing permissive policies. Operational
-- booking reads use the projection below. Writes to booking records need
-- separate review of existing operational workflows before release.
do $migration$
declare t text;
begin
 foreach t in array array[
  'invoices','invoice_line_items','invoice_fees','invoice_events',
  'estimates','estimate_line_items','estimate_fees','estimate_versions','estimate_events',
  'payments','payment_refunds','payment_attempts','price_book_items','price_book_categories',
  'tax_rates','job_pricing_snapshots','customer_billing_profiles',
  'booking_amendment_financial_snapshots','booking_amendment_financial_adjustments',
  'booking_amendment_invoice_adjustments','booking_amendment_refund_intents','booking_amendment_fulfillment_revisions',
  'booking_amendments','booking_amendment_revisions','booking_amendment_revision_events',
  'booking_amendment_recovery_claims','booking_charge_lines','booking_profitability_snapshots','booking_profitability_cost_audits',
  'financial_notification_events','estimate_communication_events','business_offline_campaign_costs','booking_change_audit',
  'business_rental_profitability_settings','business_smart_upsell_settings','rental_item_pricing_rules',
  'revenue_events','revenue_event_attribution_issues','job_addon_audit_events','pricing_tenant_migration_audit',
  'rental_setup_service_settings','discount_audit_events','discount_items','discount_redemptions',
  'promotions','rental_delivery_rules','business_website_management_periods',
  'financial_document_sequences'
 ] loop
  if to_regclass('public.'||t) is null then raise exception 'Missing expected table %',t; end if;
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on table public.%I from public,anon',t);
  execute format('revoke truncate,references,trigger on table public.%I from authenticated',t);
  execute format('revoke all (%s) on table public.%I from public,anon',
    (select string_agg(quote_ident(a.attname),',' order by a.attnum) from pg_attribute a
      where a.attrelid=to_regclass('public.'||t) and a.attnum>0 and not a.attisdropped),t);
  execute format('create policy jira127_financial_boundary on public.%I as restrictive for all to authenticated using (public.can_manage_ordinary_financials(business_id)) with check (public.can_manage_ordinary_financials(business_id))',t);
  execute format('create policy jira127_financial_access on public.%I for all to authenticated using (public.can_manage_ordinary_financials(business_id)) with check (public.can_manage_ordinary_financials(business_id))',t);
 end loop;
end $migration$;
-- Booking rows also carry operational schedules. Keep the existing operational
-- row policies and protect financial columns separately below.
create policy jira127_booking_financial_access on public.bookings
 for all to authenticated using (public.can_manage_ordinary_financials(business_id))
 with check (public.can_manage_ordinary_financials(business_id));
create function public.jira127_guard_booking_financial_write()
returns trigger language plpgsql security definer set search_path='' as $$
declare k text; old_data jsonb; new_data jsonb;
begin
 if auth.role()='service_role' or (session_user in ('postgres','supabase_admin') and auth.uid() is null) then return new; end if;
 if tg_op='UPDATE' and pg_trigger_depth()>1 and exists(
  select 1 from public.employee_collection_write_context c where c.transaction_id=txid_current()
   and c.business_id=new.business_id and c.booking_id=new.id and c.actor_id=auth.uid())
 then return new; end if;
 new_data:=to_jsonb(new);
 if tg_op='UPDATE' then old_data:=to_jsonb(old); else old_data:='{}'::jsonb; end if;
 for k in select jsonb_object_keys(new_data) loop
  if k ~* '(price|pricing|cost|profit|revenue|amount|total|balance|paid|refund|discount|tax|fee|subtotal|financial|payment|stripe|authorization|billing|snapshot|provider|token_hash|raw_event|cents|basis_points|allocation|deposit|metadata|tiers|spend_amount|cpc_amount|cpm_amount|purchase_value_amount)' and
     (new_data->k) is distinct from (old_data->k) and
     not public.can_manage_ordinary_financials(new.business_id) then
   -- Allow empty defaults on operational inserts.
   if tg_op='UPDATE' or coalesce(new_data->>k,'') not in ('','0','false','{}','[]') then
    raise exception 'Financial booking write denied' using errcode='42501';
   end if;
  end if;
  if k ~* '(stripe|payment_method|payment_intent|checkout_session|refund|amount_paid|paid_at)' and
     (new_data->k) is distinct from (old_data->k) and
     not public.can_administer_financial_permissions(new.business_id) and
     (tg_op='UPDATE' or coalesce(new_data->>k,'') not in ('','0','false')) then
   raise exception 'Payment administration denied' using errcode='42501';
  end if;
 end loop;
 return new;
end $$;
revoke all on function public.jira127_guard_booking_financial_write() from public,anon,authenticated;
create trigger jira127_booking_financial_write before insert or update on public.bookings
 for each row execute function public.jira127_guard_booking_financial_write();

-- Direct client writes must never substitute for the locked amendment RPCs.
-- SECURITY INVOKER preserves the effective SQL role inside trusted definer RPCs.
create function public.jira127_guard_amendment_boundary()
returns trigger language plpgsql security invoker set search_path='' as $$
declare k text; before_data jsonb; after_data jsonb;
begin
 if current_user not in ('authenticated','anon') then
  if tg_op='DELETE' then return old; end if;
  return new;
 end if;
 if tg_op in ('INSERT','DELETE') then
  raise exception 'Use the booking workflow for financial changes' using errcode='42501';
 end if;
 before_data:=to_jsonb(old); after_data:=to_jsonb(new);
 for k in select jsonb_object_keys(after_data) loop
  if (after_data->k) is distinct from (before_data->k) and (
    k ~* '(price|pricing|cost|profit|revenue|amount|total|balance|paid|refund|discount|tax|fee|subtotal|financial|payment|stripe|authorization|billing|snapshot|provider|cents|basis_points|allocation|deposit|metadata|tiers)'
    or k in ('id','business_id','booking_id','customer_id','job_id','delivery_address','delivery_city','delivery_state','delivery_zip','rental_starts_at','rental_ends_at')
    or (tg_table_name='booking_items' and k not in ('status','updated_at'))
  ) then
   raise exception 'Use the booking workflow for financial changes' using errcode='42501';
  end if;
 end loop;
 return new;
end $$;
revoke all on function public.jira127_guard_amendment_boundary() from public,anon,authenticated;
create trigger jira127_amendment_boundary before insert or update or delete on public.bookings
 for each row execute function public.jira127_guard_amendment_boundary();
create trigger jira127_amendment_boundary before insert or update or delete on public.booking_items
 for each row execute function public.jira127_guard_amendment_boundary();

-- Amendment evidence and package allocations are written only by trusted workflows.
do $migration$
declare t text; cols text;
begin
 foreach t in array array['booking_amendment_financial_snapshots','booking_amendment_financial_adjustments',
  'booking_amendment_invoice_adjustments','booking_amendment_fulfillment_revisions',
  'booking_amendments','booking_amendment_revisions','booking_amendment_revision_events',
  'booking_amendment_recovery_claims','booking_amendment_acceptances','booking_amendment_refund_intents',
  'booking_charge_lines','booking_bundle_selections','booking_bundle_item_allocations'] loop
  select string_agg(quote_ident(attname),',' order by attnum) into cols from pg_attribute
   where attrelid=to_regclass('public.'||t) and attnum>0 and not attisdropped;
  execute format('revoke insert,update,delete on public.%I from public,anon,authenticated',t);
  execute format('revoke insert (%s),update (%s) on public.%I from public,anon,authenticated',cols,cols,t);
 end loop;
end $migration$;

-- Lifecycle evidence is issued by the server after validating the proposal.
-- Legacy authenticated RPC grants would otherwise bypass the table boundary.
do $migration$
declare sig text;
begin
 foreach sig in array array[
  'public.create_booking_amendment_revision(uuid,uuid,uuid,text,text,jsonb,text)',
  'public.transition_booking_amendment_revision(uuid,uuid,text,text)',
  'public.record_booking_amendment_acceptance_evidence(uuid,uuid,uuid,text,uuid,jsonb,text,text,jsonb)',
  'public.repair_booking_from_paid_invoice_ledger(uuid,uuid,text)'
 ] loop
  if to_regprocedure(sig) is not null then
   execute format('revoke all on function %s from public,anon,authenticated',sig);
   execute format('grant execute on function %s to service_role',sig);
  end if;
 end loop;
end $migration$;

-- Refunds and account administration remain restricted even for granted managers.
do $migration$
declare t text;
begin
 foreach t in array array['payment_refunds','booking_amendment_refund_intents',
 'business_payment_accounts','customer_payment_methods','business_billing_settings','business_platform_subscriptions',
 'business_pricing_profiles','refund_review_requests','refund_review_events',
 'business_messaging_billing_periods','billing_audit_events'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on table public.%I from public,anon',t);
  execute format('revoke truncate,references,trigger on table public.%I from authenticated',t);
  execute format('revoke all (%s) on table public.%I from public,anon',
    (select string_agg(quote_ident(a.attname),',' order by a.attnum) from pg_attribute a
      where a.attrelid=to_regclass('public.'||t) and a.attnum>0 and not a.attisdropped),t);
  execute format('create policy jira127_admin_boundary on public.%I as restrictive for all to authenticated using (public.can_administer_financial_permissions(business_id)) with check (public.can_administer_financial_permissions(business_id))',t);
 end loop;
end $migration$;

-- Guard financial changes even where existing operational row policies permit writes.
create function public.jira127_guard_mixed_financial_write()
returns trigger language plpgsql security definer set search_path='' as $$
declare k text; old_data jsonb; new_data jsonb; tenant uuid;
begin
 if auth.role()='service_role' or (session_user in ('postgres','supabase_admin') and auth.uid() is null) then return new; end if;
 new_data:=to_jsonb(new);
 if tg_op='UPDATE' then old_data:=to_jsonb(old); else old_data:='{}'::jsonb; end if;
 -- PostgreSQL computes stored generated columns after BEFORE triggers.
 -- Compare their inputs instead of treating the transient NEW value as a write.
 if tg_table_name='jobs' and tg_op='UPDATE' then
  new_data:=new_data-'total_amount'; old_data:=old_data-'total_amount';
 end if;
 if tg_table_name='booking_items' then
  select b.business_id into tenant from public.bookings b where b.id=(new_data->>'booking_id')::uuid;
 elsif tg_table_name='businesses' then tenant:=(new_data->>'id')::uuid;
 else tenant:=(new_data->>'business_id')::uuid; end if;
 if tenant is null then raise exception 'Tenant required' using errcode='42501'; end if;
 -- A validated collection may project its reconciled balance onto its own
 -- job. Permit only the derived status and timestamp, never other job fields.
 if tg_table_name='jobs' and tg_op='UPDATE' and pg_trigger_depth()>1
  and (new_data-array['payment_status','updated_at'])=(old_data-array['payment_status','updated_at'])
  and exists(select 1 from public.employee_collection_write_context c
   join public.bookings b on b.id=c.booking_id and b.business_id=c.business_id and b.job_id=c.job_id
   where c.transaction_id=txid_current() and c.business_id=tenant and c.job_id=(new_data->>'id')::uuid
    and c.actor_id=auth.uid() and new_data->>'payment_status'=public.booking_job_payment_projection(c.business_id,c.booking_id))
 then return new; end if;
 -- Operational completion generates immutable metrics from the completed
 -- job. Permit only that derived record, matching its authoritative source
 -- and assigned employee. Direct inserts still pass through the boundary.
 if tg_table_name='workforce_metric_facts' and tg_op='INSERT' and pg_trigger_depth()>1 then
  if exists(select 1 from public.jobs j
   join public.technician_profiles t on t.business_id=j.business_id and t.id=j.assigned_technician_id
   join public.employees e on e.business_id=j.business_id and e.id=t.employee_id
   where j.business_id=tenant and j.id=(new_data->>'job_id')::uuid
    and j.id=(new_data->>'source_id')::uuid and j.status='completed'
    and e.id=(new_data->>'employee_id')::uuid
    and e.preferred_name=new_data->>'employee_name_snapshot'
    and j.job_number::text is not distinct from new_data->>'job_number_snapshot'
    and j.title is not distinct from new_data->>'job_title_snapshot'
    and new_data->>'source_type'='job' and auth.uid() is not null
    and public.is_business_member(j.business_id)
    and (public.has_business_role(j.business_id,array['owner','admin','manager'])
      or public.is_active_primary_job_technician(j.business_id,j.id))
    and ((new_data->>'metric_type'='job_completed' and new_data->>'amount_cents' is null
      and (new_data->>'count_value')::bigint=1 and new_data->'metadata'='{"status":"completed"}'::jsonb)
     or (new_data->>'metric_type'='service_duration' and new_data->>'amount_cents' is null
      and j.work_started_at is not null and j.work_completed_at>=j.work_started_at
      and (new_data->>'duration_seconds')::integer=extract(epoch from (j.work_completed_at-j.work_started_at))::integer)
     or (new_data->>'metric_type'='revenue_generated' and new_data->>'currency'='USD'
      and (new_data->>'amount_cents')::bigint=round(coalesce(j.total_amount,0)*100)::bigint
      and new_data->'metadata'='{"recognition_basis":"completed_job_total"}'::jsonb)))
  then return new; end if;
 end if;
 if tg_table_name='workforce_metric_facts' and tg_op='INSERT' and pg_trigger_depth()>1 then
  if exists(select 1 from public.employee_collection_write_context c join public.payments p
    on p.business_id=c.business_id and p.job_id=c.job_id and p.recorded_by=c.actor_id and p.amount_cents=c.amount_cents
   where c.transaction_id=txid_current() and c.business_id=tenant and c.actor_id=auth.uid()
    and c.job_id=(new_data->>'job_id')::uuid and p.id=(new_data->>'payment_id')::uuid
    and new_data->>'source_type'='payment' and new_data->>'metric_type'='collection')
  then return new; end if;
 end if;
 for k in select jsonb_object_keys(new_data) loop
  if (new_data->k) is distinct from (old_data->k)
    and (tg_op='UPDATE' or (coalesce(new_data->>k,'') not in ('','0','false','{}','[]') and (new_data->k) <> '0'::jsonb)) then
   if k ~* '(price|pricing|cost|profit|revenue|amount|total|balance|paid|refund|discount|tax|fee|subtotal|financial|payment|stripe|authorization|billing|snapshot|provider|raw_event)'
      and not public.can_manage_ordinary_financials(tenant) then
    raise exception 'Financial write denied' using errcode='42501';
   end if;
   if k ~* '(stripe|provider|payment_method|payment_intent|checkout_session|refund|amount_paid|paid_at)'
      and not public.can_administer_financial_permissions(tenant) then
    raise exception 'Payment administration denied' using errcode='42501';
   end if;
  end if;
 end loop;
 return new;
end $$;
revoke all on function public.jira127_guard_mixed_financial_write() from public,anon,authenticated;

-- Provider event receipts and public access telemetry are internal to trusted workers.
do $migration$
declare t text;
begin
 foreach t in array array['payment_webhook_events','stripe_subscription_event_receipts','public_invoice_access_events'] loop
  if to_regclass('public.'||t) is not null then
   execute format('revoke all on public.%I from public,anon,authenticated',t);
   execute format('grant select,insert,update,delete on public.%I to service_role',t);
  end if;
 end loop;
 foreach t in array array['platform_fee_cycles','platform_fee_ledger','platform_fee_refunds',
  'platform_fee_reservations','platform_payment_allocations'] loop
  if to_regclass('public.'||t) is not null then
   execute format('revoke all on public.%I from public,anon',t);
   execute format('revoke truncate,references,trigger on public.%I from authenticated',t);
   execute format('alter table public.%I enable row level security',t);
   execute format('create policy jira127_platform_financial_boundary on public.%I as restrictive for all to authenticated using (public.is_servonas_platform_admin()) with check (public.is_servonas_platform_admin())',t);
  end if;
 end loop;
end $migration$;

-- Ordinary financial access never includes provider credentials or raw events.
do $migration$
declare t text; all_cols text; safe_cols text;
begin
 foreach t in array array['payments','payment_attempts','customer_billing_profiles','invoices',
  'booking_amendment_refund_intents','payment_refunds'] loop
  select string_agg(quote_ident(attname),',' order by attnum),
   string_agg(quote_ident(attname),',' order by attnum) filter (
    where attname !~* '(stripe|provider|payment_method|payment_intent|checkout_session|raw_event|metadata|secret|token)'
     and has_column_privilege('authenticated',to_regclass('public.'||t),attname,'select'))
   into all_cols,safe_cols from pg_attribute
   where attrelid=to_regclass('public.'||t) and attnum>0 and not attisdropped;
  if all_cols is not null then
   execute format('revoke select on public.%I from authenticated',t);
   execute format('revoke select (%s) on public.%I from authenticated',all_cols,t);
   if safe_cols is not null then execute format('grant select (%s) on public.%I to authenticated',safe_cols,t); end if;
  end if;
 end loop;
end $migration$;

-- Mixed operational records need column privileges as well as row policies.
-- Preserve existing SELECT privileges on safe columns. Financial values are
-- available through tenant-checked views; provider references stay restricted.
do $migration$
declare t text; safe_cols text; financial_cols text; all_cols text;
begin
 foreach t in array array['bookings','jobs','customers','inventory_items','booking_items',
   'booking_bundle_selections','booking_bundle_item_allocations','services','recurring_service_series',
   'rental_bundles','rental_bundle_group_items','rental_bundle_addons','discounts',
   'job_addons','job_addon_catalog','booking_equipment_allocations','smart_upsell_offers',
   'booking_themed_banner_reservations','businesses','booking_settings','delivery_fee_settings',
   'rental_themed_banners','inventory_item_booking_option_choices','booking_inventory_reservations',
   'booking_funnel_events','business_website_settings','business_ad_platform_daily_performance',
   'business_google_ads_campaigns','business_website_management','event_giveaway_events',
   'website_discount_leads','workforce_metric_facts'] loop
  if to_regclass('public.'||t) is null then raise exception 'Missing mixed table %',t; end if;
  select string_agg(quote_ident(attname),',' order by attnum),
   string_agg(quote_ident(attname),',' order by attnum) filter (where
    attname ~* '(price|pricing|cost|profit|revenue|amount|total|balance|paid|refund|discount|tax|fee|subtotal|financial|payment|stripe|authorization|billing|snapshot|provider|token_hash|raw_event|cents|basis_points|allocation|deposit|metadata|tiers|spend_amount|cpc_amount|cpm_amount|purchase_value_amount)'),
   string_agg(quote_ident(attname),',' order by attnum) filter (where
    attname !~* '(price|pricing|cost|profit|revenue|amount|total|balance|paid|refund|discount|tax|fee|subtotal|financial|payment|stripe|authorization|billing|snapshot|provider|token_hash|raw_event|cents|basis_points|allocation|deposit|metadata|tiers|spend_amount|cpc_amount|cpm_amount|purchase_value_amount)'
    and has_column_privilege('authenticated',to_regclass('public.'||t),attname,'select')
     or attname in ('item_name_snapshot','service_description_snapshot','rental_category_snapshot',
       'operator_mode_snapshot','standard_rental_hours_snapshot','electrical_snapshot')
       and has_column_privilege('authenticated',to_regclass('public.'||t),attname,'select'))
   into all_cols,financial_cols,safe_cols from pg_attribute
   where attrelid=to_regclass('public.'||t) and attnum>0 and not attisdropped;
  if financial_cols is null then continue; end if;
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon',t);
  execute format('revoke truncate,references,trigger on public.%I from authenticated',t);
  execute format('revoke select on public.%I from authenticated',t);
  execute format('revoke select (%s) on public.%I from public,anon,authenticated',all_cols,t);
  if safe_cols is not null then execute format('grant select (%s) on public.%I to authenticated',safe_cols,t); end if;
  -- Exclude provider identifiers from ordinary financial access.
  select string_agg(quote_ident(attname),',' order by attnum) into financial_cols
   from pg_attribute where attrelid=to_regclass('public.'||t) and attnum>0 and not attisdropped
    and attname !~* '(stripe|provider|payment_method|payment_intent|checkout_session|secret|token|credential|raw_event)';
  if t='booking_items' then
   execute format('create view public.%I with (security_barrier=true) as select %s from public.%I where exists (select 1 from public.bookings b where b.id=booking_items.booking_id and public.can_manage_ordinary_financials(b.business_id))',
     'jira127_financial_'||t,financial_cols,t);
  elsif t='businesses' then
   execute format('create view public.%I with (security_barrier=true) as select %s from public.%I where public.can_manage_ordinary_financials(id)',
     'jira127_financial_'||t,financial_cols,t);
  else
   execute format('create view public.%I with (security_barrier=true) as select %s from public.%I where public.can_manage_ordinary_financials(business_id)',
     'jira127_financial_'||t,financial_cols,t);
  end if;
  execute format('revoke all on public.%I from public,anon', 'jira127_financial_'||t);
  execute format('grant select on public.%I to authenticated,service_role','jira127_financial_'||t);
  if t<>'bookings' then
   execute format('create trigger jira127_mixed_financial_write before insert or update on public.%I for each row execute function public.jira127_guard_mixed_financial_write()',t);
  end if;
 end loop;
end $migration$;

-- Booking item rows inherit the booking's tenant and assignment.
create function public.jira127_can_read_booking_items(p_booking_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.bookings b where b.id=p_booking_id and
   (public.has_business_role(b.business_id,array['owner','admin','manager','staff'])
    or (b.job_id is not null and public.is_assigned_technician(b.business_id,b.job_id))));
$$;
revoke all on function public.jira127_can_read_booking_items(uuid) from public,anon;
grant execute on function public.jira127_can_read_booking_items(uuid) to authenticated,service_role;
create policy jira127_operational_items_read on public.booking_items for select to authenticated
 using (public.jira127_can_read_booking_items(booking_id));

create view public.operational_bookings with (security_barrier=true) as
 select b.id,b.business_id,b.booking_number,b.customer_id,b.job_id,b.status,
 b.rental_starts_at,b.rental_ends_at,b.delivery_address,b.delivery_city,b.delivery_state,
 b.delivery_zip,b.event_start_time,b.event_end_time,b.is_test_booking,b.created_at,b.updated_at
 from public.bookings b
 where auth.uid() is not null and (
  public.is_servonas_platform_admin() or public.has_business_role(b.business_id,array['owner','admin','manager'])
 );
revoke all on public.operational_bookings from public,anon;
grant select on public.operational_bookings to authenticated,service_role;

-- Manual collection and payment voiding require separate administrative authority.
-- Legacy refund execution remains restricted to the trusted review worker.
do $migration$
declare f record; original text; corrected text;
begin
 for f in select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.prokind='f' and p.proname in
  ('record_invoice_offline_payment','void_invoice_offline_payment','resolve_rental_payment_reconciliation',
   'create_invoice_refund_request','reconcile_invoice_refund')
 loop
  if f.proname in ('create_invoice_refund_request','reconcile_invoice_refund') then
   execute format('revoke all on function %s from public,anon,authenticated',f.oid::regprocedure);
   execute format('grant execute on function %s to service_role',f.oid::regprocedure);
  else
   select pg_get_functiondef(f.oid) into original;
   corrected:=regexp_replace(original,
    'public\.has_business_role\(p_business_id,\s*array\[\s*''owner''\s*,\s*''admin''\s*,\s*''manager''\s*\]\)',
    case when f.proname='resolve_rental_payment_reconciliation'
     then 'public.can_manage_ordinary_financials(p_business_id)'
     else 'public.can_administer_financial_permissions(p_business_id)' end,'gi');
   if corrected=original then raise exception 'Unexpected payment authorization for %',f.proname; end if;
   execute corrected;
  end if;
 end loop;
end $migration$;

-- Restrict the reporting helpers that expose financial information directly.
-- Preserve the system-role branch of each existing contract.
do $migration$
declare f record; original text; corrected text;
begin
 for f in select p.oid,p.oid::regprocedure as signature from pg_proc p
 join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.prokind='f'
   and p.proname in ('sales_performance_booked_attribution','sales_performance_booking_values',
       'rental_inventory_profitability','mobile_dashboard_financials')
 loop
  select pg_get_functiondef(f.oid) into original;
  corrected:=regexp_replace(original,
   'public\.has_business_role\(p_business_id,\s*array\[\s*''owner''\s*,\s*''admin''\s*,\s*''manager''\s*\]\)',
   'public.can_manage_ordinary_financials(p_business_id)','gi');
  if corrected<>original then execute corrected; end if;
  if f.signature::text like 'mobile_dashboard_financials(%' or f.signature::text like 'public.mobile_dashboard_financials(%' then
   -- The mobile entry predicate is corrected separately below.
   null;
  end if;
 end loop;
end $migration$;

-- The mobile dashboard has an additional membership predicate.
do $migration$
declare d text; old text;
begin
 select pg_get_functiondef('public.mobile_dashboard_financials(uuid)'::regprocedure) into old;
 d:=replace(old,'(v_role in (''owner'',''admin'')) is not true',
   'not public.can_manage_ordinary_financials(p_business_id)');
 if d=old then raise exception 'Unexpected mobile dashboard authorization'; end if;
 execute d;
 alter function public.mobile_dashboard_financials(uuid) security definer;
end $migration$;

-- Payment records and provider references are not ordinary financial writes.
create policy jira127_payment_write_admin on public.payments as restrictive
 for all to authenticated using (public.can_manage_ordinary_financials(business_id))
 with check (public.can_administer_financial_permissions(business_id));
-- Restrict DELETE as well as UPDATE/INSERT without restricting ordinary reads.
create policy jira127_payment_delete_admin on public.payments as restrictive
 for delete to authenticated using (public.can_administer_financial_permissions(business_id));

create or replace function public.technician_operational_payment_summary_v2(p_job_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare j public.jobs%rowtype; i public.invoices%rowtype; b public.bookings%rowtype;
 state text:='financial_state_unavailable'; reason text; collect boolean:=false;
 paid bigint:=0; due bigint; refunds bigint:=0;
begin
 select * into j from public.jobs where id=p_job_id and not is_deleted;
 if not found then reason:='job_not_found';
 elsif auth.uid() is null or not (
  public.can_manage_ordinary_financials(j.business_id)
  or public.is_assigned_technician(j.business_id,p_job_id)
 ) then reason:='access_denied';
 else
  collect:=public.can_collect_assigned_job_payment(j.business_id,p_job_id);
  select * into b from public.bookings where business_id=j.business_id and job_id=p_job_id
   order by created_at desc limit 1;
  select * into i from public.invoices where business_id=j.business_id and job_id=p_job_id
   and not is_deleted order by created_at desc limit 1;
  if i.id is not null then
   if i.status in ('void','refunded','draft','partially_refunded') or exists(select 1 from public.payments p where p.business_id=j.business_id and p.invoice_id=i.id and coalesce(p.refunded_amount_cents,0)>0) then state:='office_attention_required'; reason:='invoice_not_collectible';
   elsif i.balance_due_cents is null or i.grand_total_cents is null or i.balance_due_cents<0
      or i.grand_total_cents<0 or i.balance_due_cents>i.grand_total_cents
      or (b.id is not null and b.balance_due_cents is distinct from i.balance_due_cents) then
    reason:='booking_invoice_balance_conflict';
   elsif i.grand_total_cents=0 and i.balance_due_cents=0 and (b.id is null or b.total_cents=0) then state:='no_payment_required';
   elsif i.grand_total_cents=0 then reason:='booking_invoice_total_conflict';
   elsif i.balance_due_cents=0 then
    select coalesce(sum(p.amount_cents),0),coalesce(sum(p.refunded_amount_cents),0)
    into paid,refunds from public.payments p where p.business_id=j.business_id
      and p.invoice_id=i.id and p.status='succeeded' and p.currency=i.currency;
    if paid>=i.grand_total_cents and refunds=0 and i.amount_paid_cents>=i.grand_total_cents then
      state:='fully_paid';
    else reason:='payment_evidence_missing'; end if;
   elsif i.balance_due_cents>0 and (
    select a.status from public.payment_attempts a where a.business_id=j.business_id and a.invoice_id=i.id
    order by a.attempted_at desc,a.created_at desc,a.id desc limit 1
   )='failed' then state:='office_attention_required'; reason:='payment_intervention_required';
   elsif i.balance_due_cents>0 then
    if j.status in ('scheduled','confirmed','dispatched','en_route','arrived','in_progress')
       and i.deposit_required_cents>0 and i.amount_paid_cents<i.deposit_required_cents then
     state:='payment_required_before_delivery';
    else state:='outstanding_balance'; end if;
    due:=i.balance_due_cents;
   end if;
  elsif b.id is null then reason:='invoice_and_booking_missing';
  elsif b.total_cents=0 and b.balance_due_cents=0 then state:='no_payment_required';
  else state:='office_attention_required'; reason:='booking_without_invoice'; end if;
 end if;
 collect:=coalesce(collect and due>0 and state in ('outstanding_balance','payment_required_before_delivery')
   and i.status in ('sent','viewed','partially_paid','overdue'),false);
 return jsonb_build_object('version',2,'payment_state',state,'collection_authorized',collect,
  'permitted_methods',case when collect then jsonb_build_array('cash','check') else '[]'::jsonb end,
  'authorized_amount_cents',case when collect then due else null end,
  'partial_payments_allowed',collect and coalesce(i.allow_partial_payments,false),
  'minimum_partial_payment_cents',case when collect then i.minimum_partial_payment_cents else null end,
  'reason',reason);
end $$;
revoke all on function public.technician_operational_payment_summary_v2(uuid) from public,anon;
grant execute on function public.technician_operational_payment_summary_v2(uuid) to authenticated;
notify pgrst,'reload schema';
-- Reconcile remaining manager-inclusive financial predicates found in the
-- reconstructed catalog. Preserve each function's other authorization branches.
do $migration$
declare f record; original text; corrected text;
begin
 for f in select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.prokind='f' and p.proname in (
  'document_reconciliation_exception','finalize_booking_profitability',
  'next_financial_document_number','remove_job_addon','save_job_addon',
  'rental_inventory_performance','rental_inventory_recovery_report',
  'rental_performance_booking_rows','rental_performance_upsell_rows',
  'repair_booking_from_paid_invoice_ledger','reschedule_booking_balance_charge',
  'resolve_reconciliation_booking_cancellation','resolve_rental_date_price',
  'sales_performance_outstanding_as_of')
 loop
  select pg_get_functiondef(f.oid) into original;
  corrected:=regexp_replace(original,
   'public\.has_business_role\(p_business_id,\s*array\[\s*''owner''\s*,\s*''admin''\s*,\s*''manager''\s*\]\)',
   'public.can_manage_ordinary_financials(p_business_id)','gi');
  if corrected=original then raise exception 'Unexpected financial predicate for %',f.proname; end if;
  execute corrected;
  if f.proname='next_financial_document_number' then
   -- The sequence table remains private. Its guarded allocator owns the write.
   alter function public.next_financial_document_number(uuid,text) security definer;
   alter function public.next_financial_document_number(uuid,text) set search_path=pg_catalog,public,pg_temp;
   revoke all on function public.next_financial_document_number(uuid,text) from public,anon;
   grant execute on function public.next_financial_document_number(uuid,text) to authenticated,service_role;
  end if;
 end loop;
end $migration$;

-- Billing blocker details are internal to the authorized merge preview.
do $migration$
begin
 if to_regprocedure('public.customer_merge_billing_blockers(uuid,uuid,uuid)') is not null then
  revoke all on function public.customer_merge_billing_blockers(uuid,uuid,uuid) from public,anon,authenticated;
  grant execute on function public.customer_merge_billing_blockers(uuid,uuid,uuid) to service_role;
 end if;
end $migration$;

-- Existing owner-executed financial views must enforce the caller's tenant.
do $migration$
declare v text; definition text;
begin
 foreach v in array array['customer_billing_balances','customer_canonical_financial_summary',
   'employee_workforce_feature_summary'] loop
  if to_regclass('public.'||v) is not null then
   select pg_get_viewdef(to_regclass('public.'||v),true) into definition;
   execute format('create or replace view public.%I with (security_barrier=true) as select * from (%s) scoped where public.can_manage_ordinary_financials(scoped.business_id)',
     v,rtrim(definition,';'));
   execute format('revoke all on public.%I from public,anon,authenticated',v);
   execute format('grant select on public.%I to authenticated,service_role',v);
  end if;
 end loop;
end $migration$;

-- The legacy invoice routine is an internal implementation detail. The public
-- wrapper must check the job's tenant before calling it with owner privileges.
revoke all on function public.create_completed_job_invoice_legacy(uuid) from public,anon,authenticated;
grant execute on function public.create_completed_job_invoice_legacy(uuid) to service_role;
do $migration$
declare original text; corrected text;
begin
 select pg_get_functiondef('public.create_completed_job_invoice(uuid)'::regprocedure) into original;
 corrected:=regexp_replace(original,'(?i)\mbegin\M',
  'begin if coalesce(auth.role(),'''')<>''service_role'' and not exists (
    select 1 from public.jobs j where j.id=p_job_id and not j.is_deleted
      and public.can_manage_ordinary_financials(j.business_id)
   ) then raise exception ''Invoice creation denied'' using errcode=''42501''; end if;', 'i');
 if corrected=original then raise exception 'Unexpected invoice wrapper'; end if;
 execute corrected;
 alter function public.create_completed_job_invoice(uuid) security definer;
 alter function public.create_completed_job_invoice(uuid) set search_path=pg_catalog,public,pg_temp;
 revoke all on function public.create_completed_job_invoice(uuid) from public,anon;
 grant execute on function public.create_completed_job_invoice(uuid) to authenticated,service_role;
end $migration$;


-- Setup fulfillment revisions can contain rate cards and invoice allocations.
-- Return only operational equipment identifiers and quantities to staff.
create function public.jira127_operational_fulfillment(p_business_id uuid,p_booking_id uuid)
returns table(status text,created_at timestamptz,fulfillment_snapshot jsonb)
language sql stable security definer set search_path='' as $$
 select r.status::text,r.created_at,
  jsonb_build_object('equipment',coalesce((
   select jsonb_agg(jsonb_build_object('inventoryItemId',item->>'inventoryItemId','quantity',item->'quantity'))
   from jsonb_array_elements(case when jsonb_typeof(r.fulfillment_snapshot->'selectedProducts')='array'
    then r.fulfillment_snapshot->'selectedProducts' else '[]'::jsonb end) item
   where jsonb_typeof(item->'inventoryItemId')='string' and jsonb_typeof(item->'quantity')='number'
  ),'[]'::jsonb))
 from public.booking_amendment_fulfillment_revisions r
 where r.business_id=p_business_id and r.booking_id=p_booking_id
  and auth.uid() is not null and public.has_business_role(p_business_id,array['owner','admin','manager'])
 order by r.created_at desc;
$$;
revoke all on function public.jira127_operational_fulfillment(uuid,uuid) from public,anon;
grant execute on function public.jira127_operational_fulfillment(uuid,uuid) to authenticated,service_role;

-- Legacy scheduling must share the financial lock and cannot modify a
-- revision-bound #136 authorization without renewed customer consent.
create or replace function public.reschedule_booking_balance_charge(
 p_business_id uuid,p_booking_id uuid,p_scheduled_for timestamptz)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.role() is distinct from 'service_role' and not public.can_manage_ordinary_financials(p_business_id) then
  raise exception 'Permission denied' using errcode='42501';
 end if;
 if p_scheduled_for is null or p_scheduled_for<date_trunc('day',now()) then
  raise exception 'Charge date cannot be in the past' using errcode='22023';
 end if;
 perform public.lock_booking_financial_operations(p_business_id,p_booking_id);
 if exists(select 1 from public.bookings where id=p_booking_id and business_id=p_business_id
  and final_payment_authorization_version='jira136_reauth_v1') then
  raise exception 'Renewed customer authorization is required' using errcode='55000';
 end if;
 update public.bookings set balance_charge_scheduled_for=p_scheduled_for
 where id=p_booking_id and business_id=p_business_id and balance_due_cents>0
  and final_payment_authorized_at is not null;
 if not found then raise exception 'Authorized booking balance not found' using errcode='P0002'; end if;
end $$;
revoke all on function public.reschedule_booking_balance_charge(uuid,uuid,timestamptz) from public,anon;
grant execute on function public.reschedule_booking_balance_charge(uuid,uuid,timestamptz) to authenticated,service_role;

-- Retire the legacy unversioned amendment entry points. The #39/#136
-- commit functions have their own locked, revision-checked implementations.
do $migration$
declare sig text;
begin
 foreach sig in array array[
  'public.create_booking_item_amendment_hold(uuid,uuid,jsonb,jsonb,jsonb,jsonb,integer,text,timestamptz)',
  'public.add_rental_items_to_booking(uuid,uuid,jsonb,integer,jsonb,text,text,uuid)',
  'public.add_rental_items_to_booking_tax_correct(uuid,uuid,jsonb,integer,jsonb,text,text,uuid,jsonb)'
 ] loop
  if to_regprocedure(sig) is not null then
   execute format('revoke all on function %s from public,anon,authenticated,service_role',sig);
  end if;
 end loop;
end $migration$;

-- Communication bodies can contain customer bearer links or payment details.
do $migration$
begin
 if to_regclass('public.job_communication_events') is not null then
  execute $policy$create policy jira127_sensitive_communication_read on public.job_communication_events
   as restrictive for select to authenticated using (
    (coalesce(message_body,'') not like '%/manage-booking/%'
      and template_key not in ('payment_request','payment_receipt'))
    or exists(select 1 from public.jobs j where j.id=job_id
      and public.can_manage_ordinary_financials(j.business_id))
   )$policy$;
 end if;
end $migration$;

-- The customer conversation history can retain the same bearer URLs.
do $migration$
begin
 if to_regclass('public.customer_messages') is not null then
  execute $policy$create policy jira127_sensitive_customer_message_read on public.customer_messages
   as restrictive for select to authenticated using (
    coalesce(body,'') not like '%/manage-booking/%'
    or public.can_manage_ordinary_financials(business_id)
   )$policy$;
 end if;
end $migration$;

-- Bearer-token storage is server-only. Staff issuance requires a fresh
-- financial authorization check in the server action.
do $migration$
declare col text;
begin
 if to_regclass('public.booking_manage_tokens') is not null then
  revoke all on public.booking_manage_tokens from public,anon,authenticated;
  for col in select attname from pg_attribute where attrelid='public.booking_manage_tokens'::regclass and attnum>0 and not attisdropped loop
   execute format('revoke all (%I) on public.booking_manage_tokens from public,anon,authenticated',col);
  end loop;
  grant all on public.booking_manage_tokens to service_role;
 end if;
 if to_regprocedure('public.swap_booking_rental_item(uuid,uuid,uuid,uuid)') is not null then
  revoke all on function public.swap_booking_rental_item(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
 end if;
end $migration$;

-- Collection authority is independent of financial management and is checked
-- again inside the transaction, including after membership or permission revocation.
create or replace function public.can_collect_assigned_job_payment(p_business_id uuid,p_job_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select public.has_active_financial_identity() and exists (
  select 1 from public.job_assignments a
  join public.technician_profiles t on t.business_id=a.business_id and t.id=a.technician_id
  join public.employees e on e.business_id=t.business_id and e.id=t.employee_id
  join public.business_members m on m.business_id=e.business_id and m.user_id=e.auth_user_id
  join public.businesses b on b.id=m.business_id
  where a.business_id=p_business_id and a.job_id=p_job_id and a.is_active
   and a.assignment_role='primary' and t.member_user_id=auth.uid()
   and e.auth_user_id=auth.uid() and e.is_active and e.employment_status='active'
   and e.termination_date is null and not b.is_deleted and t.is_active
   and t.is_technician and t.can_be_assigned_jobs and t.can_collect_cash_check
 );
$$;
revoke all on function public.can_collect_assigned_job_payment(uuid,uuid) from public,anon;
grant execute on function public.can_collect_assigned_job_payment(uuid,uuid) to authenticated,service_role;

-- Acquire the shared booking lock before invoice/job row locks. All booking
-- collection paths, amendments and checkout claims use this same lock domain.
create or replace function public.technician_record_job_payment(
 p_job_id uuid,p_amount bigint,p_method text,p_received_at timestamptz,p_reference text,p_key text)
returns uuid language plpgsql security definer set search_path=public as $$
declare j public.jobs; b public.bookings; i public.invoices; existing public.payments;
 payment_id uuid; remaining bigint; booking_count bigint; invoice_count bigint; v_booking_id uuid;
begin
 if auth.uid() is null or nullif(btrim(p_key),'') is null or length(p_key)>200
  or p_method is null or p_method not in ('cash','check') or p_amount is null or p_amount<=0
 then raise exception 'Invalid collection request' using errcode='22023'; end if;
 select * into j from public.jobs where id=p_job_id and not is_deleted;
 if not found or not public.can_collect_assigned_job_payment(j.business_id,p_job_id)
 then raise exception 'Authorized collection is not enabled for this assigned job' using errcode='42501'; end if;
 select count(*),min(x.id::text)::uuid into booking_count,v_booking_id from public.bookings x
  where x.business_id=j.business_id and x.job_id=p_job_id;
 if booking_count>1 then raise exception 'Ambiguous booking' using errcode='55000'; end if;
 if v_booking_id is not null then perform public.lock_booking_financial_operations(j.business_id,v_booking_id); end if;
 select * into j from public.jobs where id=p_job_id and not is_deleted for update;
 if not found or not public.can_collect_assigned_job_payment(j.business_id,p_job_id)
 then raise exception 'Collection authority changed' using errcode='42501'; end if;
 if (select count(*) from public.bookings x where x.business_id=j.business_id and x.job_id=p_job_id)<>booking_count
  or (v_booking_id is not null and not exists(select 1 from public.bookings x where x.id=v_booking_id and x.business_id=j.business_id and x.job_id=p_job_id))
 then raise exception 'Booking assignment changed' using errcode='55000'; end if;
 if exists(select 1 from public.completed_job_payment_operations o where o.business_id=j.business_id and o.job_id=p_job_id
  and o.status in ('ready','provider_pending','processing','requires_action','quarantined'))
 then raise exception 'Payment operation requires reconciliation' using errcode='55000'; end if;
 select * into existing from public.payments where business_id=j.business_id and idempotency_key=p_key;
 if found then
  if existing.job_id is distinct from p_job_id or existing.amount_cents is distinct from p_amount
   or existing.payment_method_type is distinct from p_method or existing.recorded_by is distinct from auth.uid()
  then raise exception 'Collection key does not match' using errcode='23505'; end if;
  return existing.id;
 end if;
 select count(*) into invoice_count from public.invoices where business_id=j.business_id and job_id=p_job_id
  and not is_deleted and status<>'void';
 if invoice_count<>1 then raise exception 'Invoice selection requires review' using errcode='55000'; end if;
 select * into i from public.invoices where business_id=j.business_id and job_id=p_job_id
  and not is_deleted and status in ('sent','viewed','partially_paid','overdue')
  order by created_at desc limit 1 for update;
 if not found or i.balance_due_cents is null or i.amount_paid_cents is null or i.grand_total_cents is null
  or i.amount_paid_cents+i.balance_due_cents<>i.grand_total_cents or p_amount>i.balance_due_cents
 then raise exception 'Payment exceeds the current payable balance' using errcode='23514'; end if;
 if v_booking_id is not null then
  select * into strict b from public.bookings where id=v_booking_id and business_id=j.business_id;
  if b.balance_due_cents is distinct from i.balance_due_cents or b.total_cents::bigint is distinct from i.grand_total_cents
   or b.payment_reconciliation_status='reconciliation_required'
   or public.booking_job_payment_projection(j.business_id,v_booking_id) is null
   or exists(select 1 from public.p0_booking_checkout_claims c where c.business_id=j.business_id and c.booking_id=v_booking_id and c.status='active')
  then raise exception 'Booking collection requires reconciliation' using errcode='55000'; end if;
 end if;
 if (not coalesce(i.allow_partial_payments,false) and p_amount<>i.balance_due_cents)
  or (coalesce(i.allow_partial_payments,false) and p_amount<coalesce(i.minimum_partial_payment_cents,1) and p_amount<>i.balance_due_cents)
 then raise exception 'Partial collection is not permitted' using errcode='23514'; end if;
 insert into public.employee_collection_write_context(transaction_id,business_id,job_id,booking_id,actor_id,amount_cents)
 values(txid_current(),j.business_id,p_job_id,v_booking_id,auth.uid(),p_amount);
 insert into public.payments(business_id,customer_id,invoice_id,job_id,booking_id,provider,amount_cents,status,idempotency_key,payment_method_type,currency,net_amount_cents,paid_at,received_at,offline_reference,recorded_by)
 values(j.business_id,i.customer_id,i.id,p_job_id,v_booking_id,'offline',p_amount,'succeeded',p_key,p_method,i.currency,p_amount,
  coalesce(p_received_at,now()),coalesce(p_received_at,now()),nullif(btrim(p_reference),''),auth.uid())
 returning id into payment_id;
 remaining:=i.balance_due_cents-p_amount;
 update public.invoices set amount_paid_cents=amount_paid_cents+p_amount,balance_due_cents=remaining,
  status=case when remaining=0 then 'paid' else 'partially_paid' end,
  paid_at=case when remaining=0 then coalesce(p_received_at,now()) else null end,updated_by=auth.uid()
  where id=i.id and business_id=j.business_id;
 insert into public.invoice_events(business_id,invoice_id,event_type,actor_user_id,metadata)
 values(j.business_id,i.id,case when remaining=0 then 'paid' else 'offline_payment_recorded' end,auth.uid(),
  jsonb_build_object('source','authorized_employee_collection','payment_id',payment_id,'method',p_method,
   'amount_cents',p_amount,'received_at',coalesce(p_received_at,now()),'idempotency_key',p_key));
 delete from public.employee_collection_write_context where transaction_id=txid_current();
 return payment_id;
end $$;
revoke all on function public.technician_record_job_payment(uuid,bigint,text,timestamptz,text,text) from public,anon;
grant execute on function public.technician_record_job_payment(uuid,bigint,text,timestamptz,text,text) to authenticated;

create or replace function public.guard_collection_permission_change()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.can_collect_cash_check is distinct from old.can_collect_cash_check
  and not public.can_administer_financial_permissions(new.business_id)
 then raise exception 'Collection permission administration denied' using errcode='42501'; end if;
 return new;
end $$;
create function public.guard_initial_collection_permission()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.can_collect_cash_check and not public.can_administer_financial_permissions(new.business_id)
 then raise exception 'Collection permission administration denied' using errcode='42501'; end if;
 return new;
end $$;
revoke all on function public.guard_initial_collection_permission() from public,anon,authenticated;
create trigger jira127_initial_collection_permission before insert on public.technician_profiles
 for each row execute function public.guard_initial_collection_permission();
create or replace function public.set_employee_collection_permission(p_business_id uuid,p_employee_id uuid,p_enabled boolean)
returns boolean language plpgsql security definer set search_path=public as $$
declare profile_id uuid;
begin
 if not public.can_administer_financial_permissions(p_business_id) or p_enabled is null then
  raise exception 'Collection permission administration denied' using errcode='42501'; end if;
 select id into profile_id from public.technician_profiles
  where business_id=p_business_id and employee_id=p_employee_id for update;
 if not found then raise exception 'Employee does not have technician access' using errcode='P0002'; end if;
 update public.technician_profiles set can_collect_cash_check=p_enabled,updated_by=auth.uid() where id=profile_id;
 insert into public.business_activity(business_id,actor_user_id,action,entity_type,entity_id,summary)
 values(p_business_id,auth.uid(),case when p_enabled then 'employee_collection_permission_granted' else 'employee_collection_permission_revoked' end,
  'employee',p_employee_id,case when p_enabled then 'Allowed cash/check collection for employee' else 'Revoked cash/check collection for employee' end);
 return p_enabled;
end $$;

-- Customer authorization is a distinct event, with the existing booking push
-- delivery queue and activation boundary. Never replay historical authorizations.
do $migration$
declare definition text;
begin
 if to_regclass('public.booking_confirmation_events') is not null
  and to_regclass('public.booking_payment_authorizations') is not null then
  alter table public.booking_confirmation_events drop constraint booking_confirmation_events_event_type_check;
  alter table public.booking_confirmation_events add constraint booking_confirmation_events_event_type_check
   check(event_type in ('booking_confirmed','booking_payment_received','booking_payment_authorized'));
  create unique index booking_authorization_push_identity
   on public.booking_confirmation_events(business_id,booking_id,payment_key)
   where event_type='booking_payment_authorized';
  select pg_get_functiondef('public.booking_recipient_policy(uuid,uuid)'::regprocedure) into definition;
  if position('and not (e.source=' in definition)=0 then
   raise exception 'Booking recipient policy requires review';
  end if;
  definition:=replace(definition,'and not (e.source=',
   $replacement$and (e.event_type<>'booking_payment_authorized' or m.role in ('owner','admin'))
   and not (e.source=$replacement$);
  execute definition;
  execute $function$
   create function public.record_booking_authorization_notification() returns trigger
   language plpgsql security definer set search_path=public,pg_temp as $body$
   declare stamp timestamptz:=clock_timestamp(); active boolean; business_name text; business_slug text;
   begin
    if new.status<>'authorized' or old.status='authorized' or new.authorized_at is null then return new; end if;
    select name,slug into business_name,business_slug from businesses where id=new.business_id and not is_deleted;
    if not found then return new; end if;
    select enabled and activated_at<=stamp into active from booking_notification_control where singleton;
    insert into booking_confirmation_events(business_id,origin_id,event_type,booking_id,source,
     confirmed_at,snapshot,state,payment_key)
    values(new.business_id,null,'booking_payment_authorized',new.booking_id,'system',stamp,
     jsonb_build_object('notificationType','booking_payment_authorized','businessName',business_name),
     case when coalesce(active,false) then 'pending' else 'suppressed' end,new.id::text)
    on conflict do nothing;
    insert into business_notifications(business_id,type,category,title,body,action_label,action_url,dedupe_key)
    values(new.business_id,'booking_payment_authorized','payments','Automatic payment authorized',
     'A customer authorized automatic payment. Open the booking to review.',
     'Open booking',coalesce((select '/app/'||business_slug||'/jobs/'||job_id::text from bookings where business_id=new.business_id and id=new.booking_id and job_id is not null),'/app/'||business_slug||'/jobs'),
     'booking-payment-authorized:'||new.id::text)
    on conflict(business_id,dedupe_key) do nothing;
    return new;
   end $body$
  $function$;
  revoke all on function public.record_booking_authorization_notification() from public,anon,authenticated;
  create trigger booking_authorization_notification after update of status on public.booking_payment_authorizations
   for each row execute function public.record_booking_authorization_notification();
  create policy jira127_authorization_notification_read on public.business_notifications
   as restrictive for select to authenticated using
    (type not in ('booking_payment_authorized','booking_authorization_outstanding') or public.can_administer_financial_permissions(business_id));
 end if;
end $migration$;

commit;
