#!/usr/bin/env bash
set -Eeuo pipefail

# Apply the exact reviewed Jira #39 production bundle to the disposable local
# Supabase database produced by the repository bootstrap. This is intentionally
# never pointed at a hosted or production database.
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work_root="$(mktemp -d "${TMPDIR:-/tmp}/jira39-bundle-stack.XXXXXX")"
cleanup(){
  if [[ -n "$work_root" && -d "$work_root/supabase" ]]; then
    pnpm dlx supabase@3.5.0 stop --workdir "$work_root" >/dev/null 2>&1 || true
    rm -rf "$work_root"
  fi
  rmdir "$work_root" 2>/dev/null || true
}
trap cleanup EXIT

if ! TICKET39_DEFER_LATER_MIGRATIONS=1 TICKET39_KEEP_LOCAL_STACK=1 TICKET39_SUPABASE_ROOT="$work_root" bash "$repo_root/scripts/bootstrap-ticket39-supabase.sh"; then
  echo "disposable Supabase bootstrap failed" >&2
  [[ -f "$work_root/start.log" ]] && { echo '--- Supabase start log (tail) ---' >&2; tail -240 "$work_root/start.log" >&2; }
  [[ -d "$work_root/diagnostics" ]] && find "$work_root/diagnostics" -type f -maxdepth 1 -print -exec sed -n '1,120p' {} \; >&2
  exit 1
fi
[[ -f "$work_root/ticket39.local.env" ]] || { echo "bootstrap did not create $work_root/ticket39.local.env" >&2; find "$work_root" -maxdepth 2 -type f -print >&2; exit 1; }
set -a
source "$work_root/ticket39.local.env"
set +a

# The synthetic bootstrap begins with the repository's legacy schema.sql, but
# the production booking contract stores rental dates on booking_items and
# customer identity on customers. Remove only these stale fixture columns from
# the disposable database before rehearsing the approved production package.
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/scripts/normalize-ticket39-production-fixture.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/docs/jira39-release2-production-package/combined.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/supabase/migrations/20261216224942_jira39_inventory_buffer_binding.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/supabase/migrations/20261211000300_ticket39_assisted_bundle_booking.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/supabase/migrations/20261211000400_ticket39_setup_amendment_proposals.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/supabase/migrations/20261215000600_jira39_unpaid_setup_commit.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/supabase/migrations/20261217003418_jira39_unpaid_pending_payment_guard.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/supabase/migrations/20261213000200_ticket39_assisted_unpaid_booking.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/supabase/migrations/20261216000100_jira8_forward_tax_lifecycle.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/supabase/migrations/20261216121628_jira8_final_payment_tax_recognition.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/supabase/migrations/20261216121108_jira39_paid_setup_atomic_commit.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/supabase/migrations/20261216130000_jira116_refund_review.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/supabase/migrations/20261216162513_jira116_refund_evidence_guard.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/supabase/migrations/20261216163228_jira8_tenant_tax_activation.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/supabase/migrations/20261216164615_jira116_void_evidence_guard.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/docs/jira39-release2-production-package/post-migration.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/scripts/assert-jira39-final-schema.sql" >/dev/null
DB_URL="$DB_URL" bash "$repo_root/scripts/test-jira39-additive-behavior.sh"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/scripts/test-jira39-unpaid-booking.sql"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/scripts/test-jira39-invoiced-amendment.sql"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/scripts/test-jira39-paid-amendment.sql"
psql "$DB_URL" -X -v ON_ERROR_STOP=1 <<'SQL'
select 'exact Jira #39 production bundle applied successfully' as result;
SQL
