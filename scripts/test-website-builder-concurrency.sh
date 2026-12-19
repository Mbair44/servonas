#!/usr/bin/env bash
set -euo pipefail
: "${PHASE3A_TEST_DATABASE_URL:?Set the disposable local test database URL}"
python3 - <<'PY'
import os, urllib.parse
u=urllib.parse.urlparse(os.environ['PHASE3A_TEST_DATABASE_URL'])
if u.scheme not in ('postgres','postgresql') or u.hostname not in ('localhost','127.0.0.1','::1') or not u.path.startswith('/phase3a_test') or u.query or u.fragment:
    raise SystemExit('Use a disposable local phase3a_test database.')
PY
db="$PHASE3A_TEST_DATABASE_URL"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
identity=$(psql "$db" -X -v ON_ERROR_STOP=1 -Atc "select current_database() like 'phase3a_test%' and exists(select 1 from public.website_visual_drafts where business_id='00000000-0000-4000-8000-000000000020' and version=2)")
[[ "$identity" == t ]] || { echo "Expected disposable fixture missing" >&2; exit 1; }
cat > "$tmp/write.sql" <<'SQL'
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',false);
begin;
select website_visual_save('00000000-0000-4000-8000-000000000020',2,
 (select document from website_visual_drafts where business_id='00000000-0000-4000-8000-000000000020'));
select pg_sleep(4);
commit;
SQL
PGAPPNAME=phase3a_writer psql "$db" -X -v ON_ERROR_STOP=1 -f "$tmp/write.sql" > "$tmp/first" 2>&1 &
writer=$!
ready=false
for attempt in $(seq 1 40); do
  state=$(psql "$db" -X -Atc "select exists(select 1 from pg_stat_activity where application_name='phase3a_writer' and wait_event='PgSleep')")
  if [[ "$state" == t ]]; then ready=true; break; fi
  sleep 0.1
done
if [[ "$ready" != true ]]; then
  wait "$writer" || true
  cat "$tmp/first"
  echo "Writer did not acquire the draft lock" >&2
  exit 1
fi
if psql "$db" -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f "$tmp/write.sql" > "$tmp/second" 2>&1; then
  wait "$writer"
  echo "Stale concurrent writer succeeded" >&2
  exit 1
fi
wait "$writer"
grep -q '40001' "$tmp/second" || { cat "$tmp/second"; exit 1; }
version=$(psql "$db" -X -Atc "select version from website_visual_drafts where business_id='00000000-0000-4000-8000-000000000020'")
[[ "$version" == 3 ]] || { echo "Unexpected draft version: $version"; exit 1; }
echo "Concurrent save: one success, one 40001 conflict, version 3."
