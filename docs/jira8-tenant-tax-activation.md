# Jira #8 tenant tax lifecycle activation

## Controls and boundaries

The migration creates no tenant activations and sets the global pause to on.
The existing `STRIPE_TAX_LIFECYCLE_RECOGNITION` environment flag must equal
`final_payment` for snapshot creation and worker execution. Any other value
pauses the application. The database global pause and individual tenant
control must also permit processing. The old
`STRIPE_TAX_LIFECYCLE_START_AT` is no longer used. Each activation has its
own immutable UTC start, activation ID and connected Stripe account.

Only confirmed Servonas platform administrators can use
`/app/admin/tax-lifecycle`. Database RPCs independently enforce platform
authorization, require a reason and append an audit event. Tenant users cannot
write control tables. The account must be connected, charges enabled and
onboarding complete. Account changes stop eligibility and require review.

Only new automatic-tax snapshots with Stripe calculation evidence are marked.
The database checks booking creation time, activation, business and account
again before enqueue. Final payment requires successful ledger collections
net of refunds covering the full booking total. Deposits and partial payments
do not post tax. Existing snapshots and jobs are retained on pause. Claims and
provider requests are gated again before execution. A request already sent to
Stripe cannot be cancelled by pausing.

## Activation after separate approval

1. Confirm tax-adviser approval of final-payment recognition, connected-account
   tax registrations and classifications, and production acceptance. Inventory
   existing lifecycle jobs and snapshots. Unscoped legacy evidence is never
   automatically converted or processed.
2. Obtain separate approval for migration and application deployment. Keep
   the environment flag disabled during rollout. Apply the new migration
   after the existing lifecycle, final-payment and #116 migrations. Deploy
   this candidate. Verify global pause is on and no tenant controls exist.
3. With approval, configure
   `STRIPE_TAX_LIFECYCLE_RECOGNITION=final_payment` for the production
   application and cron runtime. Confirm the deployed version and cron secret
   configuration. The database pause still blocks processing.
4. In platform administration select the approved business, verify its
   connected account, schedule activation at a future UTC time, enter the
   approval reference as the reason and type CONFIRM. No business is selected
   automatically. Verify the audit event and activation ID.
5. With separate approval, resume global processing in the same page. Verify
   the scheduled start has arrived before expecting markers. Inspect the first
   new booking's accepted snapshot, confirm no job on deposit, then confirm
   exactly one posted transaction after full payment. Compare connected
   account, calculation, line tax, total and reference in Stripe. Investigate
   review jobs before any retry.

Pause an individual tenant or use global pause for an emergency. Resume a
tenant with its original activation ID and cutoff after review. Bookings
created while paused have no marker and are never backfilled. A marked
booking paid during a pause may have no job. After resuming, use the
administrator recheck form for that specific business and booking, with an
approval reason. It only accepts fully paid, originally marked bookings
within the activation window. It does not create or alter snapshots. A
missing amendment delta or other incomplete evidence requires manual
review. Existing unscoped jobs and unmatched accounts require separate review.

## Interim refund reconciliation

#116 refund execution remains disabled. Review requests do not authorize a
refund or a Stripe reversal. For each independently approved refund:

1. Confirm actual refund success and amount in the connected account or
   authorized offline ledger. Record the refund ID, booking, payment,
   original tax transaction, currency and approval.
2. Match the original transaction and all affected line references. Obtain
   an approved exact allocation of principal and tax, including any
   non-tax portion. Do not infer a proportional tax amount or reverse an
   unposted transaction.
3. Check existing reversals, pending jobs and Stripe references before any
   manual action. Escalate missing evidence, multiple source transactions,
   expired calculations and mismatches to finance. Use the approved #116
   allocation path only when enabled and authorized; otherwise have finance
   reconcile through its approved manual Stripe procedure. Avoid duplicate
   reversals when automation resumes.
4. Record the reversal ID, amounts and tax period in the finance reconciliation
   log. Compare Stripe exports and the lifecycle ledger before closing review.

## Read-only monitoring

Run only with authorized production access. No query below modifies data.

```sql
select * from public.tax_lifecycle_global_control;
select business_id, activation_id, start_at, connected_account_id, enabled
from public.tax_lifecycle_tenant_controls;
select created_at, business_id, actor_id, action, reason
from public.tax_lifecycle_control_audit order by created_at desc limit 100;
select business_id, kind, status, count(*)
from public.stripe_tax_lifecycle_jobs
group by business_id, kind, status order by business_id, kind, status;
select business_id, booking_id, reference, status, attempts, last_error,
       stripe_transaction_id, first_attempt_at, lease_until
from public.stripe_tax_lifecycle_jobs where status <> 'posted'
order by created_at;
-- Marked fully paid bookings without an original job, for review only.
select b.business_id, b.id, b.created_at
from public.bookings b
where b.tax_snapshot ? 'taxLifecycle'
  and public.forward_tax_evidence_eligible(b.business_id,b.id,
       b.tax_snapshot#>>'{taxLifecycle,connectedAccountId}',b.tax_snapshot->'taxLifecycle')
  and public.forward_tax_booking_fully_paid(b.business_id,b.id)
  and not exists (select 1 from public.stripe_tax_lifecycle_jobs j
    where j.business_id=b.business_id and j.kind='booking' and j.source_id=b.id);
```

Stripe calculations expire after 90 days. Expired or ambiguous requests go
to review; never silently recalculate accepted amounts. The worker stops
automatic retries after 23 hours from the first attempt. Reconcile Stripe
before any manual action. See
[Stripe's calculation transaction documentation](https://docs.stripe.com/api/tax/transactions/create_from_calculation).

## Rollback

Pause globally first, verify new claims stop, and inspect in-flight requests
and Stripe transaction references. Preserve jobs, audit rows and accepted
snapshots. If necessary disable the environment flag and roll back application
code only after reviewing compatibility with the database guards. Keep the
migration and evidence in place. Resume only after reconciliation and approval.
