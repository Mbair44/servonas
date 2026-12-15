#!/usr/bin/env bash
# Local disposable database only. Supply PGHOST, PGDATABASE, FIXTURE_TENANT
# and FIXTURE_RESOURCE. The resource must have available stock on the dates below.
set -euo pipefail
case "${PGHOST:-}" in localhost|127.0.0.1|::1) ;; *) echo "Local PGHOST required" >&2; exit 1 ;; esac
: "${PGDATABASE:?Disposable database required}" "${FIXTURE_TENANT:?Tenant required}" "${FIXTURE_RESOURCE:?Resource required}"
directory=$(mktemp -d)
export FIXTURE_READY="$directory/ready"
trap 'rm -rf "$directory"' EXIT
psql -X -v ON_ERROR_STOP=1 -v tenant="$FIXTURE_TENANT" -v resource="$FIXTURE_RESOURCE" <<'SQL' &
begin;
select public.assert_rental_resource_available(:'tenant',:'resource',1,
 '2099-08-01 09:00 America/Phoenix','2099-08-03 17:00 America/Phoenix',60);
\! touch "$FIXTURE_READY"
select pg_sleep(8);
rollback;
SQL
holder=$!
for attempt in {1..100}; do
  [[ -f "$FIXTURE_READY" ]] && break
  kill -0 "$holder" 2>/dev/null || { wait "$holder"; exit 1; }
  sleep 0.1
done
[[ -f "$FIXTURE_READY" ]]
psql -X -v ON_ERROR_STOP=1 -v resource="$FIXTURE_RESOURCE" <<'SQL'
begin;
select set_config('fixture.resource', :'resource', true);
do $$ begin
 if pg_try_advisory_xact_lock(hashtextextended(current_setting('fixture.resource'),0)) then
  raise exception 'Concurrent allocator acquired the held resource lock';
 end if;
end $$;
rollback;
SQL
wait "$holder"
