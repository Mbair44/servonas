# Bug #8 booking tax release review

## Root causes and production evidence

- Public checkout commit `d65009a9` (September 28, 2026, 14:49 Arizona) made an automatic tax exception advisory. The handler called the booking tax engine again with tax disabled, stored `taxCalculationStatus = 'automatic_failed'` and accepted the zero-tax quote for payment. That commit is an ancestor of the November 16 GitHub production deployment. The code dates the defect. The first affected production booking and Stripe error that triggered the current report require booking evidence.
- Assisted web commit `0d4c37e0` (September 29, 2026, 15:23 Arizona) introduced a staff-entered tax initialized to zero. The legacy RPC stored that field and had no canonical booking tax snapshot. The November add-on RPC wrote zero tax on staff add-on lines even if the overall manual amount included add-on tax.
- Mobile preview already invoked the canonical engine. It used catalog daily rates and a placeholder jurisdiction without a verified delivery address. It did not resolve inherited Stripe product codes or preserve selected-item promotion eligibility when calculating tax. V2 migration `20261202000100` required exclusive tax arithmetic even for inclusive quotes, and omitted item tax snapshots. There is no evidence that V2 introduced the other channels' defects.
- The latest Ready production deployment inspected was `dpl_5XqT488rhsfUZCqrDGibFW5uujoT`. Its metadata did not expose a source revision. The production environment export did not expose a usable database credential, so tenant settings, provider errors and actual production impact remain unverified.

## Impact audit

Run [booking-tax-impact-read-only.sql](../scripts/sql/booking-tax-impact-read-only.sql) with a production read-only connection. It shows the first observation, counts by finding and payment state, recorded tax, and creation-time expected tax when supported by contemporaneous evidence. A confirmation from a failed automatic calculation needs the original location, tax classification, account and registration history. A missing snapshot is an investigation candidate. A mismatch may also be a later authorized change. Compare against booking change history before attributing a mismatch to Bug #8. Current tax configuration appears in a separate result and must not be applied retroactively. No remediation SQL is included.

## Deployment requirements

1. Confirm the deployed revision and Supabase migration ledger. Verify the installed legacy assisted add-on function and zero-total repair `20261106000300` and `20261118000200`, tax snapshot columns and protection `20260928000300`, V2 function and tenant guard `20261202000100` and `20261202000200`, allowance retry `20261202000300`, and V2 stock guard `20261202000400`. Verify the approved Bug #11 and Bug #9A changes on the target branch and database.
2. After separate approval, apply only `20261203000600_authoritative_assisted_rental_tax.sql` to a staging database at the deployed schema revision. The migration updates both existing service-role RPCs and reloads the PostgREST schema. Confirm both signatures and grants before deploying the web/API build. Do not use a blanket migration push from the current workspace, which also contains unrelated pending migrations.
3. Verify current tenant tax settings and Stripe Tax readiness for automatic tenants, including registered jurisdictions, tax codes, and complete delivery addresses. Test all three real channel entry points against a disposable tenant using the production-shaped staging deployment and Stripe test credentials. Include draft and sent invoices, unpaid and paid deposits, balance collection, and retry after tax and persistence failures. The patch changes server code only, so no mobile binary is required for its API behavior.
4. Production is **NO-GO** until the production failure cohort and account/configuration issue are confirmed and invoice handoff is verified. Generic staff invoice creation still calculates from mutable invoice inputs and live tax settings. Existing post-booking edits, including the staff delivery override that replaces booking tax with delivery-only tax, need their own snapshot-aware reconciliation. The booking-creation patch does not change historical totals or implement repricing.

## Bug #9B

The canonical calculator can price a newly proposed line set at the tenant's configured tax rules, including discounts, tax codes, delivery, exemptions, inclusive tax and tax provider failures. That covers the calculation dependency for new quotes. Bug #9B still needs an accepted replacement snapshot, atomic versioned persistence, and a payment/invoice reconciliation contract. The immutable creation snapshots and Bug #9A agreed-price reschedule remain in place.

## Local validation

The isolated commit passed 72 focused Node tests covering booking tax arithmetic, public checkout handler behavior, mobile quote contracts, promotion eligibility, and Bugs #11 and #9A. Native PostgreSQL 16 passed the assisted transaction harness and five tax assertions across both RPCs. The web and mobile TypeScript checks passed. Three checkout UI and completion-billing source assertions also failed on the unchanged parent commit.
