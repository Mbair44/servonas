#!/usr/bin/env bash
set -euo pipefail

: "${PG_BIN_DIR:=}"
psql_bin="${PG_BIN_DIR:+$PG_BIN_DIR/}psql"
host="${PGHOST:-127.0.0.1}" port="${PGPORT:-54322}" db="${PGDATABASE:-postgres}" user="${PGUSER:-postgres}"
common=(-X -v ON_ERROR_STOP=1 -h "$host" -p "$port" -U "$user" -d "$db")
fixture="$($psql_bin "${common[@]}" -Atc "select o.id::text||'|'||o.business_id::text||'|'||a.technician_id::text||'|'||bm.user_id::text from public.rental_operations o join public.rental_operation_assignments a on a.operation_id=o.id and a.is_active join public.business_members bm on bm.business_id=o.business_id and bm.role in ('owner','admin','manager') where o.status='scheduled' limit 1")"
IFS='|' read -r operation business technician actor <<<"$fixture"
test -n "$operation" || { echo "No deterministic scheduled operation fixture available" >&2; exit 1; }
request="$(uuidgen | tr '[:upper:]' '[:lower:]')"
sql="set local role service_role; select set_config('request.jwt.claim.sub','$actor',true); select public.set_rental_operation_assignment_v1('$operation','$technician','primary','$request');"
(printf '%s\n' "$sql" | PGPASSWORD="${PGPASSWORD:-postgres}" "$psql_bin" "${common[@]}") & first=$!
(printf '%s\n' "$sql" | PGPASSWORD="${PGPASSWORD:-postgres}" "$psql_bin" "${common[@]}") & second=$!
wait "$first"; wait "$second"
count="$($psql_bin "${common[@]}" -Atc "select count(*) from public.rental_operation_assignment_events where operation_id='$operation' and request_id='$request'")"
test "$count" = 1
echo "PASS: concurrent assignment request was idempotent"
