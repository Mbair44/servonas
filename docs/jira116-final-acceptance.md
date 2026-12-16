# Jira 116 final acceptance candidate

## Findings and changes

- The invoice route lacked a loading boundary and the review form could render before hydration. Route loading states and a hydration gate now withhold controls until ready. Financial evidence is awaited by the server page.
- Offline void visibility checked only provider and status. The UI and server action now require reconciled evidence, an invoice association and no refund reservation. A database trigger enforces owner/admin authorization and evidence checks on voids and adjusts the associated booking. The existing void RPC updates the invoice.
- The review form now identifies full and partial refunds, shows original tax, proposed reversal and non-tax amounts, validates the reason and clears stale errors on edits. Missing tax lines prevent review.
- Invoice detail and directory use the same status calculation. Existing refund records and recorded review events appear in activity.
- Responsive styles allow controls and long text to wrap.

The loading diagnosis is based on code inspection and a local hydration harness. Production browser behavior was not independently reproduced. Historical events are displayed only when present.

## Validation

Node 24.22.3 ran 53 regression tests successfully, including PostgreSQL guard tests, #8 tax recognition, #39 paid amendments, refund concurrency and #127 authorization checks. TypeScript passed. A local Chrome harness passed SSR hydration and full/partial review at 1440px and 390px, including owner/admin and staff fixtures.

The browser harness uses simulated identities and tax evidence. Authenticated production acceptance remains unverified. The local Supabase advisor could not connect because the local stack was not running. PostgreSQL guard tests ran in PGlite.

## Migration

Review `20261216164615_jira116_void_evidence_guard.sql` before release. It adds a trigger for offline payment voids and changes no existing rows. Financial execution remains disabled. No production writes, refunds, push or deployment were performed.

## Changed files

- `app/app/[businessSlug]/financials/refunds/[bookingId]/loading.tsx`
- `app/app/[businessSlug]/financials/refunds/[bookingId]/page.tsx`
- `app/app/[businessSlug]/invoices/[invoiceId]/loading.tsx`
- `app/app/[businessSlug]/invoices/[invoiceId]/page.tsx`
- `app/app/[businessSlug]/invoices/actions.ts`
- `app/app/[businessSlug]/invoices/page.tsx`
- `app/globals.css`
- `components/RefundReviewForm.tsx`
- `docs/jira116-final-acceptance.md`
- `lib/financial/invoiceDisplayStatus.ts`
- `supabase/migrations/20261216164615_jira116_void_evidence_guard.sql`
- `tests/browser/refundReview.browser.mjs`
- `tests/jira116Acceptance.test.ts`
