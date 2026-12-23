# Legacy Manage Booking links

## Root cause

The job page could only reopen a token recovered from a prior SMS and validated against its hash. Confirmed bookings offered a balance text workflow requiring SMS consent, not a standalone link. The existing generation action revoked active tokens even for copy. Hashes cannot be converted back into URLs. The customer card update endpoint also required a future scheduled charge.

## Implementation

- Job detail: generate, copy and open a link for eligible bookings; explicit rotation and revocation are available after generation.
- Staff action: workspace authorization and a business scoped booking lookup precede issuance. The existing random, hashed token format and portal are reused. Additional tokens use the existing payment request token category and its multiple active token index. No new migration is included; verify the existing index migration is deployed before release.
- Portal and setup endpoints: show the balance and allow Stripe SetupIntent card collection for eligible bookings even when no future charge is scheduled. Confirmation verifies the Stripe account, customer, intent metadata and card ownership before saving.
- Payment safety: customer collection and completed job billing stop when the operation ledger reports an unresolved operation or cannot be checked. Card setup does not create a charge. Existing mixed booking restrictions remain in force.

## Suggested Jira ticket

P1: Generate secure Manage Booking links for legacy bookings. Acceptance: authorized workspace managers can issue and copy links without SMS; existing links survive ordinary generation; expired/revoked links fail; tenant and staff boundaries hold; card setup makes no charge; quarantined operations prevent collection until finance reconciliation. Attach local test results and record the CSB acceptance check after release.

## Release and acceptance

1. The merge uses the [hold-legacy-manage-release] marker to skip its Vercel build. Obtain owner approval before deploying the merged revision. Review the isolated change against the current workspace changes and confirm the existing multi token index and operation ledger are deployed.
2. Run the targeted tests and TypeScript check. Validate with a sandbox booking and Stripe test mode, including repeated generation, revocation, card setup and a quarantined operation.
3. After approved release, an authorized CSB owner opens job 95, confirms booking 58 and generates the link. Open it privately and verify the business, booking number, customer and $46.25 outstanding balance. Do not initiate payment or send the link.
4. Platform finance investigates the quarantined operation against Stripe evidence using the existing reconciliation workflow. Permit a new collection only after safe resolution and confirmation of the remaining balance. Share the verified URL privately with the owner only after validation.
5. Monitor token resolution and payment reconciliation errors. Roll back application changes if needed; revoke exposed links through the existing staff action after restoring a compatible version. No production changes were made during local work.

## Acceptance status

Local tests use synthetic records and a query double. Production booking 58 and its URL have not been verified; issuing a production token changes production data and requires the owner's approval.
