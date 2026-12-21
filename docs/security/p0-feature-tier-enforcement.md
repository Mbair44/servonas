# P0 Phase B feature enforcement

Local review candidate. Phase A remains at
`2f9466070cc5c406b5f35032886ca78dab3776e7` in PR #1215. This branch
also incorporates PR #1214 at `83a47279293130e9321e8eb602fbfb5a2d0caf80`
and main at `b99c2fb0987fd8da9db8f2f9da1e2ddc75a4964c`.
No production configuration or entitlement changes are included.

## Enforcement

| Capability | Starter | Growth | Scale |
| --- | --- | --- | --- |
| Manual bookings | 10 per cycle | Unlimited | Unlimited |
| Core rental operations, online booking, email | Yes | Yes | Yes |
| Website templates | Playful, Modern | All five | All five |
| Revision rollback window | 5 | 25 | 100 |
| SMS/MMS, voice | No | Yes | Yes |
| Smart Upsells, fleet routing | No | Yes | Yes |
| Multiple locations, advanced reporting, advanced team permissions | No | No | Yes |

The last row is a commercial entitlement assignment. Multiple-location
management and advanced team permissions do not have a confirmed complete
product implementation. Do not advertise them until implemented. Dispatch
reporting is the currently gated reporting surface. Existing core scheduling,
employee management and collection permissions are separate from advanced
team permissions.

`lib/entitlements/service.ts` resolves entitlement and verifies billing-sourced
grants against the associated subscription. `lib/entitlements/evaluate.ts`
handles dates, grace, suspension and the catalog. Workspace and mobile
authorization remain independent of tier checks. The SQL resolver in
`supabase/migrations/20261222000000_p0_feature_tier_enforcement.sql`
protects direct writes, template selection, rollback windows and manual
booking reservations. Denial events are recorded through a membership-checked
RPC; direct rejected SQL transactions cannot durably write an audit row and
must be observed through database logs.

Published website pointers and historical revisions are retained on downgrade.
The window limits rollback selection. Physical deletion is intentionally not
performed because revisions and audit/media references are immutable. A
separately approved retention/archival policy is required for physical
storage cleanup.

SMS sends use the tenant-aware sender and require both entitlement and
provider readiness. Phone consent is checked independently against the
protected consent ledger and exact number; STOP wins. Signed inbound events
are still recorded when access is disabled. Existing successful provider
submissions and paid amendments must remain reconcilable after downgrade.
Transactional booking consent does not authorize marketing. Marketing SMS
requires separate, explicit marketing-purpose evidence with disclosure and
version. No verified marketing consent capture flow was identified in this
branch. Obtain owner approval for an evidence capture and migration policy
before enabling marketing sends; do not infer consent from booking.
Direct client writes to the SMS consent ledger are denied. Legacy parent
send paths now require a configured tenant sender. Verify grandfathered
sender readiness before rollout.

## Approved assignments

See `p0-approved-feature-matrix.md` for the current owner-approved matrix and
remaining implementation boundaries.

## Unassigned capabilities

The approved assignments supersede the original recommendations below. For remaining decisions, recommend
employee directory and invitations with core team management, timekeeping
as a separately approved operational add-on or Growth, assisted imports with
a defined paid migration entitlement, and AI usage only after an explicit
cost and privacy policy. Marketing integrations need per-provider approval
and consent requirements. Do not infer a paid tier for scenario planning,
AI workforce intelligence or other experimental tools.

## Integration and release

1. Review and merge the Phase A payment integrity and PR #1214 messaging
   persistence changes first. Reconcile this branch against the resulting
   main, retaining their migrations and security grants.
2. Run the manual `p0-feature-tier-validation.yml` workflow on the reconciled
   candidate. It reconstructs the disposable Supabase schema and runs native
   ACL, tier and 18-session booking reservation checks. The local PGlite
   fixture is not native concurrency evidence.
3. Review the seven pricing/entitlement classes including Pilot, Legacy,
   Internal/Test, complimentary, suspended and grace. Read-only inspect
   actual grandfathered grants and Twilio readiness. Resolve any unmapped
   grants before deployment. No automatic customer grants are created.
4. Obtain owner approval for the additive migration and coordinated app
   deployment. The migration changes permissions and feature guards. Review
   older workers and webhook compatibility first. Preserve the existing
   provider configuration and allow in-flight payment reconciliation.
5. Verify web/mobile permission refresh, historical published sites and
   consent/STOP behavior on disposable accounts. Monitor denial events,
   messaging failures and paid reconciliation. Roll back application changes
   only after checking compatibility with the new database guards. Never
   restore unsafe client write grants as a rollback shortcut.

## Validation boundaries

The isolated WASM SQL fixture exercises the actual new migration against a
synthetic schema. It is not a full Supabase migration rehearsal or a native
concurrency test. Local PostgreSQL initialization fails with a host
shared-memory limit, and Docker is unavailable. The manual CI workflow is
prepared and has not been dispatched. Real Twilio, Stripe, legacy sender
readiness and native mobile visual acceptance remain unverified.

Screenshots in `docs/security/p0-feature-tier-review/` render the actual web
notice at desktop and mobile widths with local fixture data. They do not
represent a live authenticated mobile app session.
