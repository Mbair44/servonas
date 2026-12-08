# Issue #99 production release and reservation #117 reconciliation package

Status: **validated; hold only for owner approval before production operations**.

Matching application/database commit: `ca490b9e90b8acb8281f879a1889ae15995f1dc1`.

Verified CI evidence: GitHub Actions run `47959449510` passed the full financial-validation workflow, including the migrated-database Phase 2A fixture, reservation #117 audit, rollback rehearsal, concurrent reconciliation, reconciliation assertions, and the live guard/resolution RPC assertions.

## Coverage actually exercised by run 47953874684

The migrated disposable database exercised:

1. Missing deposit recovery through `record_rental_stripe_payment(...)`.
2. Deposit amount `9250`, processing fee `298`, application fee `0`, net `8952`.
3. Booking aggregates of `18500` paid and `0` remaining, with no future schedule.
4. Preservation of the existing final payment, allocation, invoice, relationships, and paid totals.
5. Preservation of the `confirmed` lifecycle.
6. Serial plus two concurrent executions, producing one deposit row through the canonical idempotency/locking path.
7. Transaction rollback restoring the original booking state and scheduled charge.
8. Tenant isolation for the second tenant.
9. The production `payments` trigger from `20261206000200_permanent_rental_payment_ledger.sql`, its booking aggregate/schedule side effects, immutable audit-history handling, and audit assertions.

The live Phase 2A path now invokes all three previously missing RPCs. It verifies incomplete guard rejection, fully validated guard recovery, unauthorized and cross-tenant rejection, cancellation and exception audit side effects, and replay idempotency without duplicate financial or audit records.

## Exact migration installation sequence

Use Supabase’s migration runner; do not hand-select or reorder financial migrations:

```sh
pnpm dlx supabase@3.5.0 db push --db-url "$SUPABASE_DB_URL"
```

The runner applies every tracked `supabase/migrations/*.sql` file in filename (timestamp) order. The issue-99-critical tail is:

```text
20260925000300_reconcile_booking_balance_after_payment.sql
20260926000100_reconciliation_resolution.sql
20260927000100_repair_booking_from_paid_invoice_ledger.sql
20260927000200_assisted_deposit_future_charge_authorization.sql
20260927000300_schedule_authorized_booking_balance_charges.sql
20261122000100_three_tier_pricing_phase_b.sql
20261122000200_three_tier_platform_fee_lifecycle.sql
20261122000300_platform_fee_reconciliation.sql
20261122000400_platform_fee_refunds_disputes.sql
20261123000100_platform_fee_application_fee_identity.sql
20261203000500_mixed_checkout_finalization.sql
20261206000200_permanent_rental_payment_ledger.sql
20261206000300_automatic_payment_historical_safety.sql
20261206000400_historical_payment_reconciliation_resolution.sql
```

Application release must use validated commit `ca490b9e90b8acb8281f879a1889ae15995f1dc1`.

## Production preflight (read-only)

Verify the artifact SHA, application/database project identity, migration backup/restore point, and that no fixture IDs exist in production. Then, in a read-only database session:

```sql
select version, name from supabase_migrations.schema_migrations order by version;

select to_regclass('public.platform_payment_allocations'),
       to_regclass('public.reconciliation_resolution_audit'),
       to_regprocedure('public.record_rental_stripe_payment(uuid,uuid,uuid,uuid,uuid,text,text,text,text,bigint,bigint,bigint,bigint,text,text,timestamptz,text,text)'),
       to_regprocedure('public.repair_booking_from_paid_invoice_ledger(uuid,uuid,text)'),
       to_regprocedure('public.resolve_reconciliation_booking_cancellation(uuid,uuid,text,text,boolean,text)'),
       to_regprocedure('public.document_reconciliation_exception(uuid,uuid,uuid,uuid,text,text,text,integer)');

select tgname, pg_get_triggerdef(oid)
from pg_trigger
where tgrelid='public.payments'::regclass and not tgisinternal;
```

## Reservation #117 reconciliation transaction

No production reconciliation has been run. After owner approval, use one transaction with the real reservation/business/payment IDs and authoritative provider evidence. Lock the booking, validate final payment/invoice/allocation identities, call `record_rental_stripe_payment(...)` only when the deposit intent is absent, and commit only after all checks pass. Adapt `scripts/phase2a_reconciliation_transaction.sql`; never use its fixture IDs in production.

Do not insert directly into `payments`, bypass the trigger, delete audit rows, disable triggers, or recreate financial tables.

## Post-release acceptance checks

Attach evidence for exactly one succeeded deposit intent; matching fees/net; booking paid `18500` and remaining `0`; expected lifecycle and cleared schedule; unchanged final payment, invoice, allocation, and refund totals; one reconciliation/audit side effect; no cross-tenant changes; idempotent/concurrent replay without duplicate collection; and no payment, trigger, authorization, or notification errors.

## Outstanding release blockers

1. Owner approval is required before any production migration push, reconciliation write, charge/refund, notification, or deployment.
2. None for the code or integration gate. Production execution remains gated solely by separate owner approval.
