#!/usr/bin/env bash
set -euo pipefail
: "${JIRA136_DISPOSABLE_PGHOST:?}" "${JIRA136_DISPOSABLE_PORT:?}" "${JIRA136_DISPOSABLE_TEMPLATE:?}"
[[ "$JIRA136_DISPOSABLE_PGHOST" = /* && -S "$JIRA136_DISPOSABLE_PGHOST/.s.PGSQL.$JIRA136_DISPOSABLE_PORT" ]] || exit 1
[[ "$JIRA136_DISPOSABLE_TEMPLATE" =~ ^[a-zA-Z0-9_]+$ ]] || exit 1
export PGHOST="$JIRA136_DISPOSABLE_PGHOST" PGPORT="$JIRA136_DISPOSABLE_PORT"
unset PGDATABASE PGHOSTADDR PGSERVICE PGSERVICEFILE
db="jira136_mixed_test_$$"
created=false
cleanup(){ if "$created"; then dropdb --if-exists "$db"; fi; }
trap cleanup EXIT
createdb --template="$JIRA136_DISPOSABLE_TEMPLATE" "$db"
created=true
export PGDATABASE="$db"
cd "$(dirname "${BASH_SOURCE[0]}")/.."
fixture="${JIRA136_FIXTURE:-jira136-taxable-replacement}"
[[ "$fixture" = jira136-taxable-replacement || "$fixture" = jira136-original-standalone || "$fixture" = jira136-taxable-partial ]] || exit 1
psql -X -v ON_ERROR_STOP=1 -f "tests/fixtures/$fixture.sql"
echo "Taxable replacement integration passed."
