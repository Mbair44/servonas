# Jira #39 local Supabase bootstrap

Run from the Jira #39 worktree:

```bash
TICKET39_KEEP_LOCAL_STACK=1 bash scripts/bootstrap-ticket39-supabase.sh
```

The wrapper uses `supabase start --ignore-health-check` as the single
initialization path. `start`
already applies the disposable migration chain and `seed-ticket39.sql`; a
second `supabase db reset --local` is intentionally not run because it replayed
the full chain and caused the observed final reset/status stall.

The aggregate Supabase health gate can report ancillary services as unhealthy
while PostgreSQL and PostgREST are already usable. The wrapper therefore uses
the supported `--ignore-health-check` option and treats the explicit local
PostgREST credential/query preflight as readiness verification.

The wrapper obtains `API_URL`, `ANON_KEY`, and `SERVICE_ROLE_KEY` from
`supabase status --output env`, writes them only to the temporary work root as
`ticket39.local.env` with mode `0600`, and never prints credential values. The
file is removed with the temporary work root unless
`TICKET39_KEEP_LOCAL_STACK=1` is set.

The default command timeout is 900 seconds because the complete historical
migration chain is large. Override it with `TICKET39_COMMAND_TIMEOUT_SECONDS`
only when the local machine has a known different startup limit.

The wrapper verifies the anonymous key against the local PostgREST
`booking_settings` relation query and verifies the service-role key against the
local `businesses` relation before reporting success. Supabase CLI startup
output is kept in the temporary work root so credentials are never printed.
Use the emitted
`credentials_file` path for the local Next.js process; do not reconstruct or
sign JWTs manually.

## Integrated package checkout acceptance

The local Next.js process must also receive a non-committed signing secret for
the mixed-cart signed quote contract. Generate it per local process; never
commit or print it:

```bash
export MIXED_CHECKOUT_IDENTITY_SECRET="$(openssl rand -hex 32)"
export SETUP_SERVICE_CHECKOUT_ENABLED=true
export SETUP_SERVICE_CHECKOUT_BUSINESS_IDS=39a00000-0000-4000-8000-000000000001
export SETUP_SERVICE_PER_PRODUCT_ENABLED=true
export SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS=39a00000-0000-4000-8000-000000000001
export STANDALONE_PACKAGE_CHECKOUT_ENABLED=true
export STANDALONE_PACKAGE_CHECKOUT_BUSINESS_IDS=39a00000-0000-4000-8000-000000000001
export MIXED_PACKAGE_CHECKOUT_ENABLED=true
export MIXED_PACKAGE_CHECKOUT_BUSINESS_IDS=39a00000-0000-4000-8000-000000000001
```

Tenant A's disposable `booking_settings.rental_deposit_percent` must be
explicitly `0` for invoice-later acceptance. This is a local fixture setting;
it does not change the production default. Tenant B must not be added to any
allow-list.

## Local authenticated owner fixture

For local staff-only acceptance, create a synthetic Auth user through the
local `/auth/v1/admin/users` endpoint with the service-role credential, then
create exactly one Tenant A row in `public.business_members` with role
`owner` through the local REST API. Keep the generated email and password in a
0600 file outside the repository. Sign in through
`/auth/v1/token?grant_type=password` with the anonymous key and use the access
token for owner-only checks. Never add the user to Tenant B.

If the membership request stalls while PostgreSQL logs show long `_analytics`
inserts or multi-minute checkpoints, stop only the retained stack's ancillary
analytics container and retry:

```bash
docker stop supabase_analytics_<ticket39-project>
```

Do not stop PostgreSQL, Auth, PostgREST, Kong, or remove the database volume.
Verify one Tenant A membership, an authenticated Tenant A booking read, and an
empty Tenant B booking result before proceeding.
