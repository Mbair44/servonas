# Phase 3G.8 release review

The candidate starts at `437913c877fd08419b31ba7674de3befd46db404`. Public onboarding remains paused. Production has no Auth hooks listed on the [Auth Hooks page](https://supabase.com/dashboard/project/epmnvizlyhftbqoomiql/auth/hooks), inspected read-only.

## Registration guard

The original guard allowed a pending email address alone. The revised guard requires an unexpired, single-use random proof issued by the server after an authorized owner or employee invitation, or after validating a previously issued employee invitation token. Only a hash and the intended email are stored in `auth_registration_permits`. The Auth hook consumes the matching record atomically. The user metadata field transports the proof and supplies no authority on its own. A caller cannot create permits through the public API.

Existing sign-ins do not create users. New public email and Google identities are rejected while paused. Existing invited users can sign in and accept the invitation. New invited users can use the invitation email signup path. A first-time Google identity cannot carry the invitation proof through the current OAuth flow. Use the invitation email flow or sign in with an already linked Google account.

The privileged Auth admin create-user endpoint can bypass the hook. It requires the server's admin credentials. Current application invitation paths use the invite endpoint and supply a permit. Restrict direct admin creation to authorized operators and audit any future callers separately.

The hook fails closed if the rollout row is absent or paused. Database errors fail the Auth request. When the rollout is explicitly unpaused, new registrations follow the normal Auth flow. The guard does not grant workspace access. Existing invitation acceptance checks remain in force.

## Future operator instructions

1. Obtain separate release authorization. Confirm the project is `epmnvizlyhftbqoomiql` and onboarding remains paused. Check Auth Hooks for changes since review.
2. Review and apply `supabase/migrations/20261220153038_phase3g8_registration_guard.sql` through the approved migration process. Verify the table has RLS enabled, only the service role can insert, and only `supabase_auth_admin` can execute the hook.
3. Deploy the reviewed application only with separate authorization. Configure Authentication → Auth Hooks → Add hook → Before User Created → Postgres function → `public.phase3g8_before_user_created` only after separate hook authorization. If another hook exists, stop and review integration before changing it.
4. In an authorized isolated environment verify new email and Google rejection, existing email and Google login, employee and owner invitations, previously invited signup and recovery, and a controlled acceptance using a server-issued permit. Verify normal registration after an authorized unpause in the isolated environment. Test actual Auth behavior with the deployed provider. The SQL tests exercise the hook contract only.
5. Keep onboarding paused until separately authorized. Public renderer and reminders remain disabled.

## Rollback

Keep the guard active while investigating. Restore the known-good application only under release authorization. The older application cannot issue new permits, so pause new invitations until a compatible version is restored. Preserve the additive table and function. If the hook must be replaced, arrange a reviewed equivalent guard before removing it. Removing the only hook can allow direct Auth signup. Recheck provider login and invitation flows after recovery.

## Other review items

Pricing uses the existing catalogs and highlights Growth. The login screen hides the account creation link while paused. The fee cycle uses semantic time elements and HTML entities for separators. The source contained valid Unicode, so the reported encoding issue could not be reproduced from source alone.

Copper State Bounce retains its connected `copperstatebounce.com` domain. The Servonas hostname resolves but lacks a platform reservation and guided launch is disabled. Review that hostname separately with the owner. No domain or website settings were changed.

Native PostgreSQL tests model the hook, permissions, expiry, replay, missing rollout state and normal registration. Provider login, verification, invitation delivery and controlled acceptance require isolated live-provider checks. Local native PostgreSQL startup was unavailable because of the workstation shared-memory limit. GitHub CI runs the native tests on a disposable runner.
