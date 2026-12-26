#!/usr/bin/env bash
set -Eeuo pipefail

# Local-only Jira #39 Supabase bootstrap. This deliberately builds a temporary
# Supabase project outside the repository's canonical migration directory.

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cli=(pnpm dlx supabase@3.5.0)
run_id="servonas-ticket39-${RANDOM}-${$}"
work_root="${TICKET39_SUPABASE_ROOT:-${TMPDIR:-/tmp}/${run_id}}"
project_id="${run_id}"
cleanup_on_exit="${TICKET39_KEEP_LOCAL_STACK:-0}"
command_timeout_seconds="${TICKET39_COMMAND_TIMEOUT_SECONDS:-900}"
supabase_exclude=(
  -x gotrue -x realtime -x storage-api -x imgproxy -x mailpit
  -x postgres-meta -x studio -x edge-runtime -x logflare -x vector -x supavisor
)
if [[ "${PHASE3F_LOCAL_STORAGE:-0}" == 1 ]]; then
  # Opt in only for the disposable Phase 3F CI stack.
  supabase_exclude=(-x realtime -x imgproxy -x mailpit -x postgres-meta -x studio -x edge-runtime -x logflare -x vector -x supavisor)
fi
credentials_file="$work_root/ticket39.local.env"
diagnostics_dir="$work_root/diagnostics"
fixture_file="${TICKET39_FIXTURE_FILE:-$repo_root/supabase/seed-ticket39.sql}"

fail(){ echo "ticket39 bootstrap: $*" >&2; exit 1; }
run_bounded(){ timeout "$command_timeout_seconds" env SUPABASE_TELEMETRY_DISABLED=1 "${cli[@]}" "$@"; }
capture_diagnostics(){
  mkdir -p "$diagnostics_dir"
  docker ps -a --filter "name=$project_id" --format '{{.Names}}\t{{.Status}}\t{{.Ports}}' >"$diagnostics_dir/containers.tsv" 2>&1 || true
  while IFS=$'\t' read -r container _; do
    [[ -n "$container" ]] || continue
    docker inspect --format '{{.Name}} exit={{.State.ExitCode}} status={{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$container" \
      >>"$diagnostics_dir/container-state.txt" 2>&1 || true
    docker logs --tail 200 "$container" 2>&1 \
      | sed -E 's/(eyJ[A-Za-z0-9_-]{20,})/[REDACTED_JWT]/g;s/(SUPABASE_SERVICE_ROLE_KEY|ANON_KEY|SERVICE_ROLE_KEY)=([^[:space:]]+)/\1=[REDACTED]/g' \
      >"$diagnostics_dir/${container}.log" 2>&1 || true
  done <"$diagnostics_dir/containers.tsv"
}
on_error(){ capture_diagnostics; }
[[ -z "${SUPABASE_ACCESS_TOKEN:-}" ]] || fail "SUPABASE_ACCESS_TOKEN must be unset for local-only bootstrap"
[[ -z "${SUPABASE_PROJECT_REF:-}" ]] || fail "SUPABASE_PROJECT_REF must be unset for local-only bootstrap"
[[ -z "${SUPABASE_DB_URL:-}" ]] || fail "SUPABASE_DB_URL must be unset for local-only bootstrap"
command -v docker >/dev/null || fail "Docker is required"
docker info >/dev/null 2>&1 || fail "Docker daemon is unavailable"
command -v pnpm >/dev/null || fail "pnpm is required"
command -v psql >/dev/null || fail "psql is required for explicit fixture execution"
[[ -f "$fixture_file" ]] || fail "fixture file does not exist: $fixture_file"

cleanup(){
  if [[ "$cleanup_on_exit" != "1" && -d "$work_root/supabase" ]]; then
    run_bounded stop --workdir "$work_root" >/dev/null 2>&1 || true
    rm -rf "$work_root"
  fi
}
trap on_error ERR
trap cleanup EXIT INT TERM

rm -rf "$work_root"
mkdir -p "$work_root/supabase/migrations"

run_bounded init --workdir "$work_root" --yes >/dev/null

# Preserve the tracked migration chain exactly; only the temporary project gets
# the synthetic historical baseline migration below.
cp "$repo_root"/supabase/migrations/*.sql "$work_root/supabase/migrations/"
cp "$repo_root/supabase/seed-ticket39.sql" "$work_root/supabase/seed.sql"

# The reviewed eight-migration production package is applied explicitly by the
# exact-bundle rehearsal below. Remove those same bodies from the disposable
# automatic chain to avoid applying them twice (the hosted chain is untouched).
production_migrations=(
  20261211000100_ticket39_setup_amendment_evidence.sql
  20261211000200_ticket39_amendment_evidence_write_paths.sql
  20261210000800_ticket39_atomic_setup_amendment_commit.sql
  20261210000900_ticket39_amendment_inventory_revalidation.sql
  20261210001000_ticket39_shared_financial_lock.sql
  20261210001100_ticket39_refund_claim_and_payment_lock.sql
  20261210001200_ticket39_server_derived_amendment_commit.sql
  20261210001300_ticket39_production_compatibility_remediation.sql
)
post_bundle_migrations=(
  20261211000300_ticket39_assisted_bundle_booking.sql
  20261211000400_ticket39_setup_amendment_proposals.sql
  20261215000600_jira39_unpaid_setup_commit.sql
  20261217003418_jira39_unpaid_pending_payment_guard.sql
  20261216000100_jira8_forward_tax_lifecycle.sql
  20261216121628_jira8_final_payment_tax_recognition.sql
  20261216121108_jira39_paid_setup_atomic_commit.sql
  20261216130000_jira116_refund_review.sql
  20261216162513_jira116_refund_evidence_guard.sql
  20261216163228_jira8_tenant_tax_activation.sql
  20261216164615_jira116_void_evidence_guard.sql
  20261216224942_jira39_inventory_buffer_binding.sql
)
superseded_ticket39_copies=(
  20261210000600_ticket39_setup_amendment_evidence.sql
  20261210000700_ticket39_amendment_evidence_write_paths.sql
)
# The platform-admin entitlement rollout requires a separately owner-provisioned
# admin_users table and reviewed legacy policies. Those production-only security
# preconditions cannot be synthesized from Jira #39's two-tenant booking fixture.
# Exclude the paired rollout only from this disposable financial rehearsal.
production_only_admin_migrations=(
  20261216183334_require_explicit_platform_admin_entitlement.sql
  20261216213009_harden_legacy_platform_admin_policies.sql
)
for production_migration in "${production_migrations[@]}" "${superseded_ticket39_copies[@]}" "${post_bundle_migrations[@]}" "${production_only_admin_migrations[@]}" 20261213000200_ticket39_assisted_unpaid_booking.sql; do
  [[ -f "$repo_root/supabase/migrations/$production_migration" ]] || { echo "Expected Jira #39 migration missing: $production_migration" >&2; exit 1; }
  rm -f "$work_root/supabase/migrations/$production_migration"
  [[ ! -e "$work_root/supabase/migrations/$production_migration" ]] || { echo "Failed to exclude Jira #39 migration: $production_migration" >&2; exit 1; }
done
[[ "${#production_migrations[@]}" -eq 8 ]] || { echo "Expected exactly eight explicit Jira #39 production migrations" >&2; exit 1; }
[[ "${#post_bundle_migrations[@]}" -eq 12 ]] || { echo "Expected twelve post-bundle financial migrations" >&2; exit 1; }
[[ "${#production_only_admin_migrations[@]}" -eq 2 ]] || { echo "Expected exactly two production-only admin migrations" >&2; exit 1; }

# Current main contains two independently deployed migrations with the same
# numeric version. Preserve both repository/hosted identities, but give the
# second copy a disposable-only version so Supabase can rehearse the complete
# chain in a fresh local database. This mapping never changes tracked SQL or
# hosted migration history.
local_timekeeping_migration="$work_root/supabase/migrations/20261209000100_timekeeping_employee_settings_read.sql"
if [[ -f "$work_root/supabase/migrations/20261209000100_booking_amendment_persistent_lifecycle.sql" && -f "$local_timekeeping_migration" ]]; then
  mv "$local_timekeeping_migration" "$work_root/supabase/migrations/20261209000101_timekeeping_employee_settings_read.sql"
fi
if [[ -f "$work_root/supabase/migrations/20261208000300_booking_amendment_lifecycle_permissions.sql" && -f "$work_root/supabase/migrations/20261208000300_mobile_push_receipt_reconciliation.sql" ]]; then
  mv "$work_root/supabase/migrations/20261208000300_mobile_push_receipt_reconciliation.sql" "$work_root/supabase/migrations/20261208000301_mobile_push_receipt_reconciliation.sql"
fi
if [[ -f "$work_root/supabase/migrations/20261208000400_fix_mixed_checkout_setup_null_reconciliation.sql" && -f "$work_root/supabase/migrations/20261208000400_mobile_push_rpc_privilege_hardening.sql" ]]; then
  mv "$work_root/supabase/migrations/20261208000400_mobile_push_rpc_privilege_hardening.sql" "$work_root/supabase/migrations/20261208000401_mobile_push_rpc_privilege_hardening.sql"
fi
if [[ -f "$work_root/supabase/migrations/20261209000500_jira126_rental_operations.sql" && -f "$work_root/supabase/migrations/20261209000500_mobile_push_receipt_acl_and_diagnostics.sql" ]]; then
  mv "$work_root/supabase/migrations/20261209000500_mobile_push_receipt_acl_and_diagnostics.sql" "$work_root/supabase/migrations/20261209000501_mobile_push_receipt_acl_and_diagnostics.sql"
fi

# Remap any remaining historical duplicate versions only in this disposable
# copy. The tracked migrations and hosted migration identities are unchanged.
declare -A seen_versions=()
mapfile -t temporary_migrations < <(find "$work_root/supabase/migrations" -maxdepth 1 -type f -name '*.sql' | sort)
for migration_path in "${temporary_migrations[@]}"; do
  migration_file="${migration_path##*/}"
  migration_version="${migration_file%%_*}"
  [[ -n "${seen_versions[$migration_version]+present}" ]] || { seen_versions[$migration_version]=1; continue; }
  migration_suffix=1
  while :; do
    remapped_version="${migration_version%??}$(printf '%02d' "$migration_suffix")"
    remapped_path="$work_root/supabase/migrations/${remapped_version}_${migration_file#*_}"
    [[ ! -e "$remapped_path" ]] && break
    migration_suffix=$((migration_suffix + 1))
  done
  mv "$migration_path" "$remapped_path"
done
# The exact #39 bundle test applies its approved dependencies explicitly
# after bootstrap. Later migrations depend on that bundle and belong to
# the separate full-chain rehearsal.
if [[ "${TICKET39_DEFER_LATER_MIGRATIONS:-0}" == 1 ]]; then
  for migration in "$work_root"/supabase/migrations/*.sql; do
    name="$(basename "$migration")"
    if [[ "${name:0:14}" > "20261223160430" ]]; then
      echo "Deferring from #39-only bootstrap: $name"
      rm "$migration"
    fi
  done
fi
baseline="$work_root/supabase/migrations/20260722000000_legacy_epic_4_5_baseline.sql"
{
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
    cat "$repo_root/$foundation"
  done
  cat <<'SQL'

create table public.payments (
  id uuid primary key default gen_random_uuid(), booking_id uuid not null references public.bookings(id) on delete restrict,
  provider text not null, provider_payment_id text, amount_cents integer not null check (amount_cents > 0),
  status text not null default 'pending', raw_event jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index payments_provider_payment_unique on public.payments(provider,provider_payment_id) where provider_payment_id is not null;
create index payments_booking_idx on public.payments(booking_id,created_at desc);
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(), name text not null, slug text unique, description text, category text,
  daily_price_cents integer not null check (daily_price_cents >= 0), quantity_available integer not null default 1 check (quantity_available > 0),
  active boolean not null default true, image_url text, setup_minutes integer not null default 0 check (setup_minutes >= 0),
  takedown_minutes integer not null default 0 check (takedown_minutes >= 0), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.booking_items (
  id uuid primary key default gen_random_uuid(), booking_id uuid not null references public.bookings(id) on delete cascade,
  inventory_item_id uuid not null references public.inventory_items(id) on delete restrict, rental_date date not null,
  quantity integer not null default 1 check (quantity > 0), unit_price_cents integer not null check (unit_price_cents >= 0),
  status text not null default 'pending_payment', created_at timestamptz not null default now()
);
create index booking_items_booking_id_idx on public.booking_items(booking_id);
create index booking_items_inventory_date_idx on public.booking_items(inventory_item_id,rental_date);
create table public.blocked_dates (
  id uuid primary key default gen_random_uuid(), inventory_item_id uuid not null references public.inventory_items(id) on delete cascade,
  blocked_date date not null, reason text, created_at timestamptz not null default now(), unique (inventory_item_id,blocked_date)
);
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
  add column if not exists delivery_address text,
  add column if not exists delivery_city text,
  add column if not exists delivery_state text,
  add column if not exists delivery_zip text,
  add column if not exists receipt_token uuid not null default gen_random_uuid();
create unique index if not exists bookings_receipt_token_unique on public.bookings(receipt_token);
create table if not exists public.sms_templates (template_key text primary key, display_name text not null, body text not null, enabled boolean not null default true, updated_at timestamptz not null default now());
create table if not exists public.sms_messages (id uuid primary key default gen_random_uuid(), booking_id uuid references public.bookings(id) on delete cascade, template_key text, to_phone text not null, body text not null, status text not null default 'queued', twilio_message_sid text, error_message text, sent_at timestamptz, created_at timestamptz not null default now());
alter table public.sms_templates enable row level security;
alter table public.sms_messages enable row level security;
insert into public.businesses(id,name,slug,business_model,enabled_modules)
values ('cb25acc0-3623-4c06-9041-89a88f4ad6ed','Copper State Bounce','copper-state-bounce','rentals','["booking","payments","customers"]'::jsonb)
on conflict (id) do nothing;
SQL
} > "$baseline"

# Supabase CLI 3.5.0 may query seed_files before creating it when a historical
# baseline owns the first migration. Keep this compatibility object in the
# disposable baseline only; it is not a production migration.
cat >> "$baseline" <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.seed_files (
  path text not null primary key,
  hash text not null
);
SQL

test "$(find "$work_root/supabase/migrations" -maxdepth 1 -type f -name '*.sql' -print | sort | head -1)" = "$baseline" || fail "temporary historical baseline is not first"

# Use isolated ports derived from the process id and retain the generated local
# JWT/API values. Never read repository .env files or hosted project metadata.
base_port=$((56000 + ($$ % 1000)))
if [[ -f "$work_root/supabase/config.jsonc" ]]; then
  sed -i.bak \
    -e "s/\"project_id\": \"[^\"]*\"/\"project_id\": \"$project_id\"/" \
    -e "s/\"port\": 54321/\"port\": $base_port/" \
    -e "s/\"port\": 54322/\"port\": $((base_port+1))/" \
    -e "s/\"port\": 54323/\"port\": $((base_port+2))/" \
    -e "s/\"port\": 54324/\"port\": $((base_port+3))/" \
    -e "s/\"port\": 54327/\"port\": $((base_port+6))/" \
    "$work_root/supabase/config.jsonc"
  rm -f "$work_root/supabase/config.jsonc.bak"
elif [[ -f "$work_root/supabase/config.toml" ]]; then
  sed -i.bak \
    -e "s/^project_id = .*/project_id = \"$project_id\"/" \
    -e "s/^port = 54321$/port = $base_port/" \
    -e "s/^port = 54322$/port = $((base_port+1))/" \
    -e "s/^port = 54323$/port = $((base_port+2))/" \
    -e "s/^port = 54324$/port = $((base_port+3))/" \
    -e "s/^port = 54327$/port = $((base_port+6))/" \
    "$work_root/supabase/config.toml"
  rm -f "$work_root/supabase/config.toml.bak"
else
  fail "Supabase init produced no supported config file"
fi

# Keep migration initialization independent from fixture execution. The
# fixture is applied explicitly below through psql so a seed-stage stall cannot
# hide whether migrations completed successfully.
if [[ -f "$work_root/supabase/config.jsonc" ]]; then
  sed -i.bak -e '/"seed": {/,/"sql_paths"/ s/"enabled": true/"enabled": false/' "$work_root/supabase/config.jsonc"
  sed -i.bak -e '/^  "analytics": {/,/^  },/ s/"enabled": true/"enabled": false/' "$work_root/supabase/config.jsonc"
  rm -f "$work_root/supabase/config.jsonc.bak"
elif [[ -f "$work_root/supabase/config.toml" ]]; then
  sed -i.bak -e '/^\[db.seed\]/,/^\[/ s/^enabled = true$/enabled = false/' "$work_root/supabase/config.toml"
  sed -i.bak -e '/^\[analytics\]/,/^\[/ s/^enabled = true$/enabled = false/' "$work_root/supabase/config.toml"
  rm -f "$work_root/supabase/config.toml.bak"
fi

# The historical migration chain can finish before ancillary containers pass
# their health checks. This rehearsal is SQL-only, so PostgreSQL readiness is
# the only required service; no PostgREST/API credential is required.
run_bounded start --ignore-health-check "${supabase_exclude[@]}" --workdir "$work_root" >"$work_root/start.log" 2>&1
status_file="$work_root/status.env"
run_bounded status --workdir "$work_root" --output env >"$status_file"
grep -Eq '^DB_URL="postgresql://postgres:postgres@127\.0\.0\.1:[0-9]+/postgres"$' "$status_file" || fail "local database identity verification failed"
umask 077
sed -n '/^DB_URL=/p' "$status_file" >"$credentials_file"
chmod 600 "$credentials_file"
set -a
source "$status_file"
set +a
timeout "$command_timeout_seconds" psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$fixture_file" >"$work_root/fixture.log" 2>&1 \
  || fail "explicit disposable fixture execution failed; see $work_root/fixture.log"
fixture_check="select count(*) from public.businesses where id in ('39a00000-0000-4000-8000-000000000001'::uuid,'39b00000-0000-4000-8000-000000000002'::uuid);"
[[ "$(timeout "$command_timeout_seconds" psql "$DB_URL" -Atqc "$fixture_check")" == "2" ]] \
  || fail "explicit fixture verification failed for synthetic tenants"
setup_check="select count(*) from public.rental_setup_service_settings where business_id='39a00000-0000-4000-8000-000000000001'::uuid and enabled=true;"
[[ "$(timeout "$command_timeout_seconds" psql "$DB_URL" -Atqc "$setup_check")" == "1" ]] \
  || fail "explicit fixture verification failed for Tenant A setup settings"
echo "ticket39 local Supabase bootstrap passed: $project_id"
echo "work_root=$work_root"
echo "credentials_file=$credentials_file"
