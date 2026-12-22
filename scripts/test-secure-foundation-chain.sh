#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Run only in an isolated CI runner. Builds a disposable legacy baseline.
[[ "${CI:-}" == "true" ]] || { echo "Use an isolated CI runner" >&2; exit 1; }
ci_project_dir="$(mktemp -d)"
trap 'pnpm dlx supabase@3.5.0 stop --workdir "$ci_project_dir" >/dev/null 2>&1 || true; rm -rf "$ci_project_dir"' EXIT
cp -R supabase "$ci_project_dir/supabase"
if [[ ! -f "$ci_project_dir/supabase/config.toml" ]]; then
  pnpm dlx supabase@3.5.0 init --workdir "$ci_project_dir" --yes >/dev/null
fi
legacy_baseline="$ci_project_dir/supabase/migrations/20260722000000_legacy_epic_4_5_baseline.sql"
: > "$legacy_baseline"
for foundation in \
  supabase/schema.sql \
  supabase/servonas_multi_tenant_foundation.sql \
  supabase/epic_1_auth_foundation.sql \
  supabase/epic_2_business_onboarding.sql \
  supabase/epic_2_workspace_access_fix.sql \
  supabase/epic_3_core_platform.sql \
  supabase/epic_4_jobs.sql \
  supabase/epic_4_5_public_booking.sql \
  supabase/epic_4_5_production_booking.sql; do
  cat "$foundation" >> "$legacy_baseline"
done
cat >> "$legacy_baseline" <<'SQL'

-- Legacy booking payment ledger. Epic 6 checkpoint 1 extends this
-- production foundation; it must exist before the Epic 5/6 chain.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete restrict,
  provider text not null,
  provider_payment_id text,
  amount_cents integer not null check (amount_cents > 0),
  status text not null default 'pending',
  raw_event jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index payments_provider_payment_unique
  on public.payments(provider,provider_payment_id)
  where provider_payment_id is not null;
create index payments_booking_idx on public.payments(booking_id,created_at desc);

-- Original legacy rental foundations. Tenant columns, quantity and
-- pricing snapshots, tax protection, RLS, and later triggers are
-- applied by their historical migrations below.
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique,
  description text,
  category text,
  daily_price_cents integer not null check (daily_price_cents >= 0),
  quantity_available integer not null default 1 check (quantity_available > 0),
  active boolean not null default true,
  image_url text,
  setup_minutes integer not null default 0 check (setup_minutes >= 0),
  takedown_minutes integer not null default 0 check (takedown_minutes >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.booking_items (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  inventory_item_id uuid not null references public.inventory_items(id) on delete restrict,
  rental_date date not null,
  quantity integer not null default 1 check (quantity > 0),
  unit_price_cents integer not null check (unit_price_cents >= 0),
  status text not null default 'pending_payment',
  created_at timestamptz not null default now()
);
create index booking_items_booking_id_idx on public.booking_items(booking_id);
create index booking_items_inventory_date_idx on public.booking_items(inventory_item_id,rental_date);
create table public.blocked_dates (
  id uuid primary key default gen_random_uuid(),
  inventory_item_id uuid not null references public.inventory_items(id) on delete cascade,
  blocked_date date not null,
  reason text,
  created_at timestamptz not null default now(),
  unique (inventory_item_id,blocked_date)
);
create unique index one_block_per_item_date
  on public.blocked_dates(inventory_item_id,blocked_date);
-- Original production booking aggregates consumed by the legacy
-- rental-to-job bridge. Tenant/job extensions remain historical
-- migrations below.
alter table public.bookings
  add column if not exists booking_number bigint generated always as identity,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists customer_id uuid references public.customers(id) on delete set null,
  add column if not exists total_cents integer not null default 0,
  add column if not exists subtotal_cents integer,
  add column if not exists tax_cents integer not null default 0,
  add column if not exists discount_cents integer not null default 0,
  add column if not exists amount_paid_cents integer not null default 0,
  add column if not exists balance_due_cents integer not null default 0,
  add column if not exists deposit_cents integer not null default 0,
  add column if not exists refunded_cents integer not null default 0,
  add column if not exists refunded_at timestamptz,
  add column if not exists stripe_refund_id text,
  add column if not exists refund_reason text,
  add column if not exists stripe_promotion_code_id text,
  add column if not exists stripe_coupon_id text,
  add column if not exists delivery_address text,
  add column if not exists delivery_city text,
  add column if not exists delivery_state text,
  add column if not exists delivery_zip text,
  add column if not exists receipt_token uuid not null default gen_random_uuid(),
  add column if not exists stripe_receipt_url text,
  add column if not exists confirmation_sms_sent_at timestamptz,
  add column if not exists reminder_sms_sent_at timestamptz,
  add column if not exists review_sms_sent_at timestamptz;
create unique index if not exists bookings_receipt_token_unique
  on public.bookings(receipt_token);
-- Legacy outbound SMS foundation from customer_sms_communications.sql.
-- Booking SMS history migrations extend this table; they do not create it.
create table if not exists public.sms_templates (
  template_key text primary key check (template_key in ('confirmation','reminder','review')),
  display_name text not null,
  body text not null,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
create table if not exists public.sms_messages (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings(id) on delete cascade,
  template_key text,
  to_phone text not null,
  body text not null,
  status text not null default 'queued' check (status in ('queued','sent','failed','skipped')),
  twilio_message_sid text,
  error_message text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists sms_messages_booking_created_idx
  on public.sms_messages(booking_id, created_at desc);
alter table public.sms_templates enable row level security;
alter table public.sms_messages enable row level security;
-- Disposable rehearsal fixture for the production tenant explicitly
-- referenced by historical seed migrations (no production write).
insert into public.businesses(id,name,slug,business_model,enabled_modules)
values(
  'cb25acc0-3623-4c06-9041-89a88f4ad6ed',
  'Copper State Bounce',
  'copper-state-bounce',
  'rentals',
  '["booking","payments","customers"]'::jsonb
)
on conflict (id) do nothing;
SQL
test "$(find "$ci_project_dir/supabase/migrations" -maxdepth 1 -type f -name '*.sql' -print | sort | head -1)" = "$legacy_baseline"
# Reconstruct the explicitly provisioned legacy platform-admin state in the
# disposable database only. The production security migrations remain intact.
cp scripts/jira171_disposable_platform_admin_fixture.sql "$ci_project_dir/supabase/migrations/20261216183333_ci_jira171_platform_admin_fixture.sql"
NORMALIZE_CI_MIGRATIONS_CLI=1 node scripts/normalize-ci-migrations.mjs "$ci_project_dir/supabase/migrations" "$ci_project_dir/normalized-migrations" "$ci_project_dir/jira126-migration-map.json"
rm -rf "$ci_project_dir/supabase/migrations"
mv "$ci_project_dir/normalized-migrations" "$ci_project_dir/supabase/migrations"

pushd "$ci_project_dir" >/dev/null
if [[ "${PHASE2_BROWSER:-false}" == "true" ]]; then
  # Only the generated disposable configuration is changed.
  python3 - <<'PY'
from pathlib import Path
p=Path("supabase/config.jsonc")
if p.exists():
 s=p.read_text()
 section=s.index('"email": {',s.index('"auth": {'))
 old='"enable_confirmations": false'
 assert old in s[section:]
 p.write_text(s[:section]+s[section:].replace(old,'"enable_confirmations": true',1))
 s=p.read_text()
 if '"email_sent": 2' in s:
  p.write_text(s.replace('"email_sent": 2','"email_sent": 20',1))
else:
 p=Path("supabase/config.toml")
 s=p.read_text()
 section=s.index("[auth.email]")
 end=s.find("\n[",section+1)
 end=len(s) if end<0 else end
 part=s[section:end]
 assert "enable_confirmations = false" in part
 p.write_text(s[:section]+part.replace("enable_confirmations = false","enable_confirmations = true",1)+s[end:])
PY
  python3 "$OLDPWD/scripts/configure-phase2-browser-origin.py"
  pnpm dlx supabase@3.5.0 start --exclude studio,postgres-meta,edge-runtime,logflare,vector,realtime,supavisor >/dev/null
else
  pnpm dlx supabase@3.5.0 db start
fi
pnpm dlx supabase@3.5.0 db reset
if [[ "${P0_STRIPE_VALIDATE:-false}" != "true" && "${P0_FEATURE_VALIDATE:-false}" != "true" && "${P0_PLATFORM_ACCESS_VALIDATE:-false}" != "true" ]]; then pnpm dlx supabase@3.5.0 db lint; fi
# All connections below target the disposable local Supabase stack.
if [[ "${P0_PLATFORM_ACCESS_VALIDATE:-false}" == "true" ]]; then
  env -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE -u PGOPTIONS CI=true PGPASSWORD=postgres bash "$OLDPWD/scripts/test-p0-platform-access-native.sh"
  if [[ "${P0_LIFECYCLE_VALIDATE:-false}" == "true" ]]; then
    env -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE -u PGOPTIONS CI=true PGPASSWORD=postgres bash "$OLDPWD/scripts/test-p0-subscription-lifecycle-native.sh"
    if [[ "${P0_COMMERCIAL_VALIDATE:-false}" == "true" ]]; then
      env -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE -u PGOPTIONS CI=true PGPASSWORD=postgres bash "$OLDPWD/scripts/test-p0-commercial-launch-native.sh"
    fi
  fi
elif [[ "${P0_FEATURE_VALIDATE:-false}" == "true" ]]; then
  env -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE -u PGOPTIONS CI=true PGPASSWORD=postgres bash "$OLDPWD/scripts/test-p0-feature-tier-native.sh"
elif [[ "${P0_STRIPE_VALIDATE:-false}" == "true" ]]; then
  env -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE -u PGOPTIONS CI=true PGPASSWORD=postgres bash "$OLDPWD/scripts/test-stripe-integrity-native.sh"
elif [[ "${PHASE3G7_VALIDATE:-false}" == "true" ]]; then
  env -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE -u PGOPTIONS CI=true PHASE3G7_DISPOSABLE=true bash "$OLDPWD/scripts/test-phase3g7-native.sh"
elif [[ "${SELF_SERVICE_VALIDATE:-false}" == "true" ]]; then
  env -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE -u PGOPTIONS CI=true bash "$OLDPWD/scripts/test-self-service-full.sh"
elif [[ "${LAUNCH_REMEDIATION_VALIDATE:-false}" == "true" ]]; then
  PGPASSWORD=postgres psql -X -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 -f "$OLDPWD/scripts/launch-remediation-schema-check.sql"
elif [[ "${PHASE2_BROWSER_ONLY:-false}" != "true" ]]; then
PGPASSWORD=postgres psql -X -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 -f "$OLDPWD/scripts/secure-foundation-behavior.sql"
PGPASSWORD=postgres PGHOST=127.0.0.1 PGPORT=54322 PGUSER=postgres PGDATABASE=postgres bash "$OLDPWD/scripts/secure-foundation-concurrency.sh"
if [[ "${PHASE2_CONSOLIDATED:-false}" == "true" ]]; then
  PGPASSWORD=postgres PGHOST=127.0.0.1 PGPORT=54322 PGUSER=postgres PGDATABASE=postgres bash "$OLDPWD/scripts/test-phase2-native.sh"
fi
elif [[ "${PHASE2_BROWSER_ORIGIN_ONLY:-false}" != "true" ]]; then
  PGPASSWORD=postgres psql -X -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 -f "$OLDPWD/scripts/phase2-waiver-authorization.sql"
else
  # The browser-only harness skips native setup. Pin the connection to the
  # generated local Supabase stack and reject inherited connection overrides.
  env -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE -u PGOPTIONS \
    PGPASSWORD=postgres psql -X -h 127.0.0.1 -p 54322 -U postgres -d postgres \
    -v ON_ERROR_STOP=1 -f "$OLDPWD/scripts/phase2-browser-preflight.sql"
fi
if [[ "${PHASE2_BROWSER:-false}" == "true" ]]; then
  node "$OLDPWD/scripts/test-phase2-browser.mjs"
fi
popd >/dev/null
