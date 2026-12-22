#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
pg="${PG_BIN:-$(pg_config --bindir)}"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/jira6b-pg.XXXXXX")"
cleanup(){ result=$?; if [[ $result != 0 && -f "$tmp/server.log" ]]; then cat "$tmp/server.log" >&2; fi; "$pg/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
args=()
if [[ "${PG_SHM_SHIM:-0}" == 1 && "$(uname -s)" == Darwin ]]; then
 original="$pg"; mkdir "$tmp/bin"
 cc -dynamiclib "$root/scripts/jira173-phase51a-pg/shim.c" -o "$tmp/shim.dylib"
 cc "$root/scripts/jira173-phase51a-pg/wrapper.c" -o "$tmp/bin/postgres"
 cp "$original/initdb" "$original/pg_ctl" "$original/psql" "$tmp/bin/"
 export JIRA51A_POSTGRES="$original/postgres" JIRA51A_SHIM="$tmp/shim.dylib"
 pg="$tmp/bin"; args=(-L "$("$original/pg_config" --sharedir)")
fi
"$pg/initdb" -D "$tmp/data" "${args[@]}" --auth=trust --no-locale --set=shared_memory_type=mmap --set=dynamic_shared_memory_type=mmap >/dev/null
"$pg/pg_ctl" -D "$tmp/data" -l "$tmp/server.log" -o "-k $tmp -c listen_addresses='' -c shared_memory_type=mmap -c dynamic_shared_memory_type=mmap" start >/dev/null
export PGHOST="$tmp" PGDATABASE=postgres PGUSER="$(id -un)"
run(){ "$pg/psql" -X -q -v ON_ERROR_STOP=1 "$@"; }
run -f "$root/scripts/jira173-phase6b-validation/fixture.sql"
run -f "$root/supabase/migrations/20261212000200_mobile_technician_messaging_access.sql"
run -f "$root/supabase/migrations/20261221235928_jira173_customer_messaging_access_control.sql"
run -f "$root/scripts/jira173-phase6b-validation/native.sql"

run -f "$root/docs/jira-173-phase6b-review/sql/04-emergency-containment.sql"
run <<'SQL'
do $$begin
 if has_function_privilege('authenticated','public.mobile_list_customer_conversations(uuid,timestamptz,uuid,integer)','EXECUTE') then
  raise exception 'legacy RPC still executable';
 end if;
end$$;
SQL
