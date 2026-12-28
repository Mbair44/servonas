# Final correction readiness

## Release boundary

The authorization, notification, operational indicator, payment history and reconciliation corrections use existing amendment contracts. Advanced package editing, replacement and complete amendment history remain open for #136. Keep the existing contracts and security guards intact when continuing that work separately. No change to canonical pricing or historical financial records.

## Acceptance disposition

| Ticket | Evidence and remaining acceptance |
| --- | --- |
| #127 | Billing and invoice visibility gated; financial notifications filtered against current permissions; operational indicators use the authenticated RPC. Verify permission grant/revocation, assigned collection, direct API and tenant isolation with synthetic fixtures and Muse. |
| #136 | Item name fallback and proposal wording corrected. Existing safe removal and inventory restrictions remain. Replacement, package editing, detailed history, committed amendments and device acceptance remain open. |
| #183 | Historical failed attempts and uncertain operations displayed separately. Failed-payment push preference defaults on and checks current recipient eligibility. Verify recovered history, notification delivery, consent and deduplication using controlled scenarios. |
| Reconciliation | Pending checkout deposits excluded from collectible balances. Read-only review identified $70 and $25 deposits behind the reported $95. Status filters now scope summary and rows. |

## Release sequence

After review and separate production approval, apply `20261227140000_acceptance_financial_notification_scope.sql` then `20261227141000_failed_payment_push_preference.sql`. Verify policies, function grants, preference default and schema cache before deploying the approved application commit. Existing application remains compatible with the additive preference column and restrictive notification policy. Roll back application if needed while retaining security restrictions and audit evidence. Review forward fixes for database issues. No native OTA is required for these web changes. No maintenance window is expected for these short additive changes, subject to lock monitoring.

Keep all tickets open for independent acceptance. No production action is authorized by this document.
