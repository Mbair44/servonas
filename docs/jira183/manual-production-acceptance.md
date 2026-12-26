# Controlled acceptance checklist for Matthew and Muse

**Current authorization** covers preparation only. No production activation,
migration, payment, notification or historical repair is authorized. Production
acceptance below starts only after separate release authorization and successful
migration, role and financial safety gates. Formal acceptance remains 0/30.

## Before any production activity

- [ ] Matthew approves the release window, named operators, synthetic tenant and
  booking IDs, permitted actions and stop conditions. Obtain separate approval
  for each financial scenario and any actual provider delivery, recipient,
  sender, message count and time window. Keep recipient details outside Git.
- [ ] Confirm no real customer is associated with the records. No intentional
  real customer failures, no use or alteration of CSB Job #139. Prefer the
  existing Stripe sandbox evidence for decline scenarios. Do not induce a live
  decline to validate notification delivery. If safe production scenarios
  cannot be authorized, mark those rows pending.
- [ ] Confirm #127 authorization and #136 amendment/locking sign-off, successful
  targeted schema rehearsal and rollback plan, database backup/PITR, and the
  independently approved migration and deployment. Keep notification delivery
  disabled until separately authorized.
- [ ] Capture candidate SHA, deployed server SHA, applied migration versions,
  app build/update ID and role/tenant. The installed Build 12 selector is
  retained. Confirm the actual production JS contains the required #183 UI
  before judging native UI. Runtime compatibility alone does not establish it.

## Matthew's checks after separately authorized release

1. Open the authorized synthetic booking and completed job in web views. Record
   their reference, lifecycle, displayed total, paid amount and balance. Keep
   secure Manage Booking links out of screenshots and reports.
2. Open the original valid link. Confirm completed-job recovery eligibility,
   current outstanding amount and absence of obsolete scheduled messages. Check
   an already-paid synthetic booking cannot be charged again. Stop on mismatch.
3. Review the existing sandbox lifecycle evidence first. Only if a specific
   production financial scenario was separately approved, use the designated
   controlled record and approved payment method. Never deliberately fail a
   real customer payment. Do not repeat a charge after a timeout. Refer an
   uncertain result to the authorized reconciliation process.
4. For an approved successful recovery, compare booking, invoice and job
   payment status with the authoritative balance. Check the job remains
   completed and delivery, pickup and inventory state are unchanged. Check the
   original deposit and failed attempt remain in history, with no active warning.
5. Inspect the authorized financial dashboard and resolved history. Verify
   technician and other unauthorized roles cannot see financial details. Do
   not cross tenant boundaries or use another person's credentials.
6. Only with separately approved controlled delivery, verify one notification
   per approved channel to the named test recipient. Record actual receipt
   separately from provider acceptance. Check the booking destination and
   foreground/background/cold-start navigation on the iPhone if the candidate
   UI is available. Do not generate a live customer failure for this purpose.
   If there is no safe approved synthetic event, defer delivery acceptance.
7. Review consent and opt-out evidence using the local stubbed tests. Do not
   submit SMS to validate missing consent. Confirm no unauthorized delivery or
   repeat reminder occurred. Record native UI or Android checks that remain
   unavailable as pending.

## Muse independent verification

- [ ] Independently compare approved evidence against each row of the
  [acceptance matrix](final-acceptance-matrix.md). Use authorized read-only
  evidence and redact provider IDs, tokens, phone numbers and secure links.
- [ ] Confirm linked payment, attempt and operation states, lock disposition,
  provider evidence, current balance, invoice, job projection, ledger and tax.
  Confirm failed history contributes no collected amount and no extra receipt,
  ledger or tax entry exists. Verify no lifecycle or inventory mutation.
- [ ] Check tenant/role boundaries, notification incident identity, suppression,
  delivery audit, and resolution. Treat stubbed provider tests as such.
  Check actual delivery evidence only if separately authorized.
- [ ] Record pass, fail or pending with timestamp and evidence reference per
  criterion. Escalate discrepancies to Matthew. No production repair, replay
  submission, migration or payment is part of independent verification.

## Stop conditions

Stop immediately on unexpected balance, duplicate charge or communication,
cross-tenant visibility, uncertain provider outcome, unexpected job lifecycle
change or missing authorization. Preserve redacted evidence and notify the
owner through the approved incident process. Do not retry or repair manually.
The owner decides rollback or further investigation under separate change control.
