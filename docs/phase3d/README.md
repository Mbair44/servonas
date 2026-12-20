# Phase 3D local review

Based on approved Phase 3C candidate `641f8bca781c5dc8b0604bdf68f653abb0cec0ea`.

## Review

The editor saves validated drafts after 900 ms of inactivity. Publication creates an immutable revision and advances the protected pointer in one transaction. Rollback changes the pointer and records an audit event. Restoring a revision changes the draft only. Public renderer selection remains legacy.

The screenshots in `screenshots/` come from the local preview harness with fictional data and simulated server responses. They cover saving, confirmation, success, history, rollback, conflict resolution and mobile publication.

## Validation

Run `node --import tsx --test tests/website-builder/*.test.ts` with Node 24. The publishing test runs the additive migrations in embedded PostgreSQL and tests authorization, stale versions, pointer protection, downgrade, missing storage objects, immutable revisions and injected audit failure.

Run `node scripts/website-editor-preview/server.cjs`, then `node scripts/website-editor-preview/publishing-check.cjs` with Playwright and Chromium available. Set `PLAYWRIGHT_CORE_PATH` and `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` if needed. The browser checks include a shared two-tab conflict and simulated connection failure.

## Release dependencies

Apply the Phase 3A and 3C migrations before the Phase 3D additive migration in a separately authorized release. The private `website-visual-media` bucket and its server credentials must be configured. Verify a real upload, authenticated thumbnail retrieval and signed URL access in a disposable Supabase environment before release. The preview harness cannot verify storage connectivity.

Retention targets are advisory. No cleanup deletes revisions, audit records or media. Any future cleanup needs separate safety validation and approval. Browser undo history is session-only; conflict downloads provide independent copies of both drafts.

No public renderer activation, tenant migration, production data changes or deployment are included.
