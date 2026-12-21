#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
PG_BIN="${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}"
work="$(mktemp -d /tmp/jira173-pg-XXXXXX)"
cleanup() { "$PG_BIN/pg_ctl" -D "$work/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT
"$PG_BIN/initdb" -D "$work/data" -A trust --no-locale >/dev/null
"$PG_BIN/pg_ctl" -D "$work/data" -l "$work/server.log" -o "-c listen_addresses='' -c unix_socket_directories='$work'" -w start >/dev/null
python3 - "$work/functions.sql" <<'PY'
import re,sys,pathlib
ledger=pathlib.Path('supabase/migrations/20261206000200_permanent_rental_payment_ledger.sql').read_text()
confirmation=pathlib.Path('supabase/migrations/20261217000300_jira171_booking_confirmation_events.sql').read_text()
parts=[]
for name,source in [('reconcile_booking_after_payment',ledger),('record_rental_stripe_payment',ledger),('confirm_legacy_rental_booking',confirmation)]:
 m=re.search(r'create(?: or replace)? function public\.'+name+r'\(.*?\$\$;?',source,re.I|re.S)
 if not m: raise SystemExit('Missing '+name)
 parts.append(m.group().rstrip(';')+';')
parts.append('create trigger reconcile_booking_after_payment_trigger after insert or update of status on public.payments for each row execute function public.reconcile_booking_after_payment();')
pathlib.Path(sys.argv[1]).write_text('\n'.join(parts))
PY
"$PG_BIN/psql" -X -v ON_ERROR_STOP=1 -h "$work" -d postgres -f tests/fixtures/jira173-deposit-postgres.sql >/dev/null
"$PG_BIN/psql" -X -v ON_ERROR_STOP=1 -h "$work" -d postgres -f "$work/functions.sql" >/dev/null
"$PG_BIN/psql" -X -v ON_ERROR_STOP=1 -h "$work" -d postgres -f tests/fixtures/jira173-deposit-assertions.sql
