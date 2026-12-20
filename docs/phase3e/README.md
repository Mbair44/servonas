# Phase 3E local review

Base: 6e85a5ade11b108c9f8f86d7b0a20ac706fc4fe9. No production activation or data changes are part of this candidate.

## Architecture and release controls

Public routes consult the existing verified domain/hosted address resolution first. The visual renderer requires both the server environment flag `WEBSITE_VISUAL_PUBLIC_ENABLED=true` and the database rollout flag. Each site also requires explicit owner activation after a published revision exists. The legacy renderer remains the default and retains its settings. Owner/Admin can return a site to legacy with confirmation and an audit record. Drafts are never read by the public renderer.

Only immutable documents and resized published assets are cached. Cache keys include business, revision and relevant asset dimensions. Site pointers, booking mappings and operational data are read live. Booking links pass through a signed gateway; configure a dedicated `WEBSITE_BOOKING_SIGNING_SECRET` of at least 32 characters before any future activation. Public media is served only after checking the current published revision and its tenant-owned references. Storage remains private.

## Migration manifest

Apply in repository order only after separate release authorization. No production migration is applied here.

| Migration | Dependency and purpose |
| --- | --- |
| 20261219210000_website_builder_foundation.sql | Phase 3A tenant sites, drafts, immutable revisions and protected pointers |
| 20261219235214_website_visual_editor.sql | Phase 3C editor media and ownership controls |
| 20261220010644_website_visual_publishing.sql | Phase 3D checked publication, rollback and audit |
| 20261220032758_website_visual_public_renderer.sql | Phase 3E disabled rollout singleton, immutable renderer audit, route collision checks and explicit renderer RPC |

The Phase 3E migration depends on existing website settings, business location/category pages, promotions and marketing pages. It inserts only the global disabled rollout flag. It does not backfill, activate, migrate, delete or rewrite tenant websites. Existing sites remain legacy. Route collision checks fail closed if required relations are unavailable.

## Phase 3F native PostgreSQL acceptance plan

Use a disposable local Supabase/PostgreSQL instance with the repository migrations and auth/storage roles. Never point tests at production. Rehearse all pending migrations in exact order on a fresh schema and on a sanitized production-schema copy. Check migration history and schema diffs. Confirm no tenant rows or settings changed and the rollout flag is false.

1. Run the existing native Phase 3A security harness and extend the native rehearsal through 3C–3E. Test two tenants under authenticated roles, anonymous denial, cross-tenant revisions/assets/inventory, immutable revisions and pointer protection.
2. In independent database sessions, race draft saves, publication and rollback. Confirm stale versions fail, publication and audit commit together, and injected failures leave the pointer unchanged.
3. Test Owner-only activation, Admin rollback to legacy, rollout disabled by default, Starter premium denial, downgrade preservation and future publication/rollback restrictions. Check route collisions with existing published pages.
4. In disposable Supabase Storage, upload real images, verify private object access, published asset delivery, expired signed URLs and renewal where applicable, tenant denial, and persistence after revision changes and rollback.
5. Verify verified custom domains, platform subdomains, hosted URLs, canonical URLs, sitemap and robots against a controlled environment. Check booking identity after slug reassignment and with booking and Stripe disabled. Exercise existing Copper State Bounce regression fixtures without accessing or modifying production.
6. Run production-like browser accessibility and Lighthouse checks, cache invalidation and multi-tenant CDN tests. Review explicit per-tenant activation, rollback, incident monitoring and owner approval before enabling either rollout gate.

Renamed and removed custom pages return 404 when no current published page or existing legacy route matches. No automatic redirects are created. Preserve existing legacy URLs and review any desired redirect mapping separately before activation.

## Local previews

Screenshots in `screenshots/` use fictional local fixtures through the public rendering component. They do not establish production storage, domain, checkout or CDN behavior. Run the local fixture server with `node --import tsx scripts/website-public-preview/server.ts` and the browser checks with `node scripts/website-public-preview/check.cjs` when Playwright and Chromium are installed.

## Validation evidence

- 51 focused website, acquisition, booking and tax tests passed. The new tests exercise renderer identity, signed booking links, cross-tenant presentation filtering and the migration in embedded PostgreSQL.
- 15 Chromium cases passed at 375, 768 and 1440 pixels across all five templates. Checks cover navigation, missing pages, no-booking presentation, horizontal overflow, image decoding, image alt attributes and keyboard access to the skip link.
- The local fixture's DOM content loaded in 6–68 ms during this run. These measurements exclude database, storage, network and CDN latency and are not production performance scores.
- The website-builder TypeScript configuration passed. The full repository typecheck and local Next build remain blocked by missing local mobile dependencies (`expo-secure-store` and `zod`), with the same type errors observed before the final changes. Next's webpack compilation succeeded before type checking failed.
- Native PostgreSQL, real Supabase Storage, deployed domain resolution, production-like accessibility audits and CDN behavior remain acceptance gates. No production services were changed.
