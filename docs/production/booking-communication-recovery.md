# Paid booking communication recovery

## Incident scope

The December 20 rental deposit session revocations table introduced a second
PostgREST path between bookings and businesses. The direct relationship is
`bookings_business_id_fkey`. The unqualified embed returned PGRST201 in
production. The reconciliation page also needed `bookings_job_id_fkey` for its
job embed.

The production read-only audit used December 20 00:00 UTC as a conservative
start. Booking 186 / job 157 had recorded sends for all four channels.
Booking 188 / job 158, Copper State Bounce, had no communication events.
Its payment was recorded and its booking was confirmed. Its booking, customer
and phone consent ledger were affirmative at audit time. Recheck consent at
send time. A recorded send or provider ID indicates acceptance evidence and
does not establish recipient delivery.

## Recovery procedure

Obtain approval for the production migration, deployment and message sends
through the normal release process. Apply the receipt deduplication migration
before running the new code. No deployment or messages are performed by the
audit or by the default command.

Use Node 24 with the production Supabase service-role configuration injected
securely into the process. Do not put secrets in command history. Run the
read-only plan first from the approved release checkout.

```sh
pnpm exec tsx scripts/recover-job-158-communications.ts
```

Review the four channel decisions and provider history. Existing events of
any status require review and are never automatically resent by this tool.
Only after explicit approval of the listed missing messages, configure
RESEND_API_KEY, EMAIL_FROM, EMAIL_DELIVERY_MODE=live and the existing tenant
Twilio configuration. Set BOOKING_COMMUNICATION_RECOVERY_APPROVED=job:158
in the process environment for this invocation only, then run

```sh
pnpm exec tsx scripts/recover-job-158-communications.ts --execute --confirm-job=158
```

The tool verifies the production project, business name, job and booking,
confirmed paid status and current SMS consent. It calls only the four
communication services. It does not invoke Stripe, create a booking or
create a job. The SMS service rechecks consent. Existing event uniqueness
and the receipt index protect concurrent claims. Provider acceptance is
recorded in job_communication_events. Inspect the provider dashboard and
event status after execution. If a send times out or remains queued, reconcile
with the provider before any manual resend. Never force a resend based only
on a failed or missing local status. Remove the approval variable afterward.

## Retry and alert findings

The existing daily messages cron handles lifecycle reminders and review
requests, and the mixed checkout fulfillment has a durable claim. Direct
paid booking confirmations run after the webhook ledger is marked processed.
A failure before creating a communication event can therefore leave no
retryable event. A queued or failed provider request may also have been
accepted remotely. Automatic retries for these messages are not enabled.

The paid-booking dispatcher now creates a deduplicated urgent business inbox
notification when a channel returns a failure or throws. This covers observed
failures while the dispatcher runs. A process crash before the alert is saved
can still leave a gap. The inbox alert does not send an external message.

A durable follow-up should enqueue one row per booking and channel in the same
transaction that marks fulfillment complete, with tenant-scoped unique keys,
bounded leases, attempt counts and next-attempt timestamps. A worker should
recheck consent and booking state, persist provider identifiers and use
provider idempotency where available. Reconcile uncertain provider outcomes
before retrying. Escalate exhausted or uncertain attempts to the owner inbox
and monitor queue age independently. Keep payment fulfillment separate from
communication retries.

## Read-only audit query

Use the incident start as the lower bound. Review missing evidence manually,
including invoice-later bookings where a receipt may not be expected and
SMS where consent may be absent.

```sql
select b.booking_number,j.job_number,b.status,b.paid_at,b.sms_consent,
 exists(select 1 from job_communication_events e where e.job_id=j.id
  and e.channel='email' and e.template_key='booking_confirmation'
  and (e.status='sent' or e.provider_message_id is not null)) as customer_email,
 exists(select 1 from job_communication_events e where e.job_id=j.id
  and e.channel='email' and e.template_key='manager_new_booking'
  and (e.status='sent' or e.provider_message_id is not null)) as business_email,
 exists(select 1 from job_communication_events e where e.job_id=j.id
  and e.channel='email' and e.template_key='payment_receipt'
  and (e.status='sent' or e.provider_message_id is not null)) as receipt,
 exists(select 1 from job_communication_events e where e.job_id=j.id
  and e.channel='sms' and e.template_key='booking_confirmation'
  and (e.status='sent' or e.provider_message_id is not null)) as sms
from bookings b left join jobs j on j.id=b.job_id and j.business_id=b.business_id
where b.status in ('confirmed','completed')
 and (b.created_at >= '2026-12-20 00:00:00+00' or b.paid_at >= '2026-12-20 00:00:00+00')
order by b.booking_number;
```

## Relationship audit

Compared literal TypeScript select expressions across app, lib, components,
apps and packages with production foreign key paths, including junction
tables whose foreign keys participate in their primary key. The additional
unqualified booking-to-job embed in revenue reconciliation was corrected.
Dynamic select strings and view-derived relationships need separate review
when introduced. Production REST validation used the public role with
`limit=0` to check query resolution without exposing customer rows. It did
not validate service-role row visibility or provider delivery.
