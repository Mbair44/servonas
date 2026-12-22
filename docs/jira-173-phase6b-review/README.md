# Jira #173 Phase 6B.2 integration candidate

Draft PR for owner review. Phase 6C remains deferred. No production SQL, merge, deployment, OTA, native build or Android release is authorized.

The candidate is based on main `c9e8dcd4730fedc9674b316bd2a97c5eba8e4562`, including Phase 5.1 #1221 and MMS #1218. SMS persistence work is included. See COORDINATION.md for shared files and release dependencies.

## Review

- SECURITY.md and AUTHORIZATION-MATRIX.md cover the separate proposed P0.
- VALIDATION.md records local evidence and limitations.
- RELEASE-READINESS.md records deployment order and decisions.
- sql/00-proposed-migration.sql mirrors the proposed Supabase migration. sql/01-preflight.sql and sql/02-verify.sql are read-only. sql/03-rollback.sql is an emergency rollback rehearsal that defaults to ROLLBACK.
- review-board.png and screens/ contain 18 synthetic-data, browser-rendered light/dark component states. Physical acceptance follows separate release authorization.

The branch disables automatic Vercel deployments in root vercel.json for both projects sharing this repository. Do not merge the branch or enable previews during review.
