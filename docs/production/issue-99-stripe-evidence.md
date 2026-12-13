# Issue #99 historical Stripe fee evidence

The owner confirmed that Servonas had not begun collecting Stripe Connect application fees when the historical Copper State Bounce transactions were created. The live Stripe Dashboard shows no application fee for the $92.50 deposit charge:

- Charge: `ch_3UeiW9F1apbWeAN21XhqWuJi`
- Gross: 9,250 cents
- Stripe processing fee: 298 cents
- Servonas application fee: 0 cents; no application fee is displayed
- Net: 8,952 cents
- Refund: none reported

The reconciliation must treat the historical application fee as zero. It must not infer or backfill the theoretical 3% pricing fee, create a platform-fee ledger record, collect a retroactive fee, or modify the historical Stripe payment.

The canonical webhook and rental ledger path normalize an absent or null Stripe `application_fee_amount` to `0`, and compute net as gross minus processing fee minus platform fee. The Phase 2A assertions require `platform_fee_cents = 0` and `net_amount_cents = 8952` for the historical deposit.
