# Phase 2D: launch and validation

Local candidate only. Phase 1 must be released first; Phase 2B–2D are not production ready.

## Migration sequence

Apply the repository prerequisites and Phase 1 security migrations first, in the approved Phase 1 order. Then apply:

1. `20261218042106_phase2b_verified_onboarding.sql`
2. `20261218140146_phase2c_rental_activation.sql`
3. `20261218150100_phase2d_website_launch.sql`

The full rehearsal uses the existing legacy baseline reconstruction and normalized historical migration ordering in `scripts/test-secure-foundation-chain.sh`. Do not run the normalized copies against production. Verify effective definitions and migration history before any manual execution. The 2D migration adds an address registry, marks only new self-service drafts (and existing unlaunched self-service drafts), and leaves existing published sites alone. It revokes client execution of the old guided publish RPC; deploy the compatible application in a coordinated release after rehearsal.

## Native workflow

`.github/workflows/phase2-consolidated-validation.yml` is manual dispatch only. No remote run is authorized yet. It invokes the full disposable Supabase chain, Phase 1 native security checks and `scripts/test-phase2-native.sh`. Independent psql sessions exercise simultaneous provisioning and rental retries. SQL assertions cover ownership, Starter assignment, rollback, confirmation, publication, booking, cross-tenant access and preservation of prior memberships and entitlements. The script enables the rollout control only in the disposable database. The workflow also checks types, focused lint and regressions.

Docker was unavailable locally. The native chain and independent-session tests have **not run** for this candidate. The embedded SQL smoke test is separate evidence and cannot establish concurrency. The workflow must pass on the exact candidate before release.

## Fulfillment dependency

Delivery-only uses the current checkout. The existing checkout collects a verified delivery address and obtains delivery quotes and tax inputs from it; the booking activation RPC requires enabled delivery. Pickup preference can be recorded, but pickup-only and selectable pickup at checkout are **not supported**. Do not enable online booking for pickup-only businesses. Supporting both requires fulfillment selection in the existing checkout, server-side quote and tax validation for pickup, persisted fulfillment on bookings and payment/receipt handling, plus regression tests for delivery and existing bookings. Do not create a second checkout engine. Until that work is approved, show the limitation in setup.

## Free addresses

The new registry reserves one unique normalized label per business. Reserved platform names and multiple labels are rejected; publication reserves a suggested label atomically if none exists. Custom domains continue through the existing verified-domain resolver. The address is not live by default.

Before setting `SERVONAS_SUBDOMAINS_ENABLED=true`, the owner must verify wildcard routing on the existing Vercel project, wildcard DNS delegation/records and certificate issuance for `*.servonas.com`, inventory existing hostnames and reserve any additional platform names. Verify HTTPS and tenant isolation using disposable sites. No DNS or provider settings were changed. Platform addresses do not replace custom domains.

Read-only checks found Vercel nameservers for servonas.com and DNS and TLS responses for a sample subdomain. The primary Servonas project's domain list did not include the wildcard. Add `*.servonas.com` to that existing project, confirm Vercel verification and certificate status, and test two disposable tenants before enabling the flag. The four existing custom domains were attached and their TLS certificates validated during inspection. See [Vercel wildcard configuration](https://vercel.com/docs/domains/working-with-domains).

## Google OAuth

Configure a Google Cloud web OAuth client and consent screen with the Servonas branding and approved domains. Register the callback shown in Supabase Authentication > Providers > Google, normally `https://<project-ref>.supabase.co/auth/v1/callback`. Enter the client ID and secret in Supabase and enable Google. Keep email confirmation enabled. Configure the canonical Site URL and allow the application's `/auth/callback` redirect URLs in Supabase, including the query variants used by the app. Enable manual identity linking for the existing account connection flow. Use a separate test client and Supabase project for real provider acceptance. No live settings were changed. See [Supabase Google setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

## Browser acceptance

Use an isolated local Supabase stack, local app, and disposable email accounts. Never point the app at production. Run the complete migration chain and unpause the disposable rollout control only. Sign up and verify the email through the local mail service, then authenticate in separate browser contexts.

At desktop and mobile widths:

1. Register, select new business, save business details, exit and resume.
2. Save branding and upload a logo; create two rentals with photos. Confirm safety on one; verify the other remains unbookable.
3. Confirm timezone, hours, delivery, tax, agreement and manual zero-deposit payment. Verify unconfirmed settings fail. Record pickup preference; verify pickup-only cannot activate.
4. Preview in both widths, reserve a label, confirm catalog publication before enabling bookings, and verify catalog has no booking CTA. Enable bookings only after requirements pass. Edit published content and verify the public result.
5. Create a second disposable tenant. Verify it cannot edit, reserve, publish or preview the first tenant. Test duplicate labels and reserved names.
6. Select external website for a third tenant. Verify no template or publication is required; after booking activation, check its booking link.
7. Interrupt setup, sign out and in, and verify the saved step and settings. Verify Stripe skip does not block catalog publication. Real Google OAuth, Stripe onboarding, wildcard TLS and payments require separately configured providers; mark these blocked until configured.
8. On a disposable copy of an existing tenant, compare existing website, checkout, availability, delivery, tax and payment configuration. Do not create real bookings or charges.

The screenshots in `screenshots/` show the launch screen with a local visual fixture only. They do not establish authenticated acceptance.

The consolidated CI workflow starts a disposable Auth and Storage stack and runs `scripts/test-phase2-browser.mjs` with real email confirmation and signed-in browser contexts. Google consent and Stripe onboarding remain blocked until their external test providers are configured.

## Release and next phase

Phase 1 release, successful native CI on the exact SHA, authenticated disposable acceptance, and provider verification for live subdomains are outstanding gates. Keep the wildcard flag off until verified. Phase 2E should derive a persistent dashboard checklist from saved configuration, show independent website, booking and payment readiness, explain blockers, and link directly to unfinished steps. Existing customers opt in.
