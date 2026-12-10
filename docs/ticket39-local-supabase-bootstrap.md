# Jira #39 local Supabase bootstrap

The repository’s Epic 5+ migrations require the historical Epic 1–4.5 schema,
which predates tracked Supabase migration history. The local wrapper assembles
that baseline in a temporary Supabase project directory; it never adds the
historical files to `supabase/migrations` and never runs hosted commands.

## Bootstrap

From the repository root, with Node 24 and Docker Desktop running:

```bash
PATH=/Users/mbair/.nvm/versions/node/v24.22.3/bin:$PATH \
  bash scripts/bootstrap-ticket39-supabase.sh
```

The wrapper refuses `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, and
`SUPABASE_DB_URL`, uses a unique temporary project ID and loopback ports, checks
the first migration is the temporary historical baseline, verifies the local
API/database identity, and runs only local `supabase start`/`db reset`.

Set `TICKET39_KEEP_LOCAL_STACK=1` to retain the disposable stack for inspection.
Otherwise the wrapper stops and removes its own temporary project on exit.

## Reset and cleanup

```bash
TICKET39_KEEP_LOCAL_STACK=1 bash scripts/bootstrap-ticket39-supabase.sh
pnpm dlx supabase@3.5.0 stop --workdir /tmp/servonas-ticket39-<run-id>
rm -rf /tmp/servonas-ticket39-<run-id>
```

Do not run `supabase db push`, `supabase link`, migration repair, or hosted
initialization from this harness. Synthetic tenant seeding and browser smoke
tests are subsequent steps after the schema bootstrap passes.

For Tenant A setup-control acceptance, the application requires both existing
tenant-scoped gates. Keep Tenant B out of both allow-lists:

```bash
SETUP_SERVICE_CHECKOUT_ENABLED=true \
SETUP_SERVICE_CHECKOUT_BUSINESS_IDS=39a00000-0000-4000-8000-000000000001 \
SETUP_SERVICE_PER_PRODUCT_ENABLED=true \
SETUP_SERVICE_PER_PRODUCT_BUSINESS_IDS=39a00000-0000-4000-8000-000000000001
```
