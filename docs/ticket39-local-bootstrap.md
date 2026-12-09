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
