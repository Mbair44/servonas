# Validation

## Local evidence

- Native PostgreSQL 17 authorization checks passed using a disposable local cluster. macOS required a local IPC shim. The standard CI job uses an unmodified postgres:17 service.
- 147 integration checks passed using distinct password-authenticated fixture accounts, an Auth emulator, PGlite and PostgREST. The fake provider received one send for a repeated request. No customer messages were sent.
- Role, tenant, revocation, direct table and Storage policy tests cover office, staff and technician access. Search, pagination, unread counts, consent, assignment and idempotency are exercised.
- 41 focused messaging, SMS and assignment regression tests passed. Root and mobile TypeScript passed. Focused ESLint passed.
- The 18 light/dark states are browser renders of candidate components with native adapters and synthetic data. Physical-device behavior remains unverified.
- Local Supabase Storage service acceptance could not run because the Docker daemon was unavailable. Storage policy tests exercise PostgreSQL storage.objects, not the Storage HTTP service or signed token lifecycle.

## Consent

The prior transactional gateway allowed unknown consent unless opted out. Manual conversation sends now require express consent for the exact phone. Unknown, missing, mixed or opted-out records are denied. Booking automation retains its existing booking-specific consent and reconciliation rules. This conservative change may block previously permitted manual sends.

## Build 11

The Node 24 local iOS fingerprint exactly matches the recorded Build 11 runtime. See RELEASE-READINESS.md for the separate API compatibility finding. No production environment variables were retrieved.

## Reproduction

Run `bash scripts/test-jira173-phase6b-native-postgres.sh` with PostgreSQL 17 binaries on PATH or PG_BIN set. On macOS only, PG_SHM_SHIM=1 enables the local IPC workaround when necessary.

The integration harness requires local PostgREST and @electric-sql/pglite-socket. Set JIRA173_POSTGREST and JIRA173_PGLITE_SOCKET_MODULE to their local paths and run `tsx scripts/jira173-phase6b-validation/integration.mts`. It binds loopback ports 18983–18985 and uses synthetic accounts.

Run the targeted CI workflow for regression and TypeScript commands. Render with `node scripts/jira173-phase6b-preview/render.mjs` and `node scripts/jira173-phase6b-preview/board.mjs` with Chrome available. Generate the local fingerprint from apps/mobile with Node 24 and `fingerprint fingerprint:generate --platform ios`.
