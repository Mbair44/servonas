# P0 package checkout incident

Status remains open pending owner approval, deployment and independent production verification by Muse.

## Root cause

Production Vercel logs show `accept_mixed_checkout_quote` rejecting the accepted quote with SQLSTATE 22023 and “Accepted checkout amounts do not reconcile.” The public route maps this to the final-price verification message. The quote and identity checks completed before the rejection. Stripe session creation was not reached.

The application change in #1217 excludes tax from percentage deposits. The production SQL function still requires a proportional tax share. For the reported Gilbert package, the canonical amounts are 9,000 cents subtotal, 747 tax, zero delivery, 9,747 total, 4,500 deposit and 5,247 balance. The application sends zero eligible tax and 4,500 eligible charge cents. The old SQL expects 345 tax and 4,155 charge cents. The package is priced once; the components allocate its taxable revenue.

The migration changes only the two allocation comparisons. Full payment still includes all tax. Existing tenant, account, total, line, reservation, idempotency and Stripe checks remain in place. The migration stops if the function contract is unexpected and safely accepts an already-updated function.

## Timeline and impact

Vercel lists the #1217 production deployment on December 21 at 23:01 UTC. The earliest matching error found in the retained queried logs is December 22 at 16:03 UTC. Matching errors continued through December 24 at 16:06 UTC. The incident remains active. The deployment is the earliest identified likely introduction, with roughly 41 hours elapsed at investigation time.

Three production log windows covering December 21 23:01 through December 24 16:12 UTC returned eight matching rejection records, all for Copper State Bounce. Log retention and sampling may limit this count. The issue can affect standalone packages and mixed carts using the same RPC when a taxable percentage deposit has a nonzero proportional tax share. Standalone rentals use a separate path. Add-ons within package or mixed carts share the same allocation check. Full payment, invoice later and zero-tax quotes do not have this particular mismatch.

The cross-tenant funnel query found seven attributed sessions with a payment click in that period, all at Copper State Bounce. Three had no recorded payment start or completion. These are potential recovery candidates, not confirmed lost customers. Retries, test activity, incomplete tracking and later bookings may affect the count. Reconcile against existing bookings and payment records before any outreach. No customers were contacted.

## Validation and release

Targeted HTTP and financial tests cover the January 2 reproduction, representative February Saturdays, package components, discounts, delivery, tax, setup, mixed carts, add-ons and payment modes. The native PostgreSQL harness exercises the upgraded function, repeat application, rejection of incorrect allocation, booking replay and full payment. The Stripe adapter test uses a stub to verify 4,500 and 9,747 cent amounts and one session creation on replay. Mobile and desktop browser tests use a local checkout fixture.

The owner must review the migration and apply the database correction through the approved production migration process before declaring readiness. The earlier December 21 migration exists in Git but is absent from the production migration history. Review the migration ledger and deployment procedure before applying migrations, including whether the earlier migration needs reconciliation. No production changes, charges or customer communications were made. Muse must independently verify production checkout before this incident is marked resolved.
