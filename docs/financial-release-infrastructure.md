# Financial integrity release infrastructure

This PR adds a maintenance ingress reference, paid-rental webhook claim fencing, and durable cron drainage for #127, #136 and #183. The existing staged deployment remains the reference until an owner-approved replacement is verified.

## Deployment boundaries

The standalone page in ops/financial-integrity/maintenance.html has no application dependencies. The gateway can serve it independently and defaults to paused. A separately authorized existing TLS ingress and static host must be verified before routing traffic. No hosting, DNS, production configuration or maintenance activation is included in this PR. Direct-origin bypass, customer host routing, TLS/SNI and every checkout entry point require verification on the selected host. The optional return allowlist delegates authorization to the existing application and must remain empty until each operation's side effects are reviewed.

The paid-rental claim is restricted to service-role callers. Failed or processing events require an independently reviewed requeue, including provider and financial evidence and proof no prior handler remains active. The operator-only function records the evidence reference. Existing other webhook paths retain their own contracts. The offline reconciliation planner accepts only metadata and never contacts Stripe.

Cron routes claim work before running. Pause serializes with claims; unknown outcomes require independent review. Worker return does not prove provider settlement. Register and verify all external workers and old instances separately. The new control starts paused. After separately approved schema application, an operator must verify actual drainage, acknowledge the current generation for every registered worker and explicitly resume before relying on the new wrappers. Do not infer drainage from a zero count alone.

## Proposed migration order

After the existing seven P0 migrations, separately review and apply 20261226180000 (webhook claim and operator review), 20261226180100 (private worker control), then 20261226180200 (restricted RPCs and registration). These files are local migration proposals. No production SQL is authorized by this PR. Check schema, grants, RLS, trigger interactions and application compatibility before promotion. Preserve the existing collection holds and quarantines. Never roll back financial records to undo a deployment.

## Recovery and rollback

Keep the current deployment and maintenance ingress available. If a migration fails, stop at the committed boundary, inspect the migration history and catalog, and review a forward fix before proceeding. Do not drop live audit or claim records. If application verification fails, retain maintenance and the previous compatible deployment where possible, and reconcile outstanding claims and Stripe events before reopening. Failed or expired webhook claims require independent review before requeue. Stripe resend must target the original endpoint and account, with normal signature verification. Compare delivery logs, canonical events, and financial ledger before and after any approved replay.

## Validation

Run node --test ops/financial-integrity/*.test.mjs ops/financial-integrity/*.test.cjs, bash scripts/financial-integrity/test-workers.sh and bash scripts/rehearse-financial-integrity-local.sh with PostgreSQL 17. The worker tests exercise concurrent claims and permissions. The full chain tests synthetic financial workflows and webhook review. A production-equivalent sampled catalog rehearsal was also performed locally using prior read-only schema metadata. That sample does not prove all production privileges, constraints or triggers match. No production SQL or provider transactions are part of CI.

## Acceptance

Matthew reviews routing, release sequence and operational impact. Muse independently verifies authorization, tenant isolation, redaction, revision locking, collection holds, webhook duplicate handling, worker drainage and migration compatibility. Any production execution, routing change, promotion or reopening requires separate explicit authorization. Keep #1252 and #1246 unchanged and all Jira tickets open.
