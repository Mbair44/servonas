# Phase 3G.1 — Minimal registration and resumable onboarding

## Baseline and discovery

Based on origin/main `7a35eb16e467d755d08b4847c5ce0dda21ee4edc`, including merged PR #1196. Existing password and Google authentication use Supabase Auth and PKCE. The existing guided setup and website-first acquisition collect additional details and persist workspace onboarding after provisioning. The secure provisioner checks verified email, rollout controls and existing membership, serializes per user, and assigns Starter. Website-first draft claims remain a separate protected flow. Existing Stripe Connect and booking configuration remain in workspace settings.

The existing manual booking flow uses the server-side Starter allowance ledger. Starter retains 10 manual creations per billing cycle. Edits and rescheduling do not create another booking. Pricing, platform fees, subscription provisioning and checkout were not changed. The party-rental dashboard shortcut now points to assisted manual booking; the public booking page is separately labeled for other profiles.

## Implementation

The opt-in standard signup collects business name, email and password, or uses Google. Google users supply their business name after authentication. Supabase owns identity verification; the business name in signup metadata is only a prefill. No workspace is created before verified authentication. After verification, `/setup/start` persists the business name with a 700 ms debounce and optimistic version checks. The signed-in user can resume on another device, retry failed saves, or copy their changes before loading a conflicting saved version. The existing provisioner creates one Starter workspace without website, public booking or Stripe setup. Completed setup links to existing business settings and sign-in methods.

The feature defaults off. The application flag and both database rollout controls must permit provisioning. Existing website-first and legacy flows remain available under their existing controls. No production changes or automatic tenant migration are included.

## Migration and release prerequisites

One additive migration: `supabase/migrations/20261220050000_phase3g_minimal_registration.sql`. It creates a disabled control, an own-user RLS draft table and guarded RPCs. It depends on the existing secure self-service provisioning migration, auth users, businesses and membership tables. It does not backfill data. Apply only after separate production authorization. Keep both rollout controls paused until separately approved.

For a disposable authentication acceptance environment, configure Google OAuth and allowed callback URLs, email confirmation and SMTP, and add `{{ .Token }}` alongside the existing confirmation link in the Supabase Confirm signup email template. The code permits verification on a different device without a PKCE verifier. Use the trusted `NEXT_PUBLIC_SITE_URL` for redirects. Do not enable `PHASE3G_MINIMAL_REGISTRATION_ENABLED` or either database rollout control in production without approval. Verify provider settings and real cross-device email delivery in the disposable environment before rollout.

## Validation

- TypeScript application check passed.
- Focused Node tests and existing onboarding, entitlement and website-first regressions passed (29 tests). Auth tests use a mocked Supabase transport and verify SDK request contracts, not real provider delivery.
- Embedded PostgreSQL migration rehearsal passed 19 assertions covering paused gates, verified identity, own-user RLS, unauthorized writes, stale versions, idempotent provisioning, Starter and no website creation. This is single-session coverage.
- Native multi-session PostgreSQL harness could not initialize locally because shared memory allocation failed with `No space left on device`. Run `bash scripts/test-phase3g1-postgres.sh` with a working PostgreSQL 16 installation and `PG_BIN` set to its bin directory. This remains required for true simultaneous-session evidence.
- Desktop and mobile screenshots are local component fixtures, not live provider sessions: [signup desktop](screenshots/signup-desktop.png), [signup mobile](screenshots/signup-mobile.png), [setup desktop](screenshots/setup-desktop.png), [setup mobile](screenshots/setup-mobile.png).

## Subsequent Phase 3G work

Keep websites, domains, online booking, Stripe, automated payments, employees and SMS optional indefinitely. Future work should add goal-based setup, intelligent defaults, resumable one-button Stripe Connect, payment readiness, a personalized dashboard checklist, usage warnings and self-service upgrades, optional reminders, contextual help and actionable recovery. Validate live email/Google signup, concurrent registration and cross-device resume in an isolated environment. The dashboard manual booking shortcut is corrected for party-rental workspaces; broader activation checklist work remains separate.

## Review recommendation

GO for local owner review. NO-GO for production activation until native concurrent PostgreSQL tests and real disposable email/Google and cross-device acceptance pass. No deployment, production migration, renderer activation or onboarding unpause was performed.
