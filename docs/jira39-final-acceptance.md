# Jira #39 final production acceptance

Run only after Matthew reviews and executes the **additive** SQL package, its postflight passes, the application is deployed, and the three Release 2 financial gates remain disabled. The original eight migrations are already installed and must not be rerun. Do not create a real reservation, initiate a payment, issue a refund, contact a customer, or activate a feature gate during this acceptance pass.

## Muse acceptance prompt

Use a test business and disposable booking data approved by Matthew for staff workflows. Record device, browser, timestamp with timezone, screenshots for failures, HTTP status/error code, and expected versus observed amounts. On Copper State Bounce, verify on desktop and mobile Safari where available:

1. Seating for 24 without setup reaches authoritative final pricing: $90 rental, $45 deposit, $45 remaining before tax/delivery. Birthday Package without setup reaches $220/$110/$110. Direct inflatable checkout remains available. Unsupported mixed package/direct-rental carts cannot proceed.
2. Package setup remains unavailable online, with the temporary explanation. A restored saved setup selection blocks checkout, offers an explicit removal control, and requires refreshed pricing; it must never be silently removed. Package setup restoration and its four live pricing scenarios belong to Jira #8.
3. Preliminary payment text marks deposit, balance, and timing as pending final pricing. Final payment instructions agree with the authoritative quote and rental terms. Both checkout summaries agree. No price-change notice appears when the same cart/context/financial amount is unchanged; a real price change requires review.
4. Direct furniture setup remains available. Before tax/delivery: one table without setup $10/$5/$5; one table with setup $25/$5/$20; four tables with setup $55/$20/$35; four tables plus 24 chairs with setup $124/$50/$74. Confirm the minimum applies once and setup does not increase the rental deposit.
5. As authorized staff, preview a package booking with eligible per-product setup on web and mobile. Verify optional unchecked defaults, ineligible inflatable exclusion, itemized units/rates, one minimum, authoritative subtotal/deposit/balance, tenant isolation, and employee authorization. Do not submit a live booking or payment request.
6. From an existing test booking/job, find setup amendment preview and proposal. Preview add, remove, partial removal, full removal, minimum recalculation, and financial consequences. Save a noncommitting proposal only with Matthew-approved disposable data. Verify revision and snapshot evidence, customer acceptance requirements, and employee fulfillment preview. Unauthorized staff and another tenant must be denied.
7. With all three gates disabled, confirm commit, refund execution, and dispatch are rejected. Verify existing scheduled payment collection still follows its configured policy. Do not test provider execution with live funds.

## Separate controlled activation

Matthew must separately authorize gate changes and a disposable financial acceptance environment. Before activation, Linux PostgreSQL CI must pass exact-bundle execution, both additive RPC behavioral suites, inventory contention, idempotency, rollback, tenant authorization, amendment lifecycle, financial locking, refund eligibility/claim recovery, and employee instructions. Controlled tests must cover $24 setup reduction with $24 unpaid (balance -$24, refund $0), with $10 unpaid (balance -$10, refund at most $14), and fully paid (refund at most $24), subject to actual provider eligibility and prior refunds. An initiated refund is not a successful refund; reconcile unknown outcomes using the durable intent/outbox. Recheck zero unexpected skips and the official 11-failure baseline before considering activation.

Matthew performs physical-device checks, executes production SQL, approves any financial activation, merges the PR, and closes the ticket. Jira #8 owns the package setup Stripe Tax rejection and removal of the temporary restriction. An unrelated Castle multi-day defect, if reproduced, is tracked separately.
