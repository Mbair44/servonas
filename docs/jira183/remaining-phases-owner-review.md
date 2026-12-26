# Jira 183 consolidated owner review

## Candidate and scope

The candidate extends local financial foundation `88cb8684` on
`codex/jira183-phase2-reconciliation`. Formal acceptance remains **0/30**.
The financial foundation and integrated Stripe sandbox lifecycle were accepted
as development milestones. The remaining work is available for owner review.

## Implementation

* The additive migration records a verified definitive decline once per
  business and payment attempt. Ambiguous bookings are excluded from
  notification expansion. Failed attempts remain historical evidence.
* Authorized active owners and administrators receive Expo push intents
  per installation. The current role, device ownership and unresolved balance
  are checked again before submission. Existing privacy mode hides amounts
  and reasons on the lock screen. Managers and technicians are excluded.
* The existing Expo sender and mobile push cron are reused. The verified
  failure path schedules a request fast path. The existing five-minute cron
  provides fallback processing. Push acceptance is recorded as accepted.
  Device delivery and receipt reconciliation remain release checks.
* The SMS path requires the existing canonical phone, explicit marketing
  evidence and no opt-out. It rechecks consent through the tenant Twilio
  adapter before submission. It creates an additional secure Manage Booking
  token through the existing token mechanism without revoking existing
  links. Raw tokens cannot be recovered from stored hashes. The template
  contains the current balance and business name, and excludes decline details.
* Atomic claims and unique indexes prevent repeat submissions. A started
  submission with an unknown outcome is not automatically resent. The worker
  records suppression and provider outcomes. No payment retry or recurring
  reminder is introduced.
* Web and native financial views show unresolved verified declines, the
  current balance and booking links. Uncertain operations are separate.
  Payment reconciliation resolves active incidents. Web history retains
  incident and delivery outcomes. Native access is checked by the workspace
  authorization layer and a tenant-authorized database function.
* The read-only `historical-failure-audit.sql` preview includes job number
  139 within the explicitly supplied tenant. Verify Copper State Bounce's
  tenant identity independently before interpreting any result. It also
  identifies paid-booking job projection discrepancies and flags ambiguous
  ledger evidence for review. No production query or repair was performed.

## Validation

* Stripe test-mode hosted Checkout and signed local webhook replay passed
  using the approved connected account ending `k1V4SN`. This exercised the
  financial foundation. It did not send notifications.
* `scripts/test-jira183-notifications-postgres.sh` passed on disposable
  PostgreSQL. It exercised the actual reconciliation functions, concurrent
  claims, owner/admin authorization, role revocation, cross-tenant denial,
  actual worker with stubbed providers, missing-consent suppression,
  duplicate processing, canonical payment replay and incident resolution.
  The historical preview was executed only against synthetic data.
* Local authenticated HTTP tests passed for native owner access, manager
  and technician denial, cross-tenant denial and invalid credentials.
  The native financial RPC also passed direct database authorization tests.
* Root and mobile TypeScript checks passed. Tax and receipt replay evidence
  from the financial foundation remains in the prior review. The full suite
  has baseline failures, documented separately. See the acceptance tracker
  for the latest counts and comparison.
* The full Supabase migration rerun stalled because the Docker socket was
  inaccessible. Its isolated CLI processes were stopped. A prior complete
  migration rehearsal passed before this migration. New migration integration
  with the complete Supabase chain remains open.

## Release sequence

1. Review the local candidate and all 30 tracker rows. Confirm owner/admin
   eligibility, privacy behavior, the global activation boundary and the
   existing marketing-consent policy. Native device testing is documented
   in `native-device-acceptance.md`.
2. In an authorized disposable Supabase environment, replay the complete
   migration chain including `20261226032522_jira183_failure_notifications.sql`.
   Run candidate-specific PL/pgSQL lint and triage the existing public-schema
   findings. Resolve or explicitly accept baseline suite failures.
3. After separate production migration approval, apply the prior financial
   reconciliation and projection migrations in their established order,
   followed by the additive notification migration. Confirm the control
   remains inactive and validate schema and financial behavior.
4. After separate deployment approval, deploy the matching server and
   compatible native clients. Keep notification delivery disabled. Verify
   tenant authorization, secure site URL, Twilio entitlement and sender,
   Expo token ownership and provider monitoring.
5. Obtain explicit owner approval for real communications before activating
   delivery. Activation requires setting the database control's
   `activated_at` and the runtime `JIRA183_FAILURE_DELIVERY_MODE=live`.
   SMS additionally requires `SMS_DELIVERY_MODE=live` and current explicit
   marketing consent. Set the activation timestamp at release time. Existing
   incidents are never automatically sent. Disable either gate to stop new
   submissions. These operations have not been performed.
6. Complete approved device and provider acceptance. Review any uncertain
   submissions manually. Historical remediation requires separate approval
   and is outside this candidate.

## Risks and decisions

* A provider timeout can leave a delivery uncertain. The system deliberately
  avoids automatic resend because the provider may already have accepted it.
  Review uncertain outcomes before any manual action.
* The notification outbox is transactional with verified failure reconciliation.
  Database errors in this path can delay reconciliation. Monitor failed
  webhooks and outbox health. The fast path is best effort, with cron fallback.
* No real Expo or Twilio delivery was tested. Native device behavior, actual
  provider receipts and operational delivery monitoring remain open.
* Global activation affects future eligible incidents across tenants. Matthew
  must approve the release boundary and real communication activation. No
  manager financial access, historical resend, automated payment retry or
  recurring reminder is included.
* The preview is read-only. Any repair requires separately reviewed,
  tenant-scoped and idempotent implementation and authorization.

## Recommendation

**GO for owner review. NO-GO for production release.** Complete the full
migration rehearsal, native device acceptance, provider receipt validation
and baseline triage first. No push, PR, merge, deployment, production
migration, production repair or real customer communication was performed.
