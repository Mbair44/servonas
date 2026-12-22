# Jira #173 Phase 6B candidate

**Owner review only.** Local candidate based on main 32f7d3ef0f746cb2ad418ae45debbe102d617306. No production mutations, pushes, merges, deployments, OTA publications, native builds or releases were performed. Phase 6C has not started.

## Contents

- SECURITY.md describes the separate proposed P0 and its closure criteria.
- VALIDATION.md records test results, limitations and Build 11 assessment.
- COORDINATION.md identifies overlapping work and integration gates.
- OWNER-DECISIONS.md records outstanding decisions.
- sql contains the proposed migration, read-only preflight and verification, and an emergency rollback that defaults to rollback.
- screens contains 18 full-resolution 1170 × 2532 PNGs of the implemented mobile components in light and dark themes, rendered in a browser with native adapters and synthetic data. These are local component renders. Physical iPhone and Android screenshots remain outstanding.

## Candidate behavior

The office inbox supports server-side search and pagination, All and Unread filters, a conversation-count badge, related booking links, delivery states, photo preview and explicit send. New conversations require a current customer and an active phone channel bound to that customer. The existing gateway checks exact-channel consent. Unknown transactional consent remains governed by the existing gateway policy. The data model has no independent phone-ownership verification timestamp, so active channel association is the verification available here.

The composer stores an outstanding request ID securely and blocks uncertain submissions until the operator verifies delivery and explicitly discards the draft. It never automatically resends. The assigned-job action is separately scoped. No workforce, timecard, invitation or financial permission implementation has begun.

## Applying the candidate

The archive includes a binary-safe Git patch against the base above. Apply only in a clean local worktree after comparing current main and the coordination branches. Run git apply --check first. The patch includes the proposed SQL and test harness. Do not run migrations or publish from this review package. Resolve the overlapping files described in COORDINATION.md and rerun validation before any later approval.

## SQL review

Review sql/01-preflight.sql against the target schema using separately approved read-only access. Stop if policy definitions, function grants, bucket visibility or migration history differ from the expected baseline. Review sql/00-proposed-migration.sql as the exact proposed migration. sql/02-verify.sql checks structure; role and tenant tests must also be repeated in an isolated environment. sql/03-rollback.sql restores the earlier broad policies and ends in ROLLBACK. An actual emergency rollback would require separate approval and a reviewed explicit commit. Never use production customer messages for testing.
