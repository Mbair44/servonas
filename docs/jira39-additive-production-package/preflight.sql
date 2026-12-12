-- Read-only preflight for the two Jira #39 additive migrations.
-- Run before combined.sql; every row must report true.
with checks(name, ok) as (values
 ('booking table', to_regclass('public.bookings') is not null),
 ('bundle tables', to_regclass('public.rental_bundles') is not null and to_regclass('public.booking_bundle_selections') is not null and to_regclass('public.booking_bundle_item_allocations') is not null),
 ('bundle booking RPC', to_regprocedure('public.create_bundle_booking(uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,integer,integer,integer,integer)') is not null),
 ('booking idempotency columns', exists(select 1 from information_schema.columns where table_schema='public' and table_name='bookings' and column_name='assisted_request_key') and exists(select 1 from information_schema.columns where table_schema='public' and table_name='bookings' and column_name='assisted_pricing_snapshot')),
 ('booking financial and tax columns', (select count(*)=9 from information_schema.columns where table_schema='public' and table_name='bookings' and column_name in ('subtotal_cents','discount_cents','delivery_fee_cents','tax_cents','total_cents','deposit_cents','balance_due_cents','payment_request_expires_at','tax_snapshot'))),
 ('booking add-on tables', to_regclass('public.job_addon_catalog') is not null and to_regclass('public.job_addons') is not null and to_regclass('public.booking_charge_lines') is not null),
 ('amendment lifecycle tables', to_regclass('public.booking_amendments') is not null and to_regclass('public.booking_amendment_revisions') is not null and to_regclass('public.booking_amendment_financial_snapshots') is not null),
 ('amendment lifecycle RPCs', to_regprocedure('public.create_booking_amendment_revision(uuid,uuid,uuid,text,text,jsonb,text)') is not null and to_regprocedure('public.transition_booking_amendment_revision(uuid,uuid,text,text)') is not null and to_regprocedure('public.persist_booking_amendment_financial_snapshot(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text)') is not null),
 ('business role authorization helper', to_regprocedure('public.has_business_role(uuid,text[])') is not null),
 ('no existing unsupported amendment types', not exists(select 1 from public.booking_amendments where amendment_type not in ('add_items','proposal','reschedule','pricing_proposal','custom_pricing_proposal','setup_change'))),
 ('no existing unsupported amendment statuses', not exists(select 1 from public.booking_amendments where status not in ('draft','previewed','awaiting_acceptance','ready_to_commit','committing','committed','recovery_required','rejected','expired','cancelled','pending_payment','payment_processing','applying','paid','applied','failed','application_failed','proposal_only'))),
 ('all existing requested item values remain valid', not exists(select 1 from public.booking_amendments where jsonb_typeof(requested_items)<>'array' or (jsonb_array_length(requested_items)=0 and amendment_type<>'setup_change')))
) select name,ok from checks order by name;
