# Website builder foundation

Phase 3A is an opt-in foundation. The legacy renderer and all existing website,
domain, booking and onboarding paths remain unchanged. No public route reads the
new tables. Do not enable onboarding or deploy this candidate as part of local review.

## Contracts

- `lib/website-builder/registry.ts` defines five versioned, curated templates.
  The new `wb_` identifiers are independent of legacy template keys.
- `document.ts` validates version 1 documents, structured text, page identifiers,
  reserved slugs, destinations, media and inventory references. Future upgrades
  require explicit migration functions. Unknown versions are rejected.
- `policy.ts` defines template access, retention targets, renderer transitions
  and tenant-scoped booking and inventory resolution.
- `service.ts` resolves workspace identity and calls checked database functions.
  The database independently checks membership and permissions.
- `website_visual_opt_in` requires an owner. Draft saves use an expected
  version and reject conflicting writes. Publication and rollback require an
  owner or admin and an eligible current template.
- Publication creates an immutable snapshot and updates the site pointer and
  audit event in one transaction. The renderer remains legacy. Rollback moves
  the pointer to an eligible revision without changing legacy settings.
- A premium pointer remains intact after downgrade. Future publication and
  rollback evaluate current entitlement. Starter has Playful and Modern.
  Growth and Scale have all five. Unmapped plans cannot publish new builder
  revisions. Existing legacy access remains unchanged.

## Migration

Apply `20261219210000_website_builder_foundation.sql` only after separate release
authorization and a full disposable Supabase migration rehearsal. It adds
visual sites, drafts, assets, revisions, ownership links and audit events.
Existing `website_builder_drafts` remains dedicated to acquisition claims.
There is no backfill, public activation, deletion or alteration of legacy data.

All new tables have RLS. Authenticated clients can read member rows and write
only through restricted functions. Composite foreign keys protect revision and
asset ownership. Inventory selection is checked against active tenant inventory
on save, publish and rollback. Future renderers must query live inventory and
booking with the resolved website business ID and recheck active status.

## Retention and media

Retention targets are Starter 5, Growth 25 and Scale 100. No cleanup runs in 3A.
Every revision currently represents a publication, so all are protected.
A later cleanup design must distinguish disposable history from published and
legacy rollback requirements. Never delete assets referenced by retained
revisions. Asset registration records metadata only. Upload verification,
storage limits, image processing and lifecycle management remain future work.

## Validation

Run `pnpm exec tsx --test tests/website-builder/foundation.test.ts` and
`pnpm exec tsc -p tsconfig.website-builder.json` for focused checks.
The tests run the migration in embedded PostgreSQL with a minimal isolated
fixture and exercise RLS, permissions, ownership, revisions, entitlements,
downgrades, conflicts, document validation and legacy selection.

For native PostgreSQL, use a fresh disposable local cluster with an empty
`phase3a_test...` database and set `PHASE3A_TEST_DATABASE_URL` to its localhost
URL. Run `bash scripts/test-website-builder-native.sh`. The fixture creates
cluster roles and must never be run on a shared cluster. A full Supabase
migration rehearsal and independent-session concurrency tests remain release
gates.

## Later decisions and work

Resolve Pilot, Internal/Test and Legacy template mappings explicitly before
granting new privileges. Confirm media limits, object verification, optimization
and revision retention semantics. Phase 3B supplies visual designs, 3C the
editor and page management, 3D the publishing interface and 3E public rendering
and routing integration. Activation and legacy restoration need a separately
authorized, audited transition before public integration. Phase 3F owns rollout.

No domain purchasing, markup, annual billing, Phase 2E checklist or Phase 2F
imports are included.
