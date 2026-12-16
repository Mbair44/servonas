# Jira 116 production acceptance

## Read-only investigation

Production database evidence was queried without modifying records or calling Stripe. Amounts below are USD.

| Invoice | Evidence | Finding |
| --- | --- | --- |
| INV-1044 | Two successful Stripe payments of $122.50, one linked only to the booking and one linked to the invoice/job. Invoice and booking each show $245 paid. | Invoice-only lookup omitted the booking payment. |
| INV-1043 | Two successful Stripe payments of $112.50 linked to the booking, with neither linked directly to the invoice. Invoice and booking each show $225 paid. | Invoice-only lookup omitted both payments. |
| INV-1030 | Payment rows total $675 gross and $225 refunded, yielding $450 net. An offline $225 entry carries a historical settlement reconciliation reference. Invoice cached gross is $900 and refunded is $225. Booking cached gross is $450 and refunded is $0. | Historical aggregate mismatch plus display of cached invoice totals. The ledger supports $450 net, but the cached totals require separate accounting review. |

The Stripe account and payment intent identifiers on the first two invoices were present in the tenant's database. No independent live Stripe verification was performed. The historical offline entry does not establish external settlement by itself.

## Changes

The invoice and refund review pages now load tenant-scoped invoice, booking and job associations together. They show gross, refunded, net and remaining refundable amounts and flag conflicting associations, duplicate Stripe identities and inconsistent totals. Refund requests are blocked when evidence disagrees. The database guard repeats evidence checks on request creation, approval and claim. The existing request function retains payment locking, idempotency, authorization, reservation and tax allocation checks.

The review form provides a maximum shortcut, amount validation, original tax evidence and line allocation, warnings, reason, review, confirmation, edit and cancel. Refund activity and statuses are surfaced in invoice and reconciliation views. The #8 tax lifecycle and #39 amendment intents remain the sources for allocation and explicit review. Provider execution remains disabled, including the legacy invoice action and amendment worker.

## Jira 99 and historical repair

The historical reconciliation resolver records evidence and resolves booking review state. It does not repair invoice aggregates. The existing resolver and reconciliation calculations were reviewed, and booking gross/refund handling was corrected in the reconciliation view. INV-1030 remains blocked pending an independently approved accounting investigation and any necessary repair. No production data repair is included.

## Migration and validation

Review and apply the forward migration `20261216162513_jira116_refund_evidence_guard.sql` through the normal approved database release process. It adds the evidence guard and revokes authenticated access to the legacy direct refund and reconciliation functions. Existing rows are unchanged. This candidate has not been applied to production.

Local Node 24 validation includes the refund evidence, #99 reconciliation, #8 tax, #39 paid amendment and refund review PostgreSQL tests, TypeScript checking and a Chrome desktop/mobile component harness. The browser harness simulates owner and staff access. Authenticated production desktop and staff acceptance remains unverified.
