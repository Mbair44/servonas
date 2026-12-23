# Jira #136 Release A web candidate

## Status

**NO-GO for the complete Release A production rollout.** The editor and the narrow amendment paths are implemented locally. The remaining coverage gaps and live tax verification below prevent full acceptance. Jira #136 stays open.

The candidate descends from preserved Phase 3C commit `d1a453c309cc5eb214311bf1dfcb18537fb6d90d`. No production changes or deployments were made.

## Implemented

- Job details expose Edit Rental Items to authorized owners and administrators for confirmed, scheduled legacy package bookings. The responsive dialog supports search, category filtering, quantity controls, availability estimates, server preview, discount authorization, customer acceptance, confirmation, and amendment history.
- Additions use the Phase 3B canonical preview, pricing, Stripe Tax provider, reservation checks, proposal and transactional commit. Existing package pricing and payments remain intact. Additional quantities use current date pricing and the explicitly authorized historical discount rate.
- A new service-only migration adds removal proposals and atomic commits for independently priced, non-taxable standalone lines created by the existing amendment service. It verifies provenance, inventory, historical discounts, payment state, actor, revision and acceptance. It preserves package contents and payment history. It rejects overpayments and invoice-bearing removals.
- No automatic charges, refunds or notifications are initiated. Existing automatic collection authorization is cleared on commit and retained in audit evidence. Customer payment requires the existing manual flow. A previously expired Manage Booking link requires separately authorized regeneration.

## Release gaps

- Taxable removals, removal of original package contents or original standalone lines, mixed add/remove transactions, and invoice-bearing removals remain unsupported. Removal of an amount below the paid balance is blocked for financial review. The existing forward tax lifecycle does not automatically reconcile negative tax amendments. A safe solution must account for previously recognized tax and superseded, unrecognized calculations using the canonical tax lifecycle and invoice workflow.
- Standalone bookings without a legacy package, mixed package version 2, powered equipment, post-dispatch changes and complex invoice states remain outside this candidate. The editor must not be represented as full booking coverage.
- Live Stripe Tax for #182 remains unverified. The existing production secret could not be supplied to the local verifier in Phase 3C. No Stripe API call was made in this checkpoint. Run the canonical verifier in an authorized trusted runtime with securely injected production secrets as documented in the Phase 3C runbook. Never export the key to chat or source control.

## Copper State Bounce acceptance

Booking #182 / job #154 is the approved initial scenario. The proposed additions are one table and four chairs, bringing quantities to three and twenty. Historical total $41.70, additional gross $20.00, approved discount $6.00 and existing payment $20.85. The historical-rate estimate is $1.16 additional tax, $56.86 revised total and $36.01 outstanding. These last three values require a fresh live canonical Stripe Tax calculation. Do not treat them as authoritative.

## Local evidence

- Native PostgreSQL 17 full repository migration replay passed. The full-schema suite checks additions, draft invoice reconciliation, payment/checkout locks, simultaneous replay and preservation of payments and links.
- New removal fixture checks full and partial reductions, inventory and financial reconciliation, revoked roles, public RPC grants, stale revisions, active checkout, rollback and idempotent replay. All test data is synthetic.
- Eight focused planner and gate tests passed with Node 24.
- Headless Chrome synthetic interaction tests passed at 1280×900 and 390×844 requested window sizes. The harness uses the actual editor component with mocked API responses. It does not prove authenticated end-to-end production behavior.
- Typecheck exits 2 with 88 pre-existing diagnostics in the local incomplete dependency installation. No diagnostics were added in changed files. A clean full dependency install and CI validation remain required.

## Controlled release

1. Complete the outstanding scope and live tax verification. Obtain owner approval before deployment or production migration.
2. Apply migrations in order, including `20261223040236_package_preserving_rental_amendment.sql` and `20261223124440_jira136_web_rental_editor.sql` only if not already applied. Verify service-role-only RPC grants and the migration history. Keep gates off during deployment.
3. Deploy the reviewed application. Enable `JIRA136_PACKAGE_PREVIEW_ENABLED`, `JIRA136_PACKAGE_COMMIT_ENABLED` and `JIRA136_WEB_EDITOR_ENABLED` only for the approved window and set `JIRA136_PACKAGE_BUSINESS_ID` to the approved tenant. The explicit value `*` permits all tenants and requires separate rollout approval.
4. Validate the actual authenticated desktop and mobile flows against an approved test environment. Recheck inventory, tax, ledger and scheduled collection state. Obtain separate authorization for the production booking amendment and factual customer acceptance.
5. After any authorized commit, reconcile booking, reservations, invoice, job, both manifests, audit and payment authorization. Disable gates if reconciliation fails. Preserve audit records and use an approved compensating workflow. Do not reverse payments or delete financial evidence.

Rollback the application with gates disabled. Keep additive database objects and financial history. Shared function changes require a separately reviewed forward migration if restoration is necessary.
