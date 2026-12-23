# Jira #136 Phase 3C — controlled release preparation

## Decision

**NO-GO for production release or amendment.** The canonical live tax calculation has not been performed. The Phase 3B implementation remains unchanged. This checkpoint adds a read-only operator verifier and release documentation only. No production mutation, payment, notification, deployment or migration was performed.

## Tax evidence and credential boundary

The prior Vercel CLI production environment injection returned exactly
`! 43 Secret values cannot be pulled from the production Environment. Define them in a local .env file.`
The diagnostic then returned `Live Stripe credential unavailable` and exited 2 before calling Stripe. This is a Vercel secret-delivery failure. There is no Stripe API error to classify. It does not establish a Stripe permission, connected-account or tax-configuration failure.

Vercel production environment metadata lists STRIPE_SECRET_KEY as sensitive. The production checkout in app/api/checkout/route.ts uses calculateBookingTax and bookingTaxProvider, which obtains STRIPE_SECRET_KEY server-side and creates a Stripe Tax calculation with the connected account in the Stripe-Account context. It then reads calculation line items. The saved booking has a historical taxcalc identifier, automatic exclusive tax and final_payment recognition. That is evidence of the original calculation, not proof of current access or current tax settings.

The amendment preview reuses that same provider. scripts/verify-jira136-live-tax.ts invokes only the preview, with no proposal or commit. It checks the approved production host, tenant and connected account, requires a live key and an explicit acknowledgement, and emits amounts and the calculation ID without addresses or credentials. The underlying inventory assertion takes transaction-scoped advisory locks during its read-only check. Stripe creates a non-charging calculation, not a tax transaction.

An authorized operator must run the verifier in an approved trusted server environment with the existing production server secrets injected securely and dependencies installed. Do not copy secrets into the repository, chat, shell history or a local dotenv file. Vercel CLI env run cannot supply the sensitive production value in this session. If no approved runtime is available, keep the gate closed and have the platform owner arrange an approved secure execution environment.

From the candidate checkout, with Node 24 and the existing production environment already supplied:

```sh
node --experimental-transform-types scripts/verify-jira136-live-tax.ts --authorize-live-tax-calculation
```

This creates only a Stripe Tax calculation. Confirm the returned calculation ID, connected account verification, item prices, discount, tax and balance. On Stripe failure capture the sanitized type, code, HTTP status and request ID. An authorized operator can inspect the matching Stripe Workbench request in the connected-account context and verify the existing key's Tax calculation and line-item access, account relationship and Tax settings. Do not change credentials or tax settings as part of this procedure. Escalate any actual permission or configuration error to the owner.

## Booking #182 / job #154

Read-only production observation at 2026-12-23 05:11 UTC:

- Booking 39501b97-b4ab-44be-a1ea-db94c51b0a9d, confirmed. Job 2550afba-e700-4561-b258-8fc728e2f348, scheduled. Delivery and pickup scheduled. Rental December 25, 00:00–23:59 Arizona time.
- Two 6 FT Plaste Rectangular Tables and sixteen White Folding Chairs reserved. The approved additions are one table at $10 and four chairs at $2.50 each, for three and twenty respectively. The read-only overlap check found zero other reservations against stock of 31 tables and 210 chairs. This does not cover every hold or blocked date. Check again in the canonical preview and commit.
- Historical package subtotal $55.00, assisted snapshot discount $16.50 (30%), tax $3.20, total $41.70. The separate booking discount_cents field is zero before amendment. No setup selected or delivery fee in the saved snapshot. One succeeded Stripe payment $20.85, no refund, balance $20.85. No invoice, active checkout claim, unretired deposit attempt or completed-job collection operation found. Reconciliation status clear.
- The original customer_checkout authorization (assisted_rental_v1) was recorded December 19 21:15:58 UTC and scheduled December 26 06:59 UTC. It does not authorize the increased balance.
- The only stored Manage Booking token expired December 20 21:09:49 UTC. There are zero currently valid tokens. Preserving token rows does not restore an expired link.

| Amendment | Amount |
|---|---:|
| Historical total | $41.70 |
| Additional equipment | $20.00 |
| Approved 30% discount | −$6.00 |
| Additional taxable amount | $14.00 |
| Additional tax, historical-rate estimate only | $1.16 |
| Revised total, estimate only | $56.86 |
| Existing payment | $20.85 |
| Revised outstanding, estimate only | $36.01 |

Historical tax evidence indicates 8.3%. Two $7.00 discounted lines rounded separately give $0.58 each at that rate. Only a fresh canonical Stripe calculation can establish the authoritative amounts. Stop if the result differs from owner approval.

## Payment and customer communication

The commit clears the active automatic-collection authorization and schedule while retaining prior authorization evidence in the audit. It does not alter payment history or token rows. Manual Pay now uses the existing hosted payment flow, effective outstanding balance and shared checkout claim. The original link is expired. After separate authorization, the existing staff job Manage Booking Generate action creates a fresh link and revokes previous tokens; review the impact before use. Copying or sharing a newly generated link is a separate action requiring authorization. Do not use the deposit request workflow for this confirmed booking.

The existing SetupIntent route requires an active future schedule and cannot renew consent after it is cleared. Saving a card or accepting the amendment is not authorization for a future automatic charge. Leave automatic collection off. A renewed off-session authorization flow with explicit amount, timing and recorded consent would require separate supported implementation and approval.

Customer-facing copy, for later authorized use only

> Your booking #182 has been updated to three tables and twenty chairs. Your previous payment of $20.85 remains applied. Your remaining balance is [verified balance]. Open your new secure Manage Booking link and select Pay now to pay the balance. No automatic charge is authorized. Contact Copper State Bounce if you need help.

## Release sequence

1. Obtain separate owner approval for the migration, deployment, scoped execution, link generation and any communication. None is approved by this checkpoint. Confirm the final candidate SHA and review the Phase 3B code and migration. Preserve the Phase 3B branch.
2. Run jira-136-phase-3c-preflight.sql and jira-136-phase-3c-reconciliation.sql with read-only production access. Require migration version 20261223040236 absent, expected booking revision and status, one original payment, no pending/uncertain payments, active claims, unretired deposit attempts, unresolved refunds or collection operations. Verify tenant, role, account, tax lifecycle eligibility and resource availability using the canonical preview. Check the production schema and function grants against the migration. Stop on drift.
3. Obtain the fresh live tax preview using the verifier above and secure owner approval of the exact amount. Recheck immediately before execution. A successful historical calculation alone is insufficient.
4. Under approved change control apply only supabase/migrations/20261223040236_package_preserving_rental_amendment.sql, after verifying migration ordering and taking the normal database recovery checkpoint. It adds gated proposal/commit RPCs and replaces enqueue_final_amendment_tax. Verify service-role-only execution and existing function behavior. Deploy the reviewed application SHA with all package amendment flags off. Do not enable a general rollout.
5. Re-run preflight. Enable JIRA136_PACKAGE_BUSINESS_ID for the approved tenant and JIRA136_PACKAGE_PREVIEW_ENABLED=true for the controlled window. Keep JIRA136_PACKAGE_COMMIT_ENABLED=false until the preview and acceptance are reviewed. A signed-in tenant owner/admin posts to /api/workspace/{businessSlug}/amendments/package-proposal with action=preview, bookingId, additions=[{inventoryItemId: table UUID, quantity:1},{inventoryItemId: chair UUID, quantity:4}], discountAuthorized=true, discountBasisPoints=3000 and an explicit authorizationReason. Use the IDs in the verifier. Review the returned summary and displayedSummaryHash. No proposal or charge is created by preview.
6. After owner approval of the fresh summary, repeat with action=propose, the same fields, displayedSummaryHash and a unique idempotencyKey. Save the returned amendmentId and revisionId. Record actual customer acceptance using /api/workspace/{businessSlug}/amendments/accept with bookingId, revisionId, displayedSummaryHash, customerAcceptanceRecorded=true and a factual reason. Do not invent customer acceptance. If the summary changed or expired, refresh and obtain acceptance again.
7. Enable JIRA136_PACKAGE_COMMIT_ENABLED=true only for the approved window. The proposing owner/admin posts bookingId, amendmentId and revisionId to /api/workspace/{businessSlug}/amendments/package-commit. The RPC rechecks revision, roles, locks, inventory, tax evidence, invoice and payment state in one transaction. It never charges or refunds. The UI is not required for this controlled authenticated route workflow.
8. Run the reconciliation SQL again. Verify three tables, twenty chairs, correct physical reservations, original payment unchanged, verified total and balance, cleared authorization and schedule, scheduled job and both equipment summaries, one committed adjustment and audit. No invoice is expected for this booking. If a single unpaid draft invoice exists in another eligible booking, verify its lines and totals; issued, paid or multiple invoices require separate reconciliation. Check valid link availability separately. Disable both flags and remove tenant scope after the window.
9. Generate a fresh Manage Booking link only with separate authorization. Confirm its validity without creating a payment. Customer may then choose Pay now in the existing hosted flow. Do not automatically send a message or collect a payment.

## Failure and rollback

Disable both flags immediately and preserve the proposal, audit and logs. On a rejected transaction, verify original booking, reservations and ledger remain unchanged; refresh the preview only after the cause is understood. For an uncertain client response, inspect the revision and audit before retrying the same identifiers. Never submit a new proposal blindly.

For application rollback, disable gates and restore the prior compatible application deployment under approval. Retain additive schema and all financial/audit rows. The migration replaces a shared tax enqueue function, so application rollback alone does not revert it. If that function needs restoration, compare the pre-release definition and use a separately reviewed forward migration after checking pending tax jobs. Do not drop tables or reverse payments. If a commit succeeded but reconciliation fails, freeze further amendments and collections for review; use an approved compensating financial workflow after investigation. No direct SQL patch, automatic refund, or automatic retry of uncertain payment outcomes.

## Validation

Phase 3B full-schema PostgreSQL and concurrent-session evidence remains applicable because runtime code did not change. See jira-136-phase-3b-release-readiness.md for limitations and detailed results. The Phase 3C typecheck produced 88 identical diagnostics against Phase 3B and this checkpoint, with no added diagnostics. Both exit 2 because of incomplete local dependencies. The verifier was exercised without live credentials and refused to proceed. Both SQL files were executed as read-only SELECTs against production. No live tax calculation was possible.

## Acceptance matrix


Local evidence covers the narrow addition path. “Pending” remains part of Jira #136.

| # | Scenario | Phase 3C status |
|---:|---|---|
| 1 | Add to unpaid booking | Local pass, including draft invoice |
| 2 | Add to partially paid booking | Local pass |
| 3 | Add to fully paid booking | Pending dedicated case |
| 4 | Remove product | Pending |
| 5 | Increase quantity | Local pass via additive standalone lines |
| 6 | Decrease quantity | Pending |
| 7 | Replace product | Pending |
| 8 | Add/remove accessories | Addition supported for eligible nonpowered products; removal pending |
| 9 | Add/remove generators | Pending; powered products rejected |
| 10 | Tables and chairs quantities | Local addition pass |
| 11 | Modify package contents | Pending; historical package retained |
| 12 | Setup and teardown | Pending; selected setup rejected |
| 13 | Reject unavailable inventory | Local pass |
| 14 | Prevent oversell | Local concurrent reservation pass |
| 15 | Preserve agreed prices | Local pass |
| 16 | Taxes, discounts and fees | Synthetic tax and discount pass; live tax blocked by credential access |
| 17 | Additional balance | Local pass |
| 18 | Overpayments | Pending for reductions |
| 19 | Preserve deposits and payments | Local pass |
| 20 | No unauthorized charge/refund | Local guard pass; no provider execution |
| 21 | Scheduled collection | Local authorization clearing and lock checks pass |
| 22 | Booking, invoice, job, ledger | Local pass for no invoice or unpaid draft; issued invoices pending |
| 23 | Delivery and pickup manifests | Local operation summary pass |
| 24 | Physical custody | Pre-dispatch only; delivered amendments pending |
| 25 | Manage Booking links | Local token preservation pass; production token expired |
| 26 | Duplicate amendments and notifications | Concurrent replay pass; notifications pending |
| 27 | Concurrent payments | Local checkout race pass |
| 28 | Authorization and tenant isolation | Local revoked-role and cross-tenant rejection pass |
| 29 | Failed amendment preserves booking | Local rollback pass |
| 30 | Desktop and mobile web | Pending |
| 31 | Native iOS | Pending |
| 32 | Native Android | Pending |
| 33 | Audit history | Local audit pass |
| 34 | Booking creation/edit regression | Focused checks only; full acceptance pending |
