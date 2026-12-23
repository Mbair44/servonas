# Jira #136 Release A web candidate

## Recommendation

**NO-GO for production today.** The local web editor supports pre-dispatch standalone additions, removals, quantity changes and replacements in one amendment. The live Stripe Tax calculation remains unverified. Production deployment, migrations and customer amendments require separate authorization.

The candidate descends from `b368f5c15a8729bca56eecbc44fed08e20b5ae7c` and preserves the Phase 3C ancestry. No production writes, charges, refunds, notifications, pushes or deployments were performed.

## Scope and safeguards

- Owner/admin access, tenant gates, server quotes, historical price preservation, explicitly authorized extension of the historical percentage discount, inventory resource locks, revision checks, payment locks, acceptance evidence and idempotent commit.
- Legacy package bookings and standalone bookings can be edited. Package contents stay protected. Separate priced lines must have unambiguous historical tax and allocation evidence. Replacements use a single transaction.
- Partial taxable reductions re-quote the remaining line through the canonical calculator and connected Stripe provider. Full removals use the saved tax allocation. Provider failures or increased tax on a reduction fail closed.
- A single reconciled unpaid draft invoice can be updated. Issued/paid or ambiguous invoices, overpayments, recognized tax lifecycle changes, promotions/setup changes, powered equipment changes, mixed package v2 and post-dispatch work require separate review. No automated refund or charge is initiated.
- Scheduled collection authorization is cleared on commit, with historical evidence retained. Existing Manage Booking tokens are not rotated by amendments.

## Live tax verification and owner action

The local verifier found all three required variables absent and did not contact Stripe. No Stripe error was returned. The existing production checkout uses `bookingTaxProvider`, which creates a Tax Calculation with `STRIPE_SECRET_KEY` in the connected account context and reads its line items. Vercel Secrets are write-only after saving.

1. An authorized operator should use the organization's secret manager to inject `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` into a trusted server shell. Use the approved production project and the platform key authorized for the connected account `acct_1U1bNhF1apbWeAN2`. If issuing a restricted live key, enable Tax Calculation creation and line-item reads for connected accounts. Do not replace the checkout key or expose any secret in chat, logs or source.
2. From this candidate run `node --experimental-transform-types scripts/verify-jira136-live-tax.ts --authorize-live-tax-calculation` using Node 24. The script checks the production endpoint, booking and connected account. It creates a non-charging tax calculation only.
3. Record the sanitized result and reconcile it with the preview. If Stripe rejects it, use its request ID in Stripe Workbench to check key permissions, Connect context and Tax settings. Never disable tax validation.

Official guidance: [Stripe keys](https://docs.stripe.com/keys), [Vercel secrets](https://vercel.com/docs/environment-variables/sensitive-environment-variables).

## Booking #182 / job #154

The approved change is two to three tables and sixteen to twenty chairs. Historical total $41.70, payment $20.85, additional equipment $20.00 and approved discount $6.00. The estimated $1.16 additional tax, $56.86 total and $36.01 outstanding are **unverified** until the live calculation succeeds. No production amendment was executed.

The editor clears automatic collection authorization without changing existing Manage Booking tokens. If the customer still has a valid link, they can use the existing manual payment flow. If the token has expired or cannot be recovered, an authorized owner can separately approve the existing payment-request workflow. Its additional-token helper preserves existing valid links. Do not send a request or collect payment without authorization. Renewing automatic collection requires fresh customer authorization through the existing flow.

## Local validation

- PostgreSQL 17 clean replay of the full migration chain and native schema regression suite passed with local Supabase compatibility stubs.
- Separate disposable-clone tests passed for original standalone taxable removal, taxable partial removal with draft invoice, and atomic taxable replacement with draft invoice. These use synthetic tax evidence, not live Stripe.
- Synthetic Chrome editor checks passed at desktop and mobile widths with mocked API responses.
- Focused financial/inventory tests produced 58 passes and 17 failures. The same 17 failures reproduced on clean main, including the checkout test harness's missing `@/lib/website-builder/booking-server` mock and extensionless module resolution in the amendment quote test.
- Typecheck produced the same 88 diagnostic lines as clean main, with zero new or removed diagnostics. Local dependencies are incomplete, so repeat with a clean install before release.
- See [acceptance matrix](jira-136-release-a-acceptance.md) for coverage and limitations.

## Controlled release

After live tax verification and owner authorization, apply the pending migrations in order, including the Phase 3B migration, the web editor migration and the standalone support migration. Preserve earlier migration files. Keep feature gates off while deploying the reviewed application. Enable `JIRA136_PACKAGE_PREVIEW_ENABLED`, `JIRA136_PACKAGE_COMMIT_ENABLED`, `JIRA136_WEB_EDITOR_ENABLED` and scope `JIRA136_PACKAGE_BUSINESS_ID` to the approved tenant. Avoid wildcard scope during initial rollout.

Verify authorized web access and role denial in the target environment. For #182, obtain a fresh server preview and factual customer acceptance before confirming. Reconcile booking totals, invoice if present, inventory, manifests, payment ledger and audit. If a problem occurs, disable gates, preserve evidence and use a reviewed forward repair. Do not undo payments or delete audit history. Application rollback can leave additive database functions in place.
