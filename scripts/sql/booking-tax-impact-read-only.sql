-- Use the production read replica or SQL Editor. Run this file as a single batch.
-- Narrow by business_id or created_at in the first CTE when investigating one tenant.
-- Payment status is based on net booking payments relative to the recorded total.
begin transaction read only;
set local statement_timeout = '45s';

with bookings as (
  select b.*,
    case b.assisted_pricing_snapshot->>'source'
      when 'staff' then 'web assisted'
      when 'server_authoritative' then 'assisted V2 (mobile on the current release)'
      else 'public or other'
    end as channel,
    greatest(0,coalesce(b.amount_paid_cents,0)-coalesce(b.refunded_cents,0)) as net_paid_cents
  from public.bookings b
  where not b.is_test_booking
    and b.created_at >= timestamptz '2026-09-28 00:00:00-07'
), evidence as (
  select b.*, l.snapshot_tax_cents, l.manual_expected_cents, l.line_count
  from bookings b
  left join lateral (
    select count(*) line_count,
      sum((line->>'taxCents')::bigint) snapshot_tax_cents,
      sum(case
        when b.tax_snapshot#>>'{settings,taxEnabled}' = 'false'
          or b.tax_snapshot->>'customerExempt' = 'true' then 0
        when b.tax_snapshot#>>'{settings,calculationMethod}' = 'manual'
          and b.tax_snapshot#>>'{settings,displayMode}' in ('exclusive','inclusive')
          and (b.tax_snapshot#>>'{settings,manualTaxRateBasisPoints}') ~ '^[0-9]{1,5}$'
          and (line->>'taxableBasisCents') ~ '^[0-9]+$'
        then round(
          (line->>'taxableBasisCents')::numeric * (b.tax_snapshot#>>'{settings,manualTaxRateBasisPoints}')::numeric
          / (10000 + case when b.tax_snapshot#>>'{settings,displayMode}'='inclusive'
              then (b.tax_snapshot#>>'{settings,manualTaxRateBasisPoints}')::numeric else 0 end)
        )
      end) manual_expected_cents
    from jsonb_array_elements(case when jsonb_typeof(b.tax_snapshot->'lines')='array'
      then b.tax_snapshot->'lines' else '[]'::jsonb end) line
    having count(*) = count(case when (line->>'taxCents') ~ '^[0-9]+$' then 1 end)
  ) l on true
), expected as (
  select e.*,
    case
      when tax_snapshot->>'taxCalculationStatus'='automatic_failed' then null
      when line_count>0 and tax_snapshot#>>'{settings,calculationMethod}'='automatic'
        and nullif(tax_snapshot->>'calculationId','') is not null then snapshot_tax_cents
      when line_count>0 then manual_expected_cents
    end as expected_tax_at_creation_cents
  from evidence e
), findings as (
  select *,
    case
      when tax_snapshot->>'taxCalculationStatus'='automatic_failed' then 'confirmed calculation failure'
      when expected_tax_at_creation_cents is not null and tax_cents is distinct from expected_tax_at_creation_cents
        then 'recorded tax differs from creation snapshot'
      when coalesce(line_count,0)=0 then 'missing or incomplete creation tax evidence'
      when channel like 'assisted V2%' and not exists (
        select from public.booking_items i
        where i.booking_id=expected.id and i.tax_snapshot is not null and i.tax_snapshot<>'null'::jsonb
      ) then 'missing V2 item tax evidence'
    end finding,
    case when total_cents=0 then 'no payment due'
      when net_paid_cents=0 then 'unpaid'
      when net_paid_cents<total_cents then 'partially paid'
      when net_paid_cents>=total_cents then 'fully paid'
      else 'unknown' end payment_status
  from expected
)
select business_id,id booking_id,booking_number,created_at,status,channel,finding,payment_status,
  net_paid_cents,total_cents,tax_cents recorded_tax_cents,expected_tax_at_creation_cents,
  expected_tax_at_creation_cents-tax_cents tax_difference_cents,
  min(created_at) over (partition by business_id,channel,finding) first_observed_for_tenant_channel,
  count(*) over (partition by business_id,channel,finding,payment_status) count_for_tenant_channel_finding_payment_status,
  count(*) over () total_review_rows
from findings
where finding is not null
order by created_at,booking_id;

-- Current configuration, for diagnosis only. It is not historical pricing evidence.
select b.id business_id,b.name,s.updated_at billing_settings_updated_at,s.tax_enabled,
  s.tax_calculation_method,s.tax_display_mode,s.default_tax_rate_basis_points,s.default_invoice_item_taxable,
  s.default_stripe_tax_code,d.delivery_taxable,
  exists(select from public.business_payment_accounts p where p.business_id=b.id
    and p.provider='stripe' and nullif(p.provider_account_id,'') is not null) stripe_account_configured,
  (select count(*) from public.inventory_items i where i.business_id=b.id and i.active and i.is_taxable is true) taxable_inventory,
  (select count(*) from public.inventory_items i where i.business_id=b.id and i.active and i.is_taxable is false) nontaxable_inventory,
  (select count(*) from public.inventory_items i where i.business_id=b.id and i.active and i.is_taxable is null) inherited_inventory,
  (select count(*) from public.job_addon_catalog a where a.business_id=b.id and a.is_active and a.is_taxable) taxable_addons,
  (select count(*) from public.customers c where c.business_id=b.id and not c.is_deleted and c.tax_exempt) exempt_customers
from public.businesses b
left join public.business_billing_settings s on s.business_id=b.id
left join public.delivery_fee_settings d on d.business_id=b.id
where b.industry_profile='party_rental' and not b.is_deleted
order by b.name;

rollback;
