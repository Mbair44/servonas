# Jira #38 Phase 4B local release blocker remediation

P1. Candidate branch codex/jira38-delivery-remediation, based on d28bd19c79cb17d6caf3acb0769ea12c77cc6177. The containing commit is the review candidate. Formal production acceptance remains 0/20. Jira #186 is excluded.

## Changes

The HTTP fixture now invokes the real address verifier with synthetic provider evidence and tests mismatched and unverified addresses. Browser tests exercise dependent field clearing, renewed consent and incomplete-address eligibility. Consent survives a refresh only when the terms key remains unchanged; address edits always clear it. The submission test harness now supplies current quote and consent state.

The rule editor and management actions were reconciled from the concurrent branch. See integration-report.md. Blank general overrides persist as null, explicit zero remains free, and mileage boundaries resolve before the general override. Individual and package checkout independently validate the destination and use the shared pricing resolver.

## Financial fixtures

The owner-approved $50 rental, 8.3% tax, non-taxable delivery and 50% pre-tax deposit scenarios produce Gilbert/Chandler $25 delivery, $4.15 tax, $79.15 total, $37.50 deposit and $41.65 balance. Mesa/Queen Creek produce $50 delivery, $4.15 tax, $104.15 total, $50 deposit and $54.15 balance. Synthetic authoritative quotes, signed acceptance, simulated Stripe amounts and disposable PostgreSQL booking RPC records are checked. Existing PR #1242 fixtures remain enabled.

## Validation

- Frozen lockfile dependency installation succeeded with scripts disabled.
- Targeted TypeScript tests: 161/161 passed, including HTTP, finance, save/edit/clear/reload and SQL review-script tests.
- Full TypeScript validation: passed with no diagnostics.
- Native PostgreSQL harness passed with rental recovery, mixed package reservation and mixed checkout payment enabled. It exercises PR #1242 RPC guards and the new financial records.
- Browser validation: 26/26 passed across desktop and mobile layouts using local Chrome and WebKit harnesses. WebKit emitted local access-control console messages during intercepted API requests; assertions passed.
- Three separate source-text assertions fail identically on the unchanged production baseline and candidate. The tests and their assertions remain unchanged. Both runs passed 7/10.
  - checkoutPriceReview: checkout presents the authoritative amount on a single payment action
  - rentalCheckoutAgreement: checkout presents an add-on-aware payment summary and snapshots tenant policies
  - rentalPaymentPolicy: checkout applies tenant payment policy before any reservation mutation and preserves recovery paths

## Database and release

No migration is required. The existing nullable override and JSONB zone fields suffice. Review csb-general-override-review-only.sql and configuration-release-and-rollback.md separately. The script ends in ROLLBACK and has been tested only against isolated synthetic PostgreSQL data. No production SQL was executed.

Deploy the application first only after authorization, verify all serving instances, then separately authorize the tenant correction. Invalidate the public cache or wait for expiry and verify fresh quotes. The existing general zero can still mask fees where no zone override applies until corrected. Stop rollout on discrepancies. Roll back application under approval and separately review any configuration rollback, which can reintroduce the defect. Preserve historical obligations and ledger entries.

## Decision

GO for PR creation after Matthew authorizes it, with the three baseline failures and integration decisions disclosed. NO-GO for production release pending separate authorization, configuration coordination and independent Muse production QA. No push, PR, merge, deployment, production write, payment or customer communication occurred. The authoritative register is acceptance-register.md. Local evidence is supplemental.
