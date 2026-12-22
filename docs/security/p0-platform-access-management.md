# P0 Phase C · Platform access management

## Scope and precedence

The existing Businesses administration pages now expose the customer directory, effective access, purchased plan, readiness, usage and audit history. Only an authenticated, verified entry in `admin_users` can administer access. Each mutation requires a reason, typed confirmation and, for access changes, the current version. The business row lock serializes administrative changes with Stripe reconciliation. Grants live separately from billing-owned entitlements. No Stripe operations are performed by access grants or suspensions.

Administrative or existing entitlement suspension wins. Security, tenant membership, roles, consent, provider readiness and operational limits still apply. A live complimentary grant takes precedence over the purchased or approved trial entitlement; expiration or revocation resolves to the underlying entitlement. The existing Phase A/B resolver handles paid, trial, Starter and grandfathered grants. Individual overrides are limited to timekeeping, advanced team permissions, advanced reporting and advanced marketing analytics. They cannot enable messaging, AI, payment or other provider-cost features. Existing records and published revisions remain in place.

Suspension blocks client-context tenant writes and public website and booking access. Existing billing callbacks can still reconcile records; no charge or cancellation is implied. A prior underlying suspension remains in effect after removing an administrative suspension. New tenant tables must adopt the same suspension policy and write gate.

## Production reconciliation, read-only

Copper State Bounce has an active Pilot grant without an end date, a preserved legacy pricing profile, no platform subscription and an active enabled communications subaccount. No customer record was changed.

ABC Inflatables, Big Pest, mbair and Pest Intentions Pest Control have Pilot rows marked active with August 2026 end dates and no grace period. Junk Devils has a preserved legacy pricing profile but no current entitlement. The Phase B resolver denies effective access for these records; Phase C does not silently convert them into permanent grants. mbair also has communications enabled without an active provisioning status in the inspected records. Confirm the intended grandfathered access for these five businesses before release. Pricing preservation alone is not proof of entitlement. This is a potential release blocker, not evidence of an outage.

The directory reports contracted monthly value separately from observed gross paid invoices. Collection history begins with verified invoices observed after this change and is incomplete without a separately approved historical backfill. Refunds and net revenue are not inferred from the collected amount. Trial and complimentary grants are not revenue.

## Migration and release

Apply Phase A and B dependency migrations in their previously validated order, followed by `20261222000200_p0_platform_access_management.sql`. Reconcile actual production schema and migration history first; do not replay already applied migrations. The migration adds overlay controls, immutable audit and observed collections, replaces resolver and reconciliation entry points, and adds restrictive policies and write guards to existing tenant tables. It takes DDL locks across tenant tables; rehearse duration and lock contention on a production-sized copy. Review the newly created policies/triggers and verify grants after rehearsal. Deploy the compatible application before enabling any new administrative controls. No production migrations or deployment were performed here.

The platform admin database owner must provision a verified `admin_users` entry through the existing approved process. Confirm old direct administrative entitlement RPCs are revoked, the new mutation RPC is authenticated-only and independently verifies platform authorization, audit rows reject update/delete, and service-only reconciliation remains service-only. Verify suspension, restore, expiry and concurrent billing in a disposable environment.

## Review

The twelve synthetic desktop/mobile design mockups are in `docs/security/p0-platform-access-review/`. They illustrate the directory, business detail, feature matrix, grant and suspension forms, history and customer billing. They are not screenshots of a deployed application.

The authoritative approved matrix remains `docs/security/p0-approved-feature-matrix.md`. The Phase C implementation does not change prices or approved tier assignments. Keep AI and SMS allowances, overage prices and unrestricted provider usage disabled pending separate decisions.

Release order is Phase A, applicable PR #1214 messaging corrections, Phase B and then Phase C, with the exact dependency chain and native validation confirmed before any production action. Do not enable new grants until all application instances use Phase C. Review expired legacy records and migration lock duration first. No production action is authorized by this report.
