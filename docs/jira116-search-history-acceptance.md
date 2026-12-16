# Jira 116 search and history acceptance

## Read-only production findings

NRS Rentals has 47 invoice rows, 47 distinct invoice numbers and no soft-deleted rows at the time of inspection. The latest created invoice is INV-1044. Neither INV-1045 nor INV-1046 was found in the project, including deleted rows. The available invoice events contain no records for either number, and the last 24 hours of available logs contained no matching number text.

The directory displays 25 rows per page, with sorting and status filters. Its previous search ran before the visible page was sliced, but the initial fetch was capped at 1,000 rows. The observed 47-row dataset is below that cap. Search now loads every tenant-scoped page, resets status when starting a new search, and accepts invoice numbers with or without separators.

The available evidence does not establish that either missing invoice previously existed or was removed. Pagination and filtering can change which rows are visible while the total stays constant. External activity and hard deletion cannot be ruled out without an earlier snapshot or a relevant audit record. No production rows were changed.

INV-1030 has a succeeded $225 provider refund record and no linked refund review request. The previous review activity rendered review events only. The new activity list shows actual refund records alongside actual review events with distinct labels and recorded dates.

## Controlled validation

Node 24.22.3 passed 55 regression tests and the Next.js production build. The local browser harness uses simulated owner, admin and staff identities. It checks SSR hydration, desktop and mobile summaries, historical refund display, full and partial reviews, and nonzero tax allocation with both accepted deferred evidence and a recognized tax source. PostgreSQL tests exercise authorization, tax allocation after posting, deferred recognition, and #39 amendment review. Production authenticated browser acceptance remains outstanding.

No migration is required for this candidate. Financial execution remains disabled.

The search regression uses 1,200 synthetic invoices with a simulated 137-row API cap. It confirms that a present INV-1046 is found across pages. It cannot establish that INV-1046 exists in production.

## Changed files

- `app/app/[businessSlug]/financials/refunds/[bookingId]/page.tsx`
- `app/app/[businessSlug]/financials/refunds/actions.ts`
- `app/app/[businessSlug]/invoices/[invoiceId]/page.tsx`
- `app/app/[businessSlug]/invoices/page.tsx`
- `app/globals.css`
- `components/FinancialEvidenceSummary.tsx`
- `components/RefundActivityHistory.tsx`
- `docs/jira116-search-history-acceptance.md`
- `lib/financial/invoiceDirectory.ts`
- `lib/financial/refundActivity.ts`
- `lib/financial/refundReview.ts`
- `tests/browser/refundReview.browser.mjs`
- `tests/jira116DirectoryHistory.test.ts`
- `tests/refundReviewPostgres.test.ts`
