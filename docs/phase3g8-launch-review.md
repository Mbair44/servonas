# Phase 3G.8 local launch review

Base: `85175b94ad013c01ce189b61e23d9c3ed6074e56`. No production changes.

## Findings and scope

- Pricing used an early-access placeholder. The page now reads the existing pricing and entitlement catalogs and discloses the separate platform and Stripe fees. Registration availability is read server-side.
- Signup previously called Auth without checking the pause; Google OAuth login can also create a new identity. The signup action now checks the pause, and the additive Before User Created function blocks new identities during a pause except pending authorized invitations and owner setups. Existing sign-ins do not create identities. Invitation acceptance still requires the existing verification and token checks.
- The signed-in header previously replaced marketing navigation with account controls. Marketing pages now show both, with an Explore menu on narrow screens.
- The fee panel required a pricing profile anchor, whereas self-service Starter can use its system entitlement start. The shared cycle resolver uses the tenant's authoritative anchor and preserves existing profile anchors for fee reporting.
- Read-only investigation: Copper State Bounce has a published legacy site and connected custom domain `copperstatebounce.com`, public slug `copper-state-bounce`, and `guided_launch=false`. No matching platform subdomain reservation was found. DNS resolves the subdomain to Vercel, but the application returns 404: platform routing requires a reservation and guided launch. A public slug is not a reserved hostname. Use the existing custom domain or hosted URL. Separately review the reservation and launch configuration with the owner before proposing any change; do not turn on the visual renderer.
- Cart subtotal, missing explicit delivery line, and transient “Price pending” are reported presentation issues. No checkout code changed. Repository issue searches for checkout and the reported terms returned no matches; the organization project board could not be read with the current token (missing `read:project`). Check the master board before creating tickets. The existing checkout validation notes describe starting prices before quote calculation.
- Muse reported no reproduction of the December 28 Castle discount discrepancy, Seating for 24 package pricing failure, or Starter manual booking navigation to a disabled public website. These are acceptance observations, not new fixes.

## Release dependency

One additive migration: `20261220153038_phase3g8_registration_guard.sql`. No backfill or data changes. Applying it alone does **not** enable the Auth hook. Before release, an authorized operator must inspect existing Auth hooks, apply the reviewed migration, and configure Authentication → Hooks → Before User Created to call the Postgres function `public.phase3g8_before_user_created`. If a hook already exists, combine its policies under review rather than replacing it. Verify paused email and new Google identities are rejected, existing email/Google login works, and valid invitations and recovery work in an isolated environment. Do not unpause onboarding. Do not deploy until the hook and provider acceptance are verified.

## Validation and limits

Focused local tests cover catalog values, tenant-filtered cycle lookup, paid anchors, failure handling and the Auth function in an embedded PostgreSQL-compatible database, including permissions and invitation exceptions. Browser checks cover public pricing, paused signup and login at 1440, 375, 390 and 430 px, including overflow. The PDF uses actual local public screens and synthetic authenticated component fixtures. Real OAuth, email delivery and production hook configuration were not tested. Full workspace type checking reports missing mobile dependencies and associated type errors in unrelated mobile/shared files in this checkout.

GO for local owner review; NO-GO for production release until the Auth hook and provider acceptance are verified. Real provider and controlled website renderer acceptance remain separate launch gates.
