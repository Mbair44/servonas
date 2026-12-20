# P0 rental deposit release

Owner approval is required before any production action. This runbook does not authorize a pause, migration, deployment, payment or message.

## Matthew's read-only Stripe check

1. Open the Stripe Dashboard in live mode. In Connect → Accounts, search for Copper State Bounce and confirm connected account `acct_1U1bNhF1apbWeAN2` against the current database account mapping.
2. Open the connected account's Dashboard or its payment activity. Search the stored Checkout Session and Payment Intent identifiers from the booking record. Confirm booking UUID `177e60a6-8af3-4269-a853-2d311ca4309b` and job UUID `6079d99d-1f7e-429f-b4eb-635c9a04fbe4` in metadata where present.
3. Review all matching Checkout Sessions and Payment Intents, including older sessions and retries. Record IDs, account, status, payment status, expiration, amount, currency, linked intent and application fee. Review associated charges and any processing or authorized payments. Check the $105.60 deposit against the current booking ledger.
4. An open, unpaid, unexpired session may still be collectible. More than one collectible session, a succeeded or processing payment not reflected in the ledger, or an unexplained fee is a stop condition. Do not expire or modify anything. Escalate to the payment owner.
5. Dashboard search may not enumerate legacy sessions without metadata. If complete enumeration cannot be established in the connected account, request an authorized read-only account export or Stripe support review and keep the release on hold. Share only IDs and status with the release owner. Never share secret keys or customer payment details.

## Coordinated writer transition

1. Obtain owner approval and identify all production entry points and deployed versions. Record the current deployment SHA, schema state, outstanding attempts, reconciliation blockers and pending revocations. Confirm the Stripe check above.
2. At the trusted gateway, temporarily deny affected writer requests. Cover POSTs to `/app/<slug>/jobs/<jobId>` and `/app/<slug>/assisted-booking` for the deployed `sendRentalDepositPaymentRequest` and `createEmergencyAssistedBooking` actions, including mobile callers. Match deployed Next-Action IDs where supported. Cover deposit creation through `POST /api/checkout` and `POST /api/manage-booking/<token>/pay`. Restrict to affected tenants only when tenant identity is trusted. Server action identifiers must come from the deployed build. If selective blocking cannot be verified, obtain approval for a broader temporary hold or postpone. Keep Stripe webhooks and the existing reconciliation cron running. Inspect background jobs for other writers and hold only those that can create affected sessions.
3. Verify blocked requests cannot create sessions, including old deployment URLs. Drain in-flight requests and inspect Stripe and the ledger for ambiguous outcomes. Wait for the maximum request lifetime and confirm no new attempts are appearing. Existing Stripe links remain independently payable, so continue monitoring webhooks.
4. After approval, run the reviewed migration in the Supabase SQL Editor. Run `scripts/verify-rental-deposit-safety.sql` as a database owner and require all checks to pass. Review pending revocations and confirm the old application remains compatible. Record the migration in the team's migration history using the approved process.
5. Deploy the owner-approved candidate while the hold remains in place. Verify deployed SHA and that no old writers remain. Observe successful platform-fee reconciliation, revocation claim/retry behavior and webhook processing. Check the queue for persistent errors and verify no duplicate collectible sessions, allocations or fees. Avoid live test payments or messages.
6. Resume writers only after owner sign-off. Monitor reconciliation and payment errors through subsequent cron cycles.

## Rollback

Keep the writer hold and webhooks active. Stop rollout on failed verification or unexpected financial state. Preserve the additive schema and audit records. Roll back application code only after confirming the prior version can safely handle attempts created by the new writer. If that cannot be established, keep writers paused and use a reviewed forward fix. Recheck Stripe, ledger and fee state before resuming. Never reverse financial records or expire sessions automatically as part of rollback.
