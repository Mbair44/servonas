# Phase 3G.4B — Transparent payment pricing

## Architecture and verification
- Checkout, invoice and rental payment code creates direct charges using the connected account request context. Eligible amounts are reserved in the existing platform fee ledger and passed as `application_fee_amount`. The application fee transfers to the platform on successful payment.
- New accounts use Stripe's legacy v1 Express type without overriding controller fees. Stripe documents `application_express` processing fees as charged to the connected account. `account` and `application_custom` also charge processing fees to the connected account; `application` bills the platform. The transaction view retrieves the account controller and reports the payer when known. Existing accounts can differ. No live account configuration was read or changed.
- Stripe's published US Connect pricing distinguishes Stripe-managed pricing from platform-managed pricing. The latter lists monthly active account and payout charges. Actual platform costs depend on configuration and agreement. Check the Stripe platform dashboard and contract before release. No processing rate is hardcoded in customer UI. The $3 example is a hypothetical dollar amount.
- The existing collection gate in `platformFeeEngine.ts` is test-mode only. This candidate leaves it unchanged. The interface reports when collection is disabled or cannot be verified. No live fees are activated.
- Stripe refunds and disputes affect connected balances. Stripe processing fees may not be returned. Application fee refunds and dispute adjustments use the existing reconciliation and immutable fee ledger. The existing cycle counter tracks captured and reserved fees without restoring cap capacity on refunds. A charge's original balance net is not a bank payout.
- Subscription billing is separate. Starter remains $0 with 10 manual bookings per cycle, Growth $50/month, Scale $150/month. The 3% eligible online fee and $99 cycle cap remain unchanged. Offline cash and check payments have no Servonas transaction fee.

## References
- https://docs.stripe.com/connect/charges
- https://docs.stripe.com/connect/direct-charges-fee-payer-behavior
- https://stripe.com/connect/pricing
- https://stripe.com/pricing
- https://docs.stripe.com/connect/direct-charges

## Implementation
The payment setup screen presents the disclosure and examples before a server-checked acknowledgement. Owners and admins can view current cycle capacity and recent payment details. Selected transactions are checked against the tenant's connected account and retrieved read-only from Stripe. Missing fee evidence is marked unavailable. Recorded platform adjustments come from the existing ledger. Balance availability is shown separately from bank payout status, which cannot be reliably linked to a single charge.

No database migration or new financial ledger is required. No fee eligibility, payment flow, refund policy, tax setting, account type or subscription pricing changes.

## Acceptance limits
Tests use mocked Stripe responses and local visual fixtures. No real accounts, payments, subscriptions or payouts were created. Real account controller configuration, contractual rates, fee payer, fee reporting and payout behavior require authorized provider verification in Phase 3G.7. Native PostgreSQL concurrency remains a Phase 3G.7 gate. Screenshots show local Servonas screens, including the resume action. Stripe-hosted screens are outside the fixture.
