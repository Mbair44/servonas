# Jira #39 additive application migrations

The previously reviewed eight-migration production ZIP remains byte-for-byte unchanged. Two later additive migrations now provide assisted package transaction parity and setup-only amendment proposals:

1. `20261211000300_ticket39_assisted_bundle_booking.sql`
2. `20261211000400_ticket39_setup_amendment_proposals.sql`

## Prerequisites

Production already has the approved eight-migration package. Verify its installed objects with the additive package preflight; do not rerun it. These additions depend on its bundle reservation and amendment financial-evidence functions, plus the existing shared booking and rental schema. Apply 00300 before 00400. Migration 00400 also updates the pinned search path of four installed amendment functions that call pgcrypto `digest`; it preserves their bodies, grants, and security-definer status. Preflight requires pgcrypto in `public` or `extensions` and fails closed otherwise. Keep all Release 2 activation gates disabled; proposal persistence alone cannot commit a booking, collect a payment, execute a refund, or dispatch a provider operation.

The exact-bundle CI rehearsal applies the approved `combined.sql`, then both additive migration bodies, then `post-migration.sql` and final-schema assertions. The original ZIP checksum remains associated only with the unchanged eight-migration archive; a production delivery that includes the new functionality must receive a separately reviewed package/checksum containing both additions.

## Recovery

Both migration files wrap DDL/function installation in a transaction. If an application fails, PostgreSQL rolls the migration back; inspect the reported statement and correct forward in a reviewed migration. Do not manually delete amendment evidence or rewrite the approved eight migration bodies. After successful installation, retain proposal and acceptance evidence. Disable use of the new UI/API until the additive migration presence check succeeds. Do not reverse the migrations by dropping the new RPCs or amendment states after evidence has been created.

## Read-only production preflight

Run these queries before enabling application use. They inspect installed definitions only and do not infer migration history from filenames:

```sql
select
  to_regprocedure('public.create_assisted_bundle_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,integer,integer,integer)') is not null as assisted_bundle_rpc_installed,
  to_regprocedure('public.create_ticket39_setup_amendment_proposal(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text)') is not null as setup_proposal_rpc_installed,
  to_regprocedure('public.persist_booking_amendment_financial_snapshot(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text)') is not null as financial_evidence_rpc_installed;

select conname, pg_get_constraintdef(oid)
from pg_constraint
where conrelid='public.booking_amendments'::regclass
  and conname in ('booking_amendments_amendment_type_check','booking_amendments_requested_items_check','booking_amendments_status_check')
order by conname;

select has_function_privilege('anon','public.create_assisted_bundle_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,integer,integer,integer)','EXECUTE') as anon_can_assisted_book,
       has_function_privilege('authenticated','public.create_assisted_bundle_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,integer,integer,integer)','EXECUTE') as authenticated_can_assisted_book,
       has_function_privilege('anon','public.create_ticket39_setup_amendment_proposal(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text)','EXECUTE') as anon_can_create_setup_proposal,
       has_function_privilege('authenticated','public.create_ticket39_setup_amendment_proposal(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text)','EXECUTE') as authenticated_can_create_setup_proposal;
```

Expected: all three functions exist; the amendment constraints admit `setup_change`, permit an empty item array only for that type, and include `proposal_only`; direct anonymous/authenticated execution of both service-role RPCs is false. Confirm application migrations and function definitions against reviewed SQL before using the UI.
