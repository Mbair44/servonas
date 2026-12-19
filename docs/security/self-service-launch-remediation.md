# Self-service launch remediation

## Provisioning boundaries

- `/setup` calls `provision_customer_onboarding`. The verified Auth identity, rollout row lock and per-user advisory lock protect creation. The transaction creates the business, owner membership, onboarding state, Starter entitlement and audit events. A supplied workspace slug is validated and applied only to a newly created business.
- Legacy `/onboarding` guided forms redirect to setup. The old guided and base RPCs are no longer client executable. Direct business inserts are revoked from client roles.
- Website-first acquisition uses the existing engine through a verified, rollout-gated wrapper. New anonymous allocation is disabled because it creates a business before verification. Existing anonymous drafts can still be previewed and claimed using the existing secure flow while rollout is enabled. Claim completion and Starter assignment are atomic.
- Platform administration and owner activation use their existing audited RPCs. Existing workspace opt-in keeps its current entitlement and settings.
- The workspace URL and platform subdomain reservation remain independent. The latter is still reserved by the website launch workflow.

## Billing and access

Billing recognizes an active self-service Starter entitlement without enabling pricing or fee rollout. Manual usage is shown for the current billing cycle. The existing staff allowance RPC serializes on the business row and public checkout does not claim manual slots. No subscription is created.

The reported dashboard banner could not be explained by the stored active Pilot record and owner membership. The current evaluator accepts active Pilot and Starter records. No authorization bypass or speculative banner change was made. Verify the affected owner's authenticated session and application logs after an authorized repair.

## Release prerequisites

1. Keep the rollout paused. Verify the migration prerequisites and the actual deployed function signatures against the target database.
2. Run the native harness on a disposable PostgreSQL instance and rehearse the complete migration against disposable Supabase. The embedded fixture is deliberately incomplete and does not prove concurrency or full schema compatibility.
3. Review and separately approve the migration and matching application release. Apply the additive migration while paused, deploy the matching application, verify effective grants and test existing websites and checkout before any controlled unpause.
4. Check both staff booking entry points, a public booking, verified signup and paused direct RPC rejection using disposable tenants. Confirm owner activation and existing workspace opt-in remain functional.
5. `scripts/prepare-starter-acceptance-remediation.sql` is a separate, default-rollback operator script. Supply the verified business ID, owner email, operator and approval reason as psql variables. Review its guarded assertions and audit records. A separate authorization and explicit commit in a reviewed execution copy are required. It does not opt the workspace into setup or create a subscription.

The native harness uses a disposable Unix-socket cluster and targeted prerequisite fixtures. It is not a full production-equivalent Supabase migration rehearsal.
