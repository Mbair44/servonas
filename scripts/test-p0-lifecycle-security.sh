#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -n "${PG_BIN_DIR:-}" ]]; then
  pg_bin="$PG_BIN_DIR"
elif command -v pg_config >/dev/null; then
  pg_bin="$(pg_config --bindir)"
else
  echo "Set PG_BIN_DIR to PostgreSQL's bin directory" >&2
  exit 1
fi
for executable in initdb pg_ctl psql; do
  [[ -x "$pg_bin/$executable" ]] || { echo "Missing $pg_bin/$executable" >&2; exit 1; }
done
fixture_dir="$(mktemp -d "${TMPDIR:-/tmp}/p0-security.XXXXXXXX")"
cleanup() {
  if [[ -f "$fixture_dir/data/postmaster.pid" ]]; then
    "$pg_bin/pg_ctl" -D "$fixture_dir/data" -m immediate stop >/dev/null 2>&1 || true
  fi
  rm -rf "$fixture_dir"
}
trap cleanup EXIT
"$pg_bin/initdb" -D "$fixture_dir/data" -A trust --no-locale >/dev/null
"$pg_bin/pg_ctl" -D "$fixture_dir/data" -l "$fixture_dir/server.log" -o "-c listen_addresses='' -k $fixture_dir" -w start >/dev/null
# Use only the new cluster's Unix socket. Never use a linked or remote database.
unset PGHOST PGPORT PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
psql_local=("$pg_bin/psql" -X -v ON_ERROR_STOP=1 -h "$fixture_dir" -d postgres)
"${psql_local[@]}" -f scripts/p0_lifecycle_security_fixture.sql >/dev/null
awk '/^create or replace function public.reconcile_rental_parent_after_operation_v1/{copy=1} /^create or replace function public.log_rental_operation_activity/{copy=0} copy' \
  supabase/migrations/20261210000100_jira126_operation_reconciliation.sql > "$fixture_dir/parent.sql"
awk '/^create or replace function public.reconcile_invoice_online_payment/{copy=1} /^commit;/{copy=0} copy' \
  supabase/migrations/20260724000700_epic_6_checkpoint_9_online_payments.sql > "$fixture_dir/payment.sql"
"${psql_local[@]}" -f "$fixture_dir/parent.sql" -f "$fixture_dir/payment.sql" >/dev/null
"${psql_local[@]}" -f supabase/migrations/20261217040000_p0_rpc_security_hotfix.sql >/dev/null
"${psql_local[@]}" -f scripts/p0_lifecycle_security_behavioral.sql
