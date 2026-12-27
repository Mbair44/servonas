#!/usr/bin/env bash
# Native PostgreSQL 17 rehearsal. Supabase Auth/Storage/Vault are inert local
# compatibility stubs. No provider or remote database is contacted.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
for command in initdb pg_ctl psql node; do command -v "$command" >/dev/null; done
ci_project_dir="$(mktemp -d /tmp/jira136-native.XXXXXX)"
echo "Disposable schema rehearsal: $ci_project_dir"
cp -R supabase "$ci_project_dir/supabase"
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
# Recreate missing legacy ACL objects in the disposable database only.
python3 scripts/acceptance-legacy-security-fixture.py "$ci_project_dir/supabase/migrations" > "$ci_project_dir/supabase/migrations/20261227040000_ci_legacy_security_fixture.sql"
NORMALIZE_CI_MIGRATIONS_CLI=1 node scripts/normalize-ci-migrations.mjs "$ci_project_dir/supabase/migrations" "$ci_project_dir/normalized-migrations" "$ci_project_dir/jira126-migration-map.json"
mv "$ci_project_dir/supabase/migrations" "$ci_project_dir/original-migrations"
mv "$ci_project_dir/normalized-migrations" "$ci_project_dir/supabase/migrations"


mkdir "$ci_project_dir/socket"
initdb -D "$ci_project_dir/data" -U postgres -A trust --no-locale --encoding=UTF8 > "$ci_project_dir/init.log"
pg_ctl -D "$ci_project_dir/data" -l "$ci_project_dir/server.log" -o "-k $ci_project_dir/socket -h '' -p 55437" start
trap 'pg_ctl -D "$ci_project_dir/data" stop -m fast' EXIT
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
export PGHOST="$ci_project_dir/socket" PGPORT=55437 PGUSER=postgres PGDATABASE=postgres
psql -X -v ON_ERROR_STOP=1 <<'SQL'
create role anon;
create role authenticated;
create role service_role bypassrls;
create role supabase_auth_admin;
create schema auth;
create schema extensions;
create schema storage;
create schema vault;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,
 banned_until timestamptz,raw_app_meta_data jsonb,raw_user_meta_data jsonb,created_at timestamptz,updated_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.role() returns text language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),current_user::text)$$;
create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
create extension pgcrypto with schema extensions;
create extension btree_gist with schema extensions;
create extension "uuid-ossp" with schema extensions;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner uuid,metadata jsonb);
create function storage.foldername(name text) returns text[] language sql immutable as $$select string_to_array(name,'/')$$;
create table vault.secrets(id uuid primary key);
create table vault.decrypted_secrets(id uuid primary key,decrypted_secret text);
create function vault.create_secret(text,text,text) returns uuid language plpgsql as $$begin raise exception 'Vault unavailable in rehearsal'; end$$;
create function vault.update_secret(uuid,text,text,text) returns void language plpgsql as $$begin raise exception 'Vault unavailable in rehearsal'; end$$;
SQL
for migration in "$ci_project_dir"/supabase/migrations/*.sql; do
 echo "Applying $(basename "$migration")"
 # The native PostgreSQL distribution has no Supabase Vault extension.
 sed -E '/^create extension if not exists supabase_vault with schema vault;/Id' "$migration" > "$ci_project_dir/input.sql"
 psql -X -q -v ON_ERROR_STOP=1 -c 'set search_path=public,extensions' -f "$ci_project_dir/input.sql" > "$ci_project_dir/last.log" 2>&1 || {
  tail -30 "$ci_project_dir/last.log"; exit 1; }
done
JIRA136_DISPOSABLE_PGHOST="$PGHOST" JIRA136_DISPOSABLE_PORT="$PGPORT" JIRA136_DISPOSABLE_TEMPLATE=postgres \
 bash scripts/test-jira136-full-schema.sh
psql -X -q -v ON_ERROR_STOP=1 -f tests/fixtures/jira136-reauthorization.sql
psql -X -q -v ON_ERROR_STOP=1 -f tests/fixtures/jira136-authorization-notifications.sql
psql -X -q -v ON_ERROR_STOP=1 -f tests/fixtures/jira136-authorization-reminders.sql
psql -X -q -v ON_ERROR_STOP=1 -f tests/fixtures/jira127-full-collection.sql
JIRA136_DISPOSABLE_PGHOST="$PGHOST" JIRA136_DISPOSABLE_PORT="$PGPORT" JIRA136_DISPOSABLE_TEMPLATE=postgres \
 bash scripts/test-jira136-taxable-replacement.sh # existing taxable replacement regression
JIRA136_DISPOSABLE_PGHOST="$PGHOST" JIRA136_DISPOSABLE_PORT="$PGPORT" JIRA136_DISPOSABLE_TEMPLATE=postgres \
 bash scripts/test-jira136-taxable-lifecycle.sh
JIRA136_DISPOSABLE_PGHOST="$PGHOST" JIRA136_DISPOSABLE_PORT="$PGPORT" JIRA136_DISPOSABLE_TEMPLATE=postgres \
 JIRA136_LIFECYCLE_FIXTURE=jira136-confirmation-duplicates bash scripts/test-jira136-taxable-lifecycle.sh
bash scripts/test-jira136-reauthorization-race.sh
echo "Native migration and integration rehearsal passed."
