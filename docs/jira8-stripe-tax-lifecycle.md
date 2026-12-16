# Jira #8 forward tax lifecycle

## Recognition and activation

The proposed policy records the entire accepted Stripe calculation only when
the booking is fully paid and successful ledger collections net of refunds
cover its total. Deposits and partial payments do not post. Cash/check must be
recorded as successful authorized offline payments. A full upfront payment
qualifies once the booking is confirmed and reconciled.
The owner and tax adviser must approve the liability timing for each jurisdiction
and business model before activation. Stripe calculations expire after 90 days.
No tax transaction is created at quote time or for a failed payment. If a
calculation expires before final payment, the job requires review. Do not
reprice an accepted booking automatically. The original migration must remain
unchanged. The correction aborts if any prior lifecycle jobs exist.

Apply the forward correction after the original migration before enabling the policy. Set
`STRIPE_TAX_LIFECYCLE_RECOGNITION=final_payment` and
`STRIPE_TAX_LIFECYCLE_START_AT` to an approved ISO UTC launch timestamp.
Leave both unset until approval. Only new checkout and assisted-booking
snapshots carry eligibility evidence. Bookings created before the cutoff and
legacy bookings without this evidence are excluded. Manual tax and zero-tax
quotes without a Stripe calculation are excluded. No backfill is provided.

The connected account recorded in the accepted evidence must match the
current tenant account and any Stripe collections. The outbox is written on the qualifying payment or booking balance update. The protected cron drains it every
15 minutes. Monitor failures and the review queue. A lease protects workers,
and stable Stripe idempotency keys and unique references protect retries.
After 23 hours from the first attempt, ambiguous work requires manual
reconciliation. Stripe's idempotency retention is limited. Do not blindly replay
or delete a job after that window. The posted transaction's complete line
amounts and taxes are checked against the accepted snapshot.

## Amendments and refunds

#39 can attach a separate additive calculation to the accepted preview only
when setup is newly added, retained lines are unchanged, and there are no
other added items. The entire revised booking must be fully paid. The committed revision must
match the tax delta and a successful tenant-owned Stripe payment ledger entry. Other tax changes, missing
payment evidence, and negative deltas go to review. The original transaction
is never recreated. #39 must provide delta-only calculations and durable
payment linkage for other paid amendments before automatic coverage expands.

A succeeded payment refund creates a review item for an eligible booking.
#116 or #39 calls `allocateSuccessfulRefundTax` with approved, exact line
amounts and taxes, the original posted booking or amendment job, and any
non-tax-transaction portion of the refund. The SQL checks tenant ownership,
reconciles the refund amount and reserves cumulative line amounts under a
lock. Full allocations use Stripe full reversal, others use explicit partial
line reversals. Refunds spanning multiple original transactions, missing ledger
records, external refunds not represented in `payment_refunds`, and
unallocated refunds require manual review. No proportional tax is guessed.
The adapter is a server-only integration contract. #116 must supply allocation
evidence and invoke it; the existing refund UI does not yet do so.

## Read-only reconciliation

Run as an authorized administrator in the production SQL Editor after approval.
These queries do not change data. Compare posted references and transaction
lines with the connected account's Stripe Tax exports. Investigate review
items and expired leases before any manual provider action.

```sql
select business_id, kind, status, count(*) as jobs
from public.stripe_tax_lifecycle_jobs
group by business_id, kind, status
order by business_id, kind, status;

select business_id, booking_id, kind, source_id, connected_account_id,
       calculation_id, reference, stripe_transaction_id, status, attempts,
       first_attempt_at, lease_until, last_error
from public.stripe_tax_lifecycle_jobs
where status <> 'posted'
order by created_at;

select business_id, booking_id, kind, reference, stripe_transaction_id,
       payload->>'taxCents' as accepted_tax_cents,
       payload->>'recognizedAt' as recognized_at
from public.stripe_tax_lifecycle_jobs
where status = 'posted'
order by created_at;
```

Use Stripe's connected-account Tax transaction and reversal exports to verify
references, posting periods, jurisdictions and totals. Record differences for
owner review. Do not create transactions for historical bookings.
