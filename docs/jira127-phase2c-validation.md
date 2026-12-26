# Jira 127 Phase 2D completion review

**P0 · In progress · Phase 3 NO-GO**

Candidate is local only. No production access, production SQL, real financial actions, merges, deployments or OTA updates were performed. Matthew must approve any subsequent phase. Muse independent production QA remains required.

## Changes since ad97db6a

Job completion payment controls now resolve the current tenant financial grant on the authenticated session. Native dashboard capability resolution and the actual dashboard handler are independently testable. Added synthetic tests for native job detail, completion, timekeeping, workspace capability switching and financial action guards. Extended PostgreSQL mutation tests.

A review found that the #39 fulfillment revision JSON can carry setup rates and invoice allocations. The candidate now restricts the raw table and provides a tenant-checked, allowlisted equipment projection for operational staff. The web job page uses that projection when financial access is absent. PostgreSQL and loopback PostgREST tests verify nonzero price values are absent from the projection and raw data is denied. The projection preserves equipment IDs and quantities. Richer instruction requirements remain subject to #39 review.

## Endpoint and mutation checklist

The action guard tests execute the actual transpiled server action modules with a denying workspace guard and fail if a dependency is invoked before it. They establish guard ordering, not successful real writes or complete HTTP integration. Names below correspond to the retained test inventory.

| Surface | Actions checked | Result |
| --- | --- | --- |
| Estimates | createEstimate, updateEstimate, sendEstimate, resendEstimateEmail, reviseEstimate, voidEstimate, duplicateEstimate, convertEstimateToJob, convertEstimateToInvoice | Denial before effects |
| Invoices | createMixedBookingInvoice, createIndividualSetupInvoice, createInvoice, updateInvoice, sendInvoice, resendInvoice, duplicateInvoice, voidInvoice, refundInvoicePayment | Denial before effects |
| Offline payments | recordOfflinePayment, voidOfflinePayment | Separate administration guard before effects |
| Price book | createPriceBookItem, updatePriceBookItem, setPriceBookItemArchived, duplicatePriceBookItem, updateCatalogService, createPriceBookCategory, updatePriceBookCategory, archivePriceBookCategory | Denial before effects |
| Reconciliation | cancelReconciliationBooking, documentReconciliationException, verifyReconciliationStripePayment, resolveMixedRecovery | Denial before effects |
| Scheduled and receivables | retryScheduledPayment, rescheduleBookingBalance, chargeBookingBalanceNow | Denial before effects |
| Refund review | submitRefundReview | Separate administration guard before effects |
| Job financial actions | saveJobAddon, removeJobAddon, saveJobAddonCatalog, chargeCompletedJobCardOnFile | Denial before effects |
| Property measurements | savePropertyMeasurement | Denial before effects |
| Billing and Stripe settings | syncStripeTaxSettings, updateInvoicePaymentOptions, updateTaxSettings, connectStripe, viewStripeAccount, refreshStripeStatus, disconnectStripe | Financially granted manager denied before provider access |

PostgreSQL synthetic tests cover ordinary financial writes for granted managers, denied writes before grant and across tenants, and denial of refund evidence, payment and provider/subscription administration writes. Existing audited grant/revoke and concurrent serialization tests pass. HTTP tests cover direct columns, nested relationships, financial views, collected-payment RPCs, grant/revoke and tenant isolation.

### Remaining endpoint evidence

- Positive application-level create/edit/charge/refund results and provider error paths are not exercised by the guard-order tests. Use isolated provider doubles for each action above before release. Database positive writes do not establish application success.
- The #39 workspace amendment endpoints accept, commit, package-commit, package-editor, package-proposal, package-removal-commit, package-removal-proposal and setup-proposal retain their owner/admin and feature gates. Granted-manager access to these specialized workflows is unresolved. Matthew must decide whether ordinary financial authority includes each operation with #39 owners. Do not broaden privileged RPCs without that decision.
- Billing subscription handlers, Stripe connect/return and webhook handlers, invoice-token checkout, manage-booking token amendment endpoints, and scheduled/internal financial workers have separate system or token authorization contracts. Full behavioral integration with provider doubles and replay/failure scenarios remains open. Relevant entry points include /api/billing/[businessSlug], /api/stripe/connect/refresh/[businessSlug], /api/stripe/connect/return/[businessSlug], /api/stripe/subscription-return, /api/stripe/subscription-webhook, /api/stripe/webhook, /api/invoice/[token]/checkout, /api/manage-booking/[token]/amendments, /api/cron/booking-authorized-collection, /api/cron/financial and /api/internal/ticket39-refund-recovery. No external provider calls were made.
- Existing completion billing can use previously recorded customer authorization through the default automated path. The local tests mock billing and do not establish real worker behavior for every employee completion. Confirm the intended boundary between automatic authorized billing and an employee-initiated charge with synthetic worker integration.

## Native operational contracts

The real TypeScript route modules are executed in a local VM with synthetic authentication and database doubles for assigned job detail and four timekeeping handlers. Tests cover assignment denial before privileged reads, primary/secondary assignments, nonzero price redaction, manifest and setup data, revoked membership, inactive employees, clock-in restrictions and clock-out. Completion orchestration tests cover return, transition, mocked billing and failure/retry paths. Existing #126/#173 and native response tests were rerun. Capability tests cover separate workspace grants and revocation.

These are server contract tests. Native iOS and Android device UI, persisted full delivery/pickup/setup/teardown sequences, and real network/session refresh behavior remain unverified. No new native financial response fields were added. Full synthetic API integration and device acceptance remain open.

## Migration assessment

The revised candidate passed the disposable PostgreSQL suite and loopback PostgREST suite. A reconstructed repository replay passed 551 migrations including the candidate, 15 typed RPC denial checks for each of two tenant cases, data preservation checks and deliberate schema-drift rollback. The reduced fixture exercises the new fulfillment projection with nonzero rates.

The reconstruction uses synthetic bootstrap and local repository definitions. Vault and environment-specific features are approximated. Exact production ownership, ACLs, extension versions, complete schema drift, and webhook/cron/provider worker compatibility are not proven. Previously captured production catalog output was unavailable in the local artifacts reviewed. Matthew can provide the sanitized Phase 1C catalog for offline comparison or arrange an independently authorized comparison. No production inspection was performed.

## TypeScript and regression results

- TypeScript unchanged baseline 35 errors, candidate 35, zero new or resolved diagnostics after normalizing source positions. Existing missing dependency and type errors include mobile and test infrastructure, so complete type safety for those paths remains unverified. No suppressions added.
- Focused regression suite 136/139 passed. The three unchanged-baseline failures concern manifest pickup window selection (#126), dashboard widget permission ordering (#173), and the checkout deposit button source assertion in rentalCompletionBilling.test.ts. The last assertion concerns checkout presentation and does not prove billing execution. No tests were weakened.
- Disposable PostgreSQL authorization, payment state and concurrent grant/revoke tests passed. Loopback PostgREST passed. The prior reconstructed catalog and generated artifacts remain outside the candidate.

## Risk and release decision

**NO-GO**. Specialized amendment scope, full authenticated positive mutations, worker integration, device workflows and production catalog parity remain open. The raw fulfillment exposure was addressed locally. No production exposure was newly confirmed in this phase. Preserve the candidate for review. Matthew should resolve the #39 and automatic billing scope questions and supply the prior sanitized catalog. Complete the remaining local integration checks before requesting Phase 3 approval. Muse production QA and Matthew's final acceptance remain separate gates.
