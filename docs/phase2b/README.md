# Phase 2B local review

## Scope

The candidate starts at Phase 1 SHA 6d6118b5ec84e92637e31d2340e5d00e796d7605. Phase 1 must be released and its migrations applied first. No deployment, remote push, live configuration or production database action was performed.

Signup and login offer email/password and Google. The existing Supabase Auth client handles PKCE and the callback. Google identity profile fields supply the displayed name and Auth supplies the email. Neither grants tenant access. The database checks auth.uid() and auth.users.email_confirmed_at. An explicit account connection requires a recently signed-in user and Supabase identity linking. Supabase handles matching verified identities; Servonas never merges accounts by a submitted email.

After verification, /setup collects a business name and journey. The existing workspace provisioner creates the owner, initial pilot entitlement and audit records inside the new wrapper transaction. An advisory transaction lock and a unique initial-user mapping make retries return the same workspace. A draft website is created for website journeys only. Existing owners can opt in without changing their website or entitlement. The existing Phase 1 draft claim is retained, including explicit retry or discard when a draft cannot be claimed. Only opted-in businesses receive a resume destination.

The current checkpoint is business setup followed by branding or external booking setup. Remaining steps are visible as planned progress, with conservative configuration-derived checklist signals. Skip selections never count as completed. Operations and payment-policy confirmation remain false until later work implements explicit confirmation. No tax, financial, contractual or payment setting is activated here.

## Migration and dependencies

Apply the Phase 1 migrations in their approved order before 20261218042106_phase2b_verified_onboarding.sql. This additive migration creates the onboarding state table and three restricted RPCs. It depends on the Phase 1 rollout control and the existing create_business_workspace function, membership, entitlement, audit and website tables. It does not backfill or update existing businesses. New workspaces use the existing pilot entitlement convention; the approved commercial plan mapping needs a later billing decision. UTC is a provisional time zone until the owner supplies a location. The normal existing workspace creation defaults remain subject to the legacy schema and triggers.

Do not apply this migration to production during Phase 2B review. Validate against a disposable full Supabase schema and real independent database sessions before release. The embedded test uses a minimal prerequisite fixture and the actual existing workspace function. It exercises SQL behavior and privileges in a single PostgreSQL session. It cannot establish full-schema compatibility or concurrent locking.

## OAuth owner configuration

No live settings were inspected or changed. The repository has no tracked Supabase Auth provider configuration. The Google Business integration variables in .env.example serve a different integration.

1. In Google Cloud, configure the OAuth consent screen for Servonas with the approved support email, logo, privacy policy and authorized domains. Create a Web application OAuth client in the intended environment. Register the exact Supabase callback URL shown in the Supabase Google provider settings, usually https://<project-ref>.supabase.co/auth/v1/callback.
2. In the intended Supabase project, enable Google under Authentication > Providers and enter the client ID and secret there. Enable manual identity linking if the owner approves the account-connection feature. Keep email confirmation enabled.
3. Set the canonical Site URL and allow the exact Servonas /auth/callback redirect destinations, including the query variants used by this app. Confirm allowlist matching in the intended environment. Set NEXT_PUBLIC_SITE_URL to the matching HTTPS origin. Use a separate test project/client for localhost testing.
4. Verify a new Google user, an existing verified email account, explicit linking from Sign-in methods, cancellation, expired PKCE state, and a saved anonymous draft across the redirect. Google branding and verification may require Google review. The consent screen can show the Supabase callback domain until a supported custom Auth domain is configured.

References: https://supabase.com/docs/guides/auth/social-login/auth-google and https://supabase.com/docs/guides/auth/auth-identity-linking

## Proposed defaults

For future confirmation screens, suggest single calendar-day rentals, full daily rate for extra days, a 50% deposit, balance on delivery, daily 8 AM–8 PM hours, editable rental categories, customer-selected pickup/delivery, location-derived time zone and optional Stripe. Require explicit customer confirmation of pricing, payment, tax and contractual choices. Never apply these suggestions to legacy tenants. Decide location and time zone before enabling bookings.

## Future scope

Phase 2C can implement branding, preview, inventory entry and operations confirmation using existing settings. Later work includes five templates with Playful and Modern for Starter, a free Servonas subdomain, free custom-domain connection, registrar cost plus 20%, website/CSV/photo-assisted inventory import, free standard assisted migration for paid subscribers, and optional Stripe setup. Existing sites and checkout remain unchanged. Website publication must remain independent of payment readiness.

## Review screenshots

The registration screenshots show the local signup page. Business setup screenshots use the same layout and fields with a temporary, removed local preview route and fictional identity. They do not establish a real authenticated session. Desktop and mobile screenshots are in screenshots/.

## Validation limitations

Focused SDK tests use mocked HTTP for signup, PKCE and authenticated linking. They do not verify Google consent, real email delivery or provider-side identity linking. The local browser checked rendering and overflow only. Native multi-session PostgreSQL and a full Supabase migration rehearsal remain required. Docker was unavailable and local initdb failed with a shared-memory limit. No real booking or payment flow was executed.

For an additional independent-session check, run `bash scripts/test-phase2b-concurrency.sh` with `PHASE2B_TEST_DATABASE_URL` pointing to an empty `phase2b_test...` database in a fresh disposable local PostgreSQL cluster. This fixture creates cluster roles and must never be used on a shared cluster. The script is provided for follow-up and was not executed against a native server here.
