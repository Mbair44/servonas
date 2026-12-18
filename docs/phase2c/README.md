# Phase 2C local review

Based on Phase 2B `87c557ddde7a2eb3bb44037682e84a75bc99a852`. Phase 1 and Phase 2B remain unshipped dependencies.

## Walkthrough

1. Sign in with a verified account, choose the journey and enter the business name. Existing workspaces require owner opt-in.
2. For website journeys, choose an existing template, colors and typography; optionally upload a logo. Preview the style or open the existing website preview.
3. Add a named rental with category, price and actual quantity. Optional photos use the existing signed inventory upload and gallery. Repeat or skip. Drafts remain inactive until safety, electrical and operator requirements are reviewed.
4. Review location and time zone, hours, fulfillment, pricing, tax, agreement and payment choices. Suggestions are not activated until the confirmations are submitted. Required operators must be configured in the existing inventory editor. Automatic tax workspaces must use the existing tax settings.
5. Preview and explicitly publish the website. Separately enable bookings after requirements are met. Stripe is optional for publishing; positive deposits retain the existing Stripe requirement. Manual invoice-later requires explicitly choosing 0% deposit.

Checkpoint navigation and saved configuration support resumption. Unsaved form edits are not retained when leaving. Existing sites are not automatically published or redesigned.

## Screens

Local Chrome captures use the actual screen components with fictional fixture data, not an authenticated Supabase session. Desktop 1440×900; mobile 390×844.

| Step | Desktop | Mobile |
|---|---|---|
| Business | [1](screenshots/desktop-1.png) | [1](screenshots/mobile-1.png) |
| Branding | [2](screenshots/desktop-2.png) | [2](screenshots/mobile-2.png) |
| Rentals | [3](screenshots/desktop-3.png) | [3](screenshots/mobile-3.png) |
| Operations | [4](screenshots/desktop-4.png) | [4](screenshots/mobile-4.png) |
| Launch | [5](screenshots/desktop-5.png) | [5](screenshots/mobile-5.png) |

## Database and validation

Apply the existing Phase 1 and 2B migrations first in a disposable environment. Phase 2C adds only `supabase/migrations/20261218140146_phase2c_rental_activation.sql`. It changes the new self-service provisioner to supersede its newly created pilot grant with Starter, with audit events; existing grants are untouched. The Starter key is already supported by the entitlement lifecycle. No billing prices or subscriptions are created.

Run `pnpm exec tsx --test tests/phase2cRental.test.ts tests/phase2bOnboarding.test.ts`. These tests use embedded PostgreSQL with a focused fixture, not the full production schema or independent sessions. For native validation, initialize a fresh disposable local PostgreSQL cluster and empty database named `phase2c_test...`, then set `PHASE2C_TEST_DATABASE_URL` to its localhost URL and run `bash scripts/test-phase2c-concurrency.sh`. This creates fixture roles and applies the candidate migration to the fixture; use a fresh cluster because roles are cluster-wide. Run a full Supabase schema rehearsal separately before release.

Local native initialization failed at shmget (shared memory limit); Docker was unavailable. The native script has syntax validation only and remains unexecuted. Real OAuth, storage uploads, Stripe onboarding and authenticated end-to-end flows require a disposable configured Supabase environment and provider validation.

## Boundaries

Pickup preference is recorded; existing public checkout currently quotes delivery, so guided booking activation requires a configured delivery area. Pickup-only online checkout needs further integration. Balance on delivery is a suggested operating procedure; existing booking and payment engines remain authoritative. Existing agreement selection requires an active agreement. Time-zone suggestions cover a small set of unambiguous cities; other locations require manual selection. Existing templates are offered; the proposed five-template catalog and plan-specific template rules remain future work.

Do not merge or deploy until Phase 1 release gates, Phase 2B native concurrency and real OAuth checks, Phase 2C native and full schema rehearsals, and authenticated acceptance are complete.
