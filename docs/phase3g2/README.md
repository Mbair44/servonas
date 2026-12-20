# Phase 3G.2 — Personalized setup and optional features

Stacked on approved Phase 3G.1 `991c594dd621f180b58dfe16bcef2b74647f9bab`. Local owner review only.

## Behavior

New verified workspaces may choose any combination of seven goals, skip selection, or go directly to the dashboard. Goals and task deferrals save automatically. Setup can be resumed or changed from the dashboard shortcut or General settings. Existing workspaces are never redirected or backfilled; owners and admins can explicitly start personalized setup from General settings. A skipped setup removes the dashboard prompt. Opening a task navigates to the existing settings or workflow and never enables a feature, purchases a plan or authorizes payment.

The party-rental dashboard now prioritizes manual booking. The generic job drawer remains available in Jobs for legitimate service work. Signup now says Get started for free and No credit card required, retains the business name through validation, and avoids repeating the email field during code verification.

Starter's 10 manual creations per billing cycle, existing entitlement checks, subscription pricing and Stripe independence remain unchanged. Website, domain, online bookings, payments, employees and communications remain optional. Task descriptions identify prerequisites; the underlying feature workflows retain their own validation and plan restrictions.

## Database

One additive migration, `20261220060000_phase3g_personalized_setup.sql`, depends on the Phase 3G.1 migration and existing workspace membership functions. It creates an RLS-protected workspace preference table, guarded update and explicit opt-in RPCs, and a trigger initializing preferences only for newly completed minimal registrations. Updates require Owner/Admin membership and a matching version. No existing business is backfilled. Production application is separately authorized.

## Validation

- TypeScript application check passed.
- 11 focused Node tests passed, including all 128 goal combinations.
- Embedded PostgreSQL passed 269 assertions, including real migration execution, all combinations, tenant isolation, unauthorized writes, stale versions, skip/resume and explicit opt-in. This uses one database session.
- Local Chrome interaction checks passed on desktop and mobile with mocked persistence, including selecting all goals, deferring, resuming, changing goals, conflict handling and skipping setup. Screenshots are local component fixtures.
- Native PostgreSQL concurrency and real email/Google authentication remain Phase 3G.7 acceptance gates as directed. No live provider, production database or deployment was used.

Screenshots: [signup](screenshots/signup.png), [goals desktop](screenshots/goals.png), [goals mobile](screenshots/goals-mobile.png), [plan desktop](screenshots/plan.png), [plan mobile](screenshots/plan-mobile.png).

GO for local owner review. Production activation remains outside this phase.
