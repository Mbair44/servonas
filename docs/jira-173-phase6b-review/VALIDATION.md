# Validation

## Results

- Isolated integration passed 128 checks. Eight separately password-authenticated fixture accounts exercised actual route handlers, PostgREST and PostgreSQL RLS through PGlite. The local Auth endpoint is an emulator, and storage checks exercise storage.objects policies rather than a running Supabase Storage service.
- Covered office roles, staff, technician, inactive employee, revoked membership and a second tenant. Tests cover denied direct message and attachment reads, storage reads and writes, list/detail/send/read/upload/media gates, assigned-job checks, active customer-channel binding, search before pagination, unread reconciliation and unlinked inbound messages.
- The canonical service used an injected fake provider. The test verifies one delivery for duplicate requests and no provider call for an opted-out destination. No real messages were sent. The production Twilio gateway itself was not called.
- The proposed rollback was rehearsed against the isolated baseline. Structural SQL checks and the separate preflight and verification scripts are supplied for review.
- Focused regression tests passed 23/23. Root and mobile TypeScript passed. Focused ESLint passed on 25 changed application and test files with zero errors or warnings. The repository uses the legacy ESLint configuration.
- The browser rendered 18 light/dark screens from the actual candidate components with native adapters and synthetic data. These are not native-device captures. Keyboard behavior, native media handling, real notification delivery and device acceptance remain open.

## Build 11 runtime

The local iOS fingerprint generated with Node 24 is 4554768ed8197fe4ca26bbd52975a321e85a274d. It exactly equals the Build 11 runtime recorded in the previous read-only EAS evidence, build d4234013-7c41-4015-82af-d82350c2ddf3. No native dependencies or app configuration were changed.

This is a local hash comparison. Automatic approval review rejected fetching the production EAS environment because it could retrieve sensitive variables and conflict with local-only validation. No bypass was attempted. A production-environment fingerprint check requires separate approval before any OTA decision. No native build or OTA was created.

The local Node 18 fingerprint was 801d65df2a0c9143cef47a753e53dcd1f40eaf8a. Use the supported Node 24 runtime for the recorded comparison.

## Reproduction

Use Node 24, the repository's locked dependencies, a local PostgREST 16.8 executable and @electric-sql/pglite-socket 0.3.4. Set JIRA173_PGLITE_SOCKET_MODULE to the socket package's absolute dist/index.js path and JIRA173_POSTGREST to the executable. The fixture uses loopback ports 18983–18985. Run `tsx scripts/jira173-phase6b-validation/integration.mts`. The harness creates and destroys a disposable in-memory database.

Run `tsx --test tests/customerMessages.test.ts tests/customerMessageMms.test.ts tests/mobileConversationAccess.test.ts tests/mobileMessageSend.test.ts tests/mobileConversationScroll.test.ts tests/mobileFulfillmentProjection.test.ts`. Run root TypeScript and `tsc --noEmit -p apps/mobile/tsconfig.json`. Run ESLint with ESLINT_USE_FLAT_CONFIG=false on changed TypeScript files.

For local renders, run `node scripts/jira173-phase6b-preview/render.mjs` and `node scripts/jira173-phase6b-preview/board.mjs` with Chrome installed. Set CHROME_PATH to override the executable. Local iOS fingerprint generation uses `fingerprint fingerprint:generate --platform ios` from apps/mobile with Node 24.

The included integration.log and regression.log record the local results. No production SQL, push, merge, deployment, OTA, native build or Android release was performed.
