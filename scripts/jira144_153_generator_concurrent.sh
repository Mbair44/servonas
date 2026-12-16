#!/usr/bin/env bash
# Empty disposable migrated database only. This commits fixture data.
set -euo pipefail
: "${JIRA144_DISPOSABLE_DATABASE_URL:?Set an empty disposable database URL}"
if [[ ! "$JIRA144_DISPOSABLE_DATABASE_URL" =~ ^postgres(ql)?://[^/@]+@127[.]0[.]0[.]1:[0-9]+/[a-zA-Z0-9_]+$ ]]; then
  echo "Use an explicit 127.0.0.1 PostgreSQL URL for the disposable database." >&2
  exit 1
fi
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
psql "$JIRA144_DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -f scripts/jira144_153_generator_concurrent_setup.sql
claim() {
  psql "$JIRA144_DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 -v booking="$1" -v origin="$2" <<'SQL'
begin;
insert into public.job_addons(business_id,booking_id,catalog_id,origin,name_snapshot,quantity,
 unit_price_cents,subtotal_cents,tax_cents,total_cents)
values ('12600000-0000-0000-0000-000000000001',:'booking','14400000-0000-0000-0000-000000000031',
 :'origin','Generator',1,5000,5000,0,5000);
select pg_sleep(1);
commit;
SQL
}
set +e
claim 12600000-0000-0000-0000-000000000071 admin >"$tmp/a" 2>&1 & a=$!
claim 14400000-0000-0000-0000-000000000072 customer_checkout >"$tmp/b" 2>&1 & b=$!
wait "$a"; ra=$?
wait "$b"; rb=$?
set -e
if ! { [[ "$ra" == 0 && "$rb" != 0 ]] || [[ "$rb" == 0 && "$ra" != 0 ]]; }; then
  cat "$tmp/a" "$tmp/b"; exit 1
fi
if [[ "$ra" != 0 ]]; then failed="$tmp/a"; else failed="$tmp/b"; fi
grep -q 'already reserved' "$failed" || { cat "$failed"; exit 1; }
psql "$JIRA144_DISPOSABLE_DATABASE_URL" -X -v ON_ERROR_STOP=1 <<'SQL'
do $$ begin
 if (select count(*) from public.booking_inventory_reservations where business_id='12600000-0000-0000-0000-000000000001'
  and resource_inventory_item_id='14400000-0000-0000-0000-000000000061')<>1
 then raise exception 'Expected exactly one generator reservation'; end if;
end $$;
SQL
echo "Concurrent claims verified. Destroy the disposable database."
