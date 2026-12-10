-- Jira #39 Release 2 manual acceptance
-- Execute only in a dedicated Supabase testing project.
-- Never run this file against production or the retained Release 1 database.
-- Blocks 1-3 are read-only. Blocks 4-9 create synthetic data or bookings.

-- 1. READ-ONLY: migration and schema prerequisites
select count(*) as applied_migrations, max(version) as latest_migration
from supabase_migrations.schema_migrations;
select table_name,column_name,data_type,is_nullable
from information_schema.columns
where table_schema='public'
  and table_name in ('businesses','business_members','inventory_items','rental_bundles','rental_setup_service_settings','bookings','booking_items','booking_inventory_reservations','jobs','invoices','invoice_line_items')
order by table_name,ordinal_position;

-- 2. READ-ONLY: required RPC signatures and definitions
select n.nspname as schema_name,p.proname,pg_get_function_identity_arguments(p.oid) as arguments
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in ('create_assisted_rental_booking','create_assisted_rental_booking_v2','ensure_rental_booking_job','create_completed_job_invoice')
order by p.proname,arguments;

-- 3. READ-ONLY: authorization and tenant isolation posture
select schemaname,tablename,policyname,roles,cmd
from pg_policies
where schemaname='public' and tablename in ('business_members','bookings','booking_items','rental_setup_service_settings')
order by tablename,policyname;

-- 4. SYNTHETIC FIXTURES: use deterministic UUIDs and synthetic identities only.
-- Create Auth users through the local Supabase Auth admin API, then insert their
-- profiles/memberships using the authenticated test project's service role.
-- Replace only these two UUIDs with the Auth IDs returned by that API.
\set owner_user_id '''00000000-0000-0000-0000-000000000001'''
\set employee_user_id '''00000000-0000-0000-0000-000000000002'''
insert into public.profiles(id,email,full_name) values
 (:'owner_user_id'::uuid,'jira39-owner@example.test','Jira39 Synthetic Owner'),
 (:'employee_user_id'::uuid,'jira39-employee@example.test','Jira39 Synthetic Employee')
on conflict (id) do nothing;
insert into public.business_members(business_id,user_id,role) values
 ('39a00000-0000-4000-8000-000000000001',:'owner_user_id'::uuid,'owner'),
 ('39a00000-0000-4000-8000-000000000001',:'employee_user_id'::uuid,'employee')
on conflict (business_id,user_id) do update set role=excluded.role;

-- 5. READ-ONLY: verify synthetic setup rule and equipment quantities
select b.slug,i.id,i.name,i.category,i.daily_price_cents,i.stock_quantity,s.enabled,s.minimum_charge_cents,s.prices_by_category,s.product_overrides
from public.businesses b
join public.inventory_items i on i.business_id=b.id
left join public.rental_setup_service_settings s on s.business_id=b.id
where b.id in ('39a00000-0000-4000-8000-000000000001','39b00000-0000-4000-8000-000000000002')
order by b.slug,i.name;

-- 6. SYNTHETIC CUSTOMER
insert into public.customers(id,business_id,first_name,last_name,email,phone,is_deleted,is_active,preferred_contact_method,tags,sms_consent_status,intake_data,intake_data_verified,marketing_email_status,tax_exempt,merge_version)
values ('39aa0000-0000-4000-8000-000000000001','39a00000-0000-4000-8000-000000000001','Jira39','Customer','jira39-customer@example.test','6025550199',false,true,'phone','{}','unknown','{}',false,'not_subscribed',false,0)
on conflict (id) do nothing;

-- 7. DIRECT RENTAL WITH SETUP: $15 rental + $3 raw setup + $12 minimum = $30.
-- This is the authoritative subtotalOverride contract: 3000 includes rental and setup.
select * from public.create_assisted_rental_booking(
 '39a00000-0000-4000-8000-000000000001'::uuid,
 '39aa0000-0000-4000-8000-000000000101'::uuid,
 '[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","quantity":1,"unitPriceCents":1500}]'::jsonb,
 '{"rentalDate":"2030-07-11","firstName":"Jira39","lastName":"Customer","email":"jira39-customer@example.test","phone":"6025550199","address":"100 Synthetic Way","city":"Mesa","zip":"85201","discount":0,"delivery":0,"tax":0,"deposit":1500,"subtotalOverride":3000,"staffAddons":[],"taxableSubtotalCents":3000,"quoteFingerprint":"manual-direct-setup-v1","taxSnapshot":{"version":1,"settings":{"taxEnabled":false,"displayMode":"exclusive"},"customerExempt":false,"calculationId":null,"lines":[{"id":"39e00000-0000-4000-8000-000000000001","amountCents":1500,"discountCents":0,"taxCents":0},{"id":"rental_setup_service:product:39e00000-0000-4000-8000-000000000001","amountCents":300,"discountCents":0,"taxCents":0},{"id":"rental_setup_service:minimum","amountCents":1200,"discountCents":0,"taxCents":0},{"id":"delivery","amountCents":0,"discountCents":0,"taxCents":0}],"setupService":{"version":2,"serviceId":"rental_setup_service","offered":true,"eligible":true,"selected":true,"name":"Setup and teardown","minimumChargeCents":1500,"feeCents":1500,"rawServiceSubtotalCents":300,"minimumChargeAdjustmentCents":1200,"selectedProducts":[{"inventoryItemId":"39e00000-0000-4000-8000-000000000001","category":"Tables","quantity":1,"unitRateCents":300,"pricingSource":"category","overrideMode":"inherited"}]}}}'::jsonb
);

-- 8. PERSISTENCE: booking, setup snapshot, reservation, and job linkage
select b.id,b.booking_number,b.subtotal_cents,b.tax_cents,b.total_cents,b.deposit_cents,b.balance_due_cents,b.tax_snapshot->'setupService' as setup_snapshot,b.assisted_pricing_snapshot
from public.bookings b where b.assisted_request_key='39aa0000-0000-4000-8000-000000000101';
select bi.booking_id,bi.inventory_item_id,bi.quantity,bi.unit_price_cents
from public.booking_items bi join public.bookings b on b.id=bi.booking_id
where b.assisted_request_key='39aa0000-0000-4000-8000-000000000101';

-- 11. READ-ONLY: Phase 5 amendment evidence schema and current records
select table_name
from information_schema.tables
where table_schema='public' and table_name in (
 'booking_amendment_revisions','booking_amendment_acceptances',
 'booking_amendment_financial_snapshots','booking_amendment_refund_intents',
 'booking_amendment_fulfillment_revisions'
)
order by table_name;
select revision_id,amendment_id,booking_id,financial_fingerprint,created_at
from public.booking_amendment_financial_snapshots
where business_id='39a00000-0000-4000-8000-000000000001';
select revision_id,booking_id,status,allocation_cents,provider,provider_idempotency_key
from public.booking_amendment_refund_intents
where business_id='39a00000-0000-4000-8000-000000000001';
select revision_id,booking_id,status,fulfillment_snapshot
from public.booking_amendment_fulfillment_revisions
where business_id='39a00000-0000-4000-8000-000000000001';

-- 12. READ-ONLY: verify setup amendment evidence cannot rewrite accepted history
select r.id,r.amendment_revision,r.status,r.proposal_fingerprint,r.preview_expires_at,
       f.original_setup_snapshot,f.proposed_setup_snapshot,f.tax_snapshot
from public.booking_amendment_revisions r
left join public.booking_amendment_financial_snapshots f
  on f.business_id=r.business_id and f.revision_id=r.id
where r.business_id='39a00000-0000-4000-8000-000000000001'
order by r.created_at desc;
select r.booking_id,r.resource_inventory_item_id,r.quantity,r.rental_starts_at,r.rental_ends_at
from public.booking_inventory_reservations r join public.bookings b on b.id=r.booking_id
where b.assisted_request_key='39aa0000-0000-4000-8000-000000000101';
select id,booking_id,status from public.jobs
where booking_id=(select id from public.bookings where assisted_request_key='39aa0000-0000-4000-8000-000000000101');

-- 9. DUPLICATE, TENANT, AUTHORIZATION, AND FINANCIAL CHECKS
-- Re-run block 7 with the same request key and identical payload: it must return
-- the original booking, with no second reservation or setup revenue.
select count(*) as booking_count from public.bookings where assisted_request_key='39aa0000-0000-4000-8000-000000000101';
select count(*) as reservation_count from public.booking_inventory_reservations where booking_id=(select id from public.bookings where assisted_request_key='39aa0000-0000-4000-8000-000000000101');
select total_cents,deposit_cents,balance_due_cents from public.bookings where assisted_request_key='39aa0000-0000-4000-8000-000000000101';
-- Cross-tenant selections must fail: call the RPC with Tenant B's business ID
-- and Tenant A's inventory UUID; expect "selected rental is no longer available".
-- Authenticated owner/employee API calls must be made with the real synthetic
-- access tokens; an employee without a Tenant A membership must receive 403.

-- 10. INVOICE RECONCILIATION (after supported job completion/invoice workflow)
select i.id,i.booking_id,i.subtotal_cents,i.tax_total_cents,i.grand_total_cents,
       b.total_cents,b.balance_due_cents
from public.invoices i join public.bookings b on b.id=i.booking_id
where b.assisted_request_key='39aa0000-0000-4000-8000-000000000101';
select ili.invoice_id,ili.name_snapshot,ili.quantity,ili.unit_price_cents,ili.line_total_cents
from public.invoice_line_items ili join public.invoices i on i.id=ili.invoice_id
join public.bookings b on b.id=i.booking_id
where b.assisted_request_key='39aa0000-0000-4000-8000-000000000101';
