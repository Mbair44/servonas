# Phase 3C website editor

The editor is available from Website settings through Open visual editor. Owners can explicitly create a draft. Owners and administrators can edit and save an existing draft. The editor has no publication or renderer activation controls.

## Review screenshots

The screenshots directory contains the workspace, section editor, Starter restrictions, page settings, branding, media library, desktop template switching and mobile layouts. The local preview uses fictional data and simulated save actions.

## Local validation

- Run the website builder TypeScript configuration.
- Run the tests in tests/website-builder, including the disposable PostgreSQL editor migration test.
- Start the preview with node scripts/website-editor-preview/server.cjs.
- Run acceptance.cjs and screenshots.cjs from scripts/website-editor-preview with Playwright and a Chromium executable available.
- Regenerate the preview stylesheet with node scripts/website-editor-preview/sync-css.cjs after changing the template stylesheet.

## Database and storage

The additive migration extends the version 1 document with optional presentation preferences, validates category and media ownership, checks text contrast and enforces template eligibility on draft writes. It creates a private media bucket and restricts direct client access. The application server uploads images and issues short-lived signed URLs after checking workspace membership. Image uploads accept JPEG, PNG and WebP files up to 8 MB each. No storage quota or media deletion is introduced.

The local database test uses embedded PostgreSQL with a disposable fixture. Actual Supabase storage uploads and signed URLs require an authorized workspace with the migration applied. They were not exercised against a live service.

Publishing, revision management, automatic saving and public activation remain outside this phase.
