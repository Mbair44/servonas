#!/usr/bin/env bash
# Native PostgreSQL only. No network or production connections. Darwin's optional
# interlock shim replaces the unavailable SysV header with POSIX shared memory.
set -euo pipefail
cd "$(dirname "$0")/.."
PG_BIN="${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}"
work="$(mktemp -d /tmp/j173native-XXXXXX)"
export JIRA173_SHM_NAMESPACE="j$(printf %x $$)" JIRA173_SHM_LOG="$work/shm-names"
cleanup() {
 if [[ -n "${postgrest_pid:-}" ]]; then kill "$postgrest_pid" 2>/dev/null || true; wait "$postgrest_pid" 2>/dev/null || true; fi
 "$PG_BIN/pg_ctl" -D "$work/data" -m immediate stop >/dev/null 2>&1 || true
 if [[ -f "$JIRA173_SHM_LOG" ]]; then
  python3 - "$JIRA173_SHM_LOG" <<'PY' || true
import ctypes,sys
lib=ctypes.CDLL(None)
for name in set(open(sys.argv[1]).read().splitlines()): lib.shm_unlink(name.encode())
PY
 fi
 rm -rf "$work"
}
trap cleanup EXIT
mkdir -p "$work/bin"
if [[ "$(uname -s)" == Darwin && "${JIRA173_PG_INTERLOCK:-0}" == 1 ]]; then
 clang -dynamiclib -O2 -Wall -o "$work/interlock.dylib" tests/native/jira173-pg-interlock.c
 cp "$PG_BIN/initdb" "$work/bin/initdb"
 cat > "$work/bin/postgres" <<EOF
#!/bin/sh
export DYLD_INSERT_LIBRARIES="$work/interlock.dylib"
exec "$PG_BIN/postgres" "\$@"
EOF
 chmod +x "$work/bin/postgres"
 share="$(cd "$PG_BIN/.." && pwd -P)/share/postgresql"
 "$work/bin/initdb" -L "$share" -D "$work/data" -A trust --no-locale >/dev/null
 "$PG_BIN/pg_ctl" -D "$work/data" -p "$work/bin/postgres" -l "$work/server.log" -o "-c listen_addresses='' -c unix_socket_directories='$work' -c shared_buffers=16MB -c max_connections=20" -w start >/dev/null
else
 "$PG_BIN/initdb" -D "$work/data" -A trust --no-locale >/dev/null
 "$PG_BIN/pg_ctl" -D "$work/data" -l "$work/server.log" -o "-c listen_addresses='' -c unix_socket_directories='$work' -c shared_buffers=16MB -c max_connections=20" -w start >/dev/null
fi
psql_local() { "$PG_BIN/psql" -X -v ON_ERROR_STOP=1 -h "$work" -p 5432 -d postgres "$@"; }
psql_local -f tests/fixtures/jira173-native-schema.sql >/dev/null
python3 - "$work/functions.sql" <<'PY'
from pathlib import Path
import sys
sources={
 'reconcile_booking_after_payment':'20261206000200_permanent_rental_payment_ledger.sql',
 'record_rental_stripe_payment':'20261208000100_fix_rental_payment_replay_conflict.sql',
 'confirm_legacy_rental_booking':'20261217000300_jira171_booking_confirmation_events.sql',
 'record_booking_confirmation_event':'20261217000300_jira171_booking_confirmation_events.sql',
 'ensure_rental_booking_operations':'20261209000500_jira126_rental_operations.sql',
 'record_booking_payment_push':'20261218212856_booking_payment_push.sql',
}
parts=[]
for name,file in sources.items():
 s=(Path('supabase/migrations')/file).read_text()
 start=s.index('function public.'+name+'('); end=s.index('$$;',start)+3
 parts.append('create or replace '+s[start:end])
parts.append("""
create trigger payment_reconcile after insert or update of status on payments for each row execute function reconcile_booking_after_payment();
create trigger booking_operations after insert or update of job_id,rental_starts_at,rental_ends_at,status on bookings for each row execute function ensure_rental_booking_operations();
create trigger booking_payment_push after insert or update of amount_paid_cents on bookings for each row execute function record_booking_payment_push();
""")
Path(sys.argv[1]).write_text('\n'.join(parts))
PY
psql_local -f "$work/functions.sql" >/dev/null
psql_local -f tests/fixtures/jira173-native-seed.sql >/dev/null
# Optional real PostgREST check of the custody projection and tenant filters.
if [[ -n "${POSTGREST_BIN:-}" ]]; then
 psql_local -c "insert into rental_return_holds(booking_id,business_id) select id,business_id from bookings; insert into rental_return_receipts(booking_id,business_id,outcome) select id,business_id,'returned' from bookings where booking_number=185" >/dev/null
 port="$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1]);s.close()')"
 PGRST_DB_URI="postgresql://$(id -un)@localhost/postgres?host=$work&port=5432" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE="$(id -un)" \
  DYLD_LIBRARY_PATH="${POSTGREST_LIBRARY_PATH:-}" PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT="$port" "$POSTGREST_BIN" >"$work/postgrest.log" 2>&1 & postgrest_pid=$!
 if ! python3 tests/native/jira173-postgrest-check.py "$port"; then cat "$work/postgrest.log"; exit 1; fi
 psql_local -c "delete from rental_return_receipts; delete from rental_return_holds" >/dev/null
fi
# Separate native sessions contend on the same booking row.
psql_local -f tests/fixtures/jira173-native-replay.sql >"$work/replay1.log" 2>&1 & p1=$!
psql_local -f tests/fixtures/jira173-native-replay.sql >"$work/replay2.log" 2>&1 & p2=$!
wait "$p1" || { cat "$work/replay1.log"; exit 1; }
wait "$p2" || { cat "$work/replay2.log"; exit 1; }
fee_args=(-v approved=true -v commit=true -v verified_account=acct_fixture -v verified_intent=pi_fixture -v verified_charge=ch_fixture -v verified_balance_transaction=txn_fixture -v review_reference=local_test)
# A mismatched provider identity must abort before changing any ledger row.
if psql_local -v approved=true -v commit=true -v verified_account=acct_fixture -v verified_intent=wrong -v verified_charge=ch_fixture -v verified_balance_transaction=txn_fixture -v review_reference=local_test -f docs/jira-173-final-remediation/01-fee-reconciliation.sql >/dev/null 2>&1; then
 echo "Conflicting fee identity was accepted"; exit 1
fi
psql_local "${fee_args[@]}" -f docs/jira-173-final-remediation/01-fee-reconciliation.sql >/dev/null
psql_local "${fee_args[@]}" -f docs/jira-173-final-remediation/01-fee-reconciliation.sql >/dev/null
psql_local -v approved=true -v commit=true -v review_reference=local_test -f docs/jira-173-final-remediation/02-booking-repair.sql >/dev/null
if psql_local -v approved=true -v commit=true -v review_reference=local_test -f docs/jira-173-final-remediation/02-booking-repair.sql >/dev/null 2>&1; then
 echo "Repeated repair should stop safely"; exit 1
fi
psql_local -f tests/fixtures/jira173-native-assertions.sql
echo "Native PostgreSQL transaction checks passed."
