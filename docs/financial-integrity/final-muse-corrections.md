# Final Muse corrections

## Acceptance matrix — #127

| Scenario | Candidate disposition | Remaining acceptance |
| --- | --- | --- |
| Restricted Billing, Members and help navigation | Permission-gated menu and workspace help | Verify owner, manager and employee navigation and direct routes |
| Restricted financial notifications and controls | Server filtering and permission-gated controls | Verify revocation in an existing session and authorized owner visibility |
| Paid, partial, unpaid, uncertain and zero-dollar indicators | Shared evidence projection with booking-only ledger fallback | Verify list and detail across roles using synthetic evidence |
| Manager financial access | Existing Team employee control, default off | Synthetic grant and revoke, including existing session |
| Independent cash/check permission | Separate employee control | Synthetic assigned collection, unauthorized denial and cross-tenant denial |

## Acceptance matrix — #183

| Scenario | Candidate disposition | Remaining acceptance |
| --- | --- | --- |
| Receivables and completed jobs | Authorized tenant-scoped reads and completed-balance filter | Verify against scoped financial evidence |
| Successful-payment preferences | Hidden for restricted roles | Verify server authorization and existing preference preservation |
| Failure history and quarantines | Preserve passing incident classification and quarantine exclusion | Verify recovered history and no collectible quarantine debt |
| Job #95 | Preserve paid ledger and historical recovery | Read-only confirmation without a recovery link or charge |
| Notifications and recovery | Existing consent, recipient authorization and deduplication retained | Synthetic opt-out, recipient revocation and duplicate-event checks |

## Jira #127

- Account menu now loads current workspace permissions before showing Members or Billing. Workspace help filters restricted destinations. Payment notification filters and preferences require financial access. Server actions retain authorization checks.
- Operational projection reconciles booking-only jobs against successful ledger entries and retains assignment and collection restrictions. Job #95 has $92.50 paid with zero due. Job #164 has $102.50 paid and $119.52 remaining with a scheduled collection. Authorization is not payment.
- Owners and administrators can find manager financial access on Team → employee → Financial management and independent cash/check access under Cash/check collection permission. Both are disabled by default.

## Jira #183

- Receivables uses tenant-scoped server reads after financial authorization. Column grants intentionally restrict direct client access to booking balances and payment method types. Query failures show an unavailable message and disable actions.
- Restricted users do not see successful payment push preferences. Existing incident history, quarantines, recovery and consent rules remain unchanged.
- Pending deposits are shown separately from collectible balances. Copper State Bounce booking and website booking flags are enabled and the public slug matches. The public settings lookup caches successful responses for 300 seconds; the reported disabled screen cannot be attributed conclusively without the exact URL and request evidence.

## Controlled acceptance

Use synthetic accounts and payment fixtures. Verify manager default off, grant and revoke in an existing session, independent assigned cash/check access, cross-tenant denial and direct API restrictions. Verify authorized notification recipients, opt-out and marketing SMS consent, repeated event deduplication, and recovered incidents without sending messages or charging customers. Preserve all previously passed Muse scenarios.

## Release

One migration is required, `20261228032308_acceptance_operational_payment_evidence.sql`. Apply only after owner approval, then verify function grants and synthetic states before deploying the approved SHA. The function remains restricted to authenticated callers with internal tenant and assignment checks. Roll back application if needed and restore the previous function through a reviewed forward migration. No native update or maintenance window is expected. Keep both tickets open for Muse acceptance. Advanced #136 work remains separate.
