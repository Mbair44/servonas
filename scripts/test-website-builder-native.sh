#!/usr/bin/env bash
set -euo pipefail
: "${PHASE3A_TEST_DATABASE_URL:?Set a fresh disposable local PostgreSQL database URL}"
python3 - <<'PY'
import os, urllib.parse
u=urllib.parse.urlparse(os.environ['PHASE3A_TEST_DATABASE_URL'])
if u.scheme not in ('postgres','postgresql') or u.hostname not in ('localhost','127.0.0.1','::1') or not u.path.startswith('/phase3a_test') or u.query or u.fragment:
    raise SystemExit('Use a fresh local phase3a_test database URL without query parameters.')
PY
db="$PHASE3A_TEST_DATABASE_URL"
identity=$(psql "$db" -X -v ON_ERROR_STOP=1 -Atc "select current_database() like 'phase3a_test%' and not exists(select 1 from pg_tables where schemaname in ('public','auth')) and not exists(select 1 from pg_namespace where nspname='auth')")
[[ "$identity" == "t" ]] || { echo "Database is not an empty disposable fixture." >&2; exit 1; }
root=$(cd "$(dirname "$0")/.." && pwd)
psql "$db" -X -v ON_ERROR_STOP=1 -f "$root/tests/website-builder/fixture.sql"
psql "$db" -X -v ON_ERROR_STOP=1 -f "$root/supabase/migrations/20261219210000_website_builder_foundation.sql"
psql "$db" -X -v ON_ERROR_STOP=1 -f "$root/tests/website-builder/native-assertions.sql"
psql "$db" -X -v ON_ERROR_STOP=1 -f "$root/tests/website-builder/native-security.sql"
