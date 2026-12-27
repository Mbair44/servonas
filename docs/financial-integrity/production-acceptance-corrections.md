# Production acceptance corrections

## Scope and evidence

Local correction candidate based on main 2aa047d5cf0db756c77cab390b07b77b108e5585. PR #1252 remains open and unchanged at abcfc3829743ba92cd12ddb3243fbce7386d0574. Its editor, native route, confirmation outbox, review guidance and reminder drafts were selectively integrated. The outbox migration has a new timestamp after the production security migrations. Do not apply both copies of the outbox migration.

GitHub main contains security migrations 20261227040444, 20261227042107 and 20261227042320. Their remote blob identities were checked. No production SQL, messages, charges, deployments or ticket closure were performed.

## Root causes and corrections

- Job detail and edit queries requested financial columns through a restricted session. Authorized server reads now use an explicitly tenant-scoped service client after workspace authorization. Operational edits preserve financial snapshots and omit financial columns from restricted writes. The job detail uses the reconciled operational payment projection, including standalone zero-dollar jobs.
- Assisted booking requested restricted catalog prices through the session client. Financial users receive authorized catalog data. Managers without financial access get a price-blind create-only flow; the server computes canonical prices, discards overrides and never sends a payment link or communication in that path. Staff without customer-management authority remain denied.
- Dashboard financial RPCs ran with restricted column visibility. Authorized server reads now use the service role after the live financial decision. Outstanding Revenue includes eligible unbilled bookings and draft invoice balances, while invoice aging covers issued invoices. The reported $506.83 versus $0 cannot be attributed to specific records from the supplied evidence. Compare the authorized booking/invoice breakdown before concluding the discrepancy is correct. No balances were changed.
- Billing settings reject direct access without current financial authority. Financial notification rows are restricted by database policy as well as the interface. The failure alert settings explanation distinguishes automatic delivery from SMS consent and runtime activation.
- Payment history now includes recorded attempts independently of reconciled payments. Uncertain operations are shown separately using their actual provider-pending/quarantined statuses. A recorded attempt is not proof of a confirmed decline or an outstanding debt.
- The existing #1252 editor supplies revision-bound previews, history and optional confirmations. The preview now explains the change in outstanding balance. Authorization history remains visible to authorized owners/admins when sending is disabled. The existing explicit tenant rollout gates remain in force. Confirm their intended settings during release review. No reminder schedule or delivery policy is enabled here.

## Validation

- Affected synthetic suites passed 138/138, including local webhook HTTP, authorization, payment recovery, amendments, consent and duplicate protection. Web and mobile TypeScript checks passed.
- Disposable PostgreSQL reconstruction passed the new migrations, synthetic authorization and confirmation checks, delivery/upsell and paid-rental claim checks. Reconstruction mode deliberately skips the three production-only security migrations because the historical local baseline lacks booking_details and other legacy objects. The default full rehearsal stops at the first missing legacy object. This does not establish production schema equivalence.
- No live web or physical-device acceptance was performed by Codex. Earlier local evidence remains in the individual trackers.

## Release review

Prepare one correction PR after review. Apply migrations 20261227050000, 20261227050100 and 20261227050200 in that order before activating the corresponding application. Do not rerun production migrations. Verify schema and grants in an authorized environment before deployment. Keep optional delivery disabled until separately approved. Preserve historical financial records and security corrections. Roll back application behavior only to a schema-compatible version and use reviewed forward fixes for applied database changes. Do not drop audit or outbox records.

The original #1252 remains unchanged. Once the correction is reviewed, compare its remaining diff before deciding whether to supersede it. Issued-invoice execution, refunds and post-dispatch custody remain gated. No merge or deployment is authorized by this report.

## Matthew and Muse

- [ ] Muse retests job edit and full detail for owner, manager and assigned employee, including direct denied access.
- [ ] Muse verifies price-blind assisted booking, owner financial history, billing settings and notification access.
- [ ] Muse compares booking balances and issued invoice aging by scope and records any unexplained difference.
- [ ] Muse checks zero-dollar, unpaid, partial, failed and uncertain payment presentation and historical recovered attempts.
- [ ] Matthew approves controlled synthetic amendment and collection scenarios separately before any mutation testing.
- [ ] Matthew completes physical Android acceptance and any remaining iOS checks. Previously confirmed iOS preview passes remain recorded.
- [ ] Obtain separately approved evidence for notification receipt and recovery acceptance. Never deliberately fail a real payment.
- [ ] Matthew authorizes each Jira closure only after Muse acceptance.
