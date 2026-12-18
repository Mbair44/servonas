#!/usr/bin/env bash
# Called only with the disposable cluster socket created by test-p0-rental-return.sh.
set -euo pipefail
pg_bin="${1:?PostgreSQL bin directory required}"
socket="${2:?Disposable socket directory required}"
[[ -S "$socket/.s.PGSQL.5432" ]] || { echo "Missing disposable socket" >&2; exit 1; }
unset PGHOST PGPORT PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
psql_local=("$pg_bin/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -d postgres)
"${psql_local[@]}" -f scripts/p0_rental_return_concurrent_seed.sql >/dev/null
cat > "$socket/first.sql" <<'SQL'
begin;
set application_name='p0-return-first';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000021',true);
do $$ declare c jsonb; begin
 c:=public.rental_return_context('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031');
 perform public.record_rental_return('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000091',c->>'fingerprint','returned');
end $$;
select pg_sleep(4);
commit;
SQL
cat > "$socket/retry.sql" <<'SQL'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000021',true);
do $$ declare c jsonb; r jsonb; begin
 c:=public.rental_return_context('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031');
 r:=public.record_rental_return('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000091',c->>'fingerprint','returned');
 if r->>'replayed' is distinct from 'true' then raise exception 'concurrent retry was not replayed'; end if;
 begin
  perform public.record_rental_return('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000092',c->>'fingerprint','returned');
  raise exception 'second confirmation accepted';
 exception when unique_violation then null; end;
end $$;
commit;
SQL
"${psql_local[@]}" -f "$socket/first.sql" >"$socket/first.log" 2>&1 &
first=$!
trap 'kill "$first" 2>/dev/null || true' EXIT
ready=0

for attempt in {1..80}; do
 sleeping=$("${psql_local[@]}" -Atc "select count(*) from pg_stat_activity where application_name='p0-return-first' and wait_event='PgSleep'")
 if [[ "$sleeping" == 1 ]]; then ready=1; break; fi
 if ! kill -0 "$first" 2>/dev/null; then break; fi
 sleep 0.1
done
if [[ "$ready" != 1 ]]; then cat "$socket/first.log" >&2; exit 1; fi
"${psql_local[@]}" -f "$socket/retry.sql" >/dev/null
wait "$first" || { cat "$socket/first.log" >&2; exit 1; }
trap - EXIT
count=$("${psql_local[@]}" -Atc "select count(*) from public.rental_return_receipts where outcome='returned'")
[[ "$count" == 1 ]] || { echo "Expected exactly one return receipt" >&2; exit 1; }
echo 'PASS: concurrent return replay and duplicate prevention'
