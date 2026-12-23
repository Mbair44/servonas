#!/usr/bin/env bash
# Clone a specifically named, fully migrated LOCAL database. No TCP or URL is accepted.
set -euo pipefail
: "${JIRA136_DISPOSABLE_PGHOST:?Set to the disposable PostgreSQL Unix socket directory}"
: "${JIRA136_DISPOSABLE_PORT:?Set to the disposable PostgreSQL port}"
: "${JIRA136_DISPOSABLE_TEMPLATE:?Set to the fully migrated disposable database name}"
[[ "$JIRA136_DISPOSABLE_PGHOST" = /* && -S "$JIRA136_DISPOSABLE_PGHOST/.s.PGSQL.$JIRA136_DISPOSABLE_PORT" ]] || {
 echo 'A local PostgreSQL Unix socket is required.' >&2; exit 1; }
[[ "$JIRA136_DISPOSABLE_TEMPLATE" =~ ^[a-zA-Z0-9_]+$ ]] || exit 1
cd "$(dirname "${BASH_SOURCE[0]}")/.."
export PGHOST="$JIRA136_DISPOSABLE_PGHOST" PGPORT="$JIRA136_DISPOSABLE_PORT"
unset PGDATABASE PGHOSTADDR PGSERVICE PGSERVICEFILE
database="jira136_test_$$"
created=false
temp="$(mktemp -d)"
cleanup() {
 if "$created"; then dropdb --if-exists "$database"; fi
}
trap cleanup EXIT
createdb --template="$JIRA136_DISPOSABLE_TEMPLATE" "$database"
created=true
export PGDATABASE="$database"
psql -X -v ON_ERROR_STOP=1 -c 'set search_path=public,extensions' -f tests/fixtures/jira136-full-schema.sql > "$temp/partial.log"
psql -X -v ON_ERROR_STOP=1 -c 'set search_path=public,extensions' -v draft_invoice=true -f tests/fixtures/jira136-full-schema.sql > "$temp/draft.log"
psql -X -v ON_ERROR_STOP=1 -c 'set search_path=public,extensions' -f tests/fixtures/jira136-editor-removal.sql > "$temp/removal.log"
psql -X -v ON_ERROR_STOP=1 -c 'set search_path=public,extensions' -v prepare_only=true -f tests/fixtures/jira136-full-schema.sql > "$temp/seed.log"
export PGOPTIONS="-c request.jwt.claim.role=service_role -c search_path=public,extensions"
booking="(md5('jira136-full:booking')::uuid)"
business="(md5('jira136-full:business')::uuid)"
commit_sql="select commit_preserved_package_amendment($business,$booking,amendment_id,id) from booking_amendment_revisions where booking_id=$booking"
cat > "$temp/checkout.sql" <<SQL
begin;
select claim_p0_booking_checkout($business,$booking,2085,'fixture-race-checkout');
\! touch "$temp/locked"
select pg_sleep(2);
commit;
SQL
psql -X -v ON_ERROR_STOP=1 -f "$temp/checkout.sql" > "$temp/checkout.log" 2>&1 &
checkout_pid=$!
for attempt in {1..100}; do
 [[ -f "$temp/locked" ]] && break
 sleep 0.1
done
[[ -f "$temp/locked" ]] || { wait "$checkout_pid"; echo 'Checkout lock missing' >&2; exit 1; }
if psql -X -v ON_ERROR_STOP=1 -c "$commit_sql" > "$temp/blocked.log" 2>&1; then
 echo 'Concurrent checkout was not blocked' >&2; exit 1
fi
wait "$checkout_pid"
grep -q 'Payment reconciliation required' "$temp/blocked.log"
psql -X -v ON_ERROR_STOP=1 -c "update p0_booking_checkout_claims set status='expired' where booking_id=$booking" > "$temp/expire.log"
psql -X -v ON_ERROR_STOP=1 -c "$commit_sql" > "$temp/first.log" 2>&1 &
first=$!
psql -X -v ON_ERROR_STOP=1 -c "$commit_sql" > "$temp/second.log" 2>&1 &
second=$!
wait "$first"
wait "$second"
grep -q '"idempotent": true' "$temp/first.log" "$temp/second.log"
psql -X -v ON_ERROR_STOP=1 -c "do \$\$ begin
 if (select count(*) from booking_amendment_financial_adjustments where booking_id=$booking)<>1
  or (select total_cents from bookings where id=$booking)<>5686
  or (select count(*) from payments where booking_id=$booking and status='succeeded')<>1
 then raise exception 'Concurrent amendment duplicated financial records'; end if;
end \$\$;" > "$temp/assert.log"
echo "Full-schema PostgreSQL scenarios passed. Logs: $temp"
