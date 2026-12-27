#!/usr/bin/env bash
set -euo pipefail
unset PGSERVICE PGSERVICEFILE PGOPTIONS PGSSLMODE PGHOSTADDR PGHOST PGPORT PGUSER PGDATABASE PGPASSWORD PGREQUIRESSL PGSSLROOTCERT
here="$(cd "$(dirname "$0")" && pwd)"
TMPDIR="${TMPDIR:-/tmp}"
root="$(mktemp -d "${TMPDIR%/}/servonas-worker-test.XXXXXX")"
export PATH="${POSTGRES_BIN:-/opt/homebrew/opt/postgresql@17/bin}:$PATH"
mkdir "$root/socket"
initdb -U postgres -D "$root/data" -A trust --no-locale --encoding=UTF8 > "$root/init.log"
pg_ctl -D "$root/data" -l "$root/server.log" -o "-k $root/socket -h '' -p 55491" start >/dev/null
trap 'pg_ctl -D "$root/data" stop -m fast >/dev/null 2>&1 || true' EXIT
export PGHOST="$root/socket" PGPORT=55491 PGUSER=postgres PGDATABASE=postgres
identity="$(psql -X -At -c "select coalesce(inet_server_addr()::text,'unix')||'|'||current_setting('data_directory')")"
test "$identity" = "unix|$root/data"
psql -X -q -v ON_ERROR_STOP=1 -f "$here/../../supabase/migrations/20261226180100_release_worker_drain.sql" -f "$here/worker-test.sql"
psql -X -q -v ON_ERROR_STOP=1 -f "$here/worker-rpc-test.sql" -f "$here/../../supabase/migrations/20261226180200_release_worker_rpc.sql" -f "$here/worker-rpc-verify.sql" > /dev/null
python3 "$here/worker-concurrency.py"
echo 'Disposable worker drain contract PASS'
