#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
pg="${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/jira51a-pg.XXXXXX")"
cleanup(){ "$pg/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
if [[ "${PG_SHM_SHIM:-0}" == 1 && "$(uname -s)" == Darwin ]]; then
  # Local-only macOS fallback when the host has exhausted SysV IPC slots.
  original="$pg"
  mkdir "$tmp/bin"
  cc -dynamiclib "$root/scripts/jira173-phase51a-pg/shim.c" -o "$tmp/shim.dylib"
  cc "$root/scripts/jira173-phase51a-pg/wrapper.c" -o "$tmp/bin/postgres"
  cp "$original/initdb" "$original/pg_ctl" "$original/psql" "$tmp/bin/"
  export JIRA51A_POSTGRES="$original/postgres" JIRA51A_SHIM="$tmp/shim.dylib"
  pg="$tmp/bin"
  set -- -L "$("$original/pg_config" --sharedir)"
else
  set --
fi
"$pg/initdb" -D "$tmp/data" "$@" --auth=trust --no-locale --set=shared_memory_type=mmap --set=dynamic_shared_memory_type=mmap >/dev/null
"$pg/pg_ctl" -D "$tmp/data" -l "$tmp/server.log" -o "-k $tmp -c listen_addresses='' -c shared_memory_type=mmap -c dynamic_shared_memory_type=mmap" start >/dev/null
export PGHOST="$tmp" PGDATABASE=postgres PGUSER="$(id -un)"
psql="$pg/psql"
run(){ "$psql" -X -q -v ON_ERROR_STOP=1 "$@"; }
run -f "$root/tests/fixtures/jira173-phase51a/base.sql"
python3 - "$root" "$tmp/canonical.sql" <<'PY'
from pathlib import Path
import sys
m=Path(sys.argv[1])/'supabase/migrations'
specs=[
 ('20261212191000_jira126_assignment_eligibility.sql','is_assignable_technician_v1'),
 ('20261212191000_jira126_assignment_eligibility.sql','set_job_technicians'),
 ('20261212191000_jira126_assignment_eligibility.sql','sync_rental_parent_assignment_v1'),
 ('20261212191000_jira126_assignment_eligibility.sql','set_rental_operation_assignment_v1'),
 ('20261209000600_jira126_assignment_schedule_controls.sql','set_job_technicians_with_rental_sync_v1'),
 ('20261210000600_jira126_assignment_reconciliation_consolidation.sql','remove_rental_operation_assignment_v1')]
out=[]
for filename,name in specs:
 s=(m/filename).read_text();start=s.index('create or replace function public.'+name+'(');end=s.index('$$;',start)+3;out.append(s[start:end])
Path(sys.argv[2]).write_text('\n'.join(out))
PY
run -f "$tmp/canonical.sql"
run -f "$root/docs/jira-173-phase51a-review/preflight.sql" > "$tmp/preflight.log"
run -f "$root"/supabase/migrations/*jira173_assignment_request_guard.sql
run -f "$root/tests/fixtures/jira173-phase51a/seed.sql"
run -f "$root/tests/fixtures/jira173-phase51a/behavior.sql"
run -f "$root/tests/fixtures/jira173-phase51a/direct-authorization.sql"
# Hold the first transaction open to force a real second backend to contend.
cat > "$tmp/first.sql" <<'SQL'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub',test_id('owner')::text,true);
select set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'job',test_id('t1'),null,test_id('concurrent'));
\echo LOCKED
select pg_sleep(1);
commit;
SQL
run -f "$tmp/first.sql" > "$tmp/first.log" 2>&1 & pid=$!
for i in $(seq 1 100); do grep -q LOCKED "$tmp/first.log" && break; sleep .05; done
grep -q LOCKED "$tmp/first.log" || { cat "$tmp/first.log"; exit 1; }
run > "$tmp/conflicting.log" <<'SQL' &
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('owner')::text,false);
do $$begin
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'job',test_id('t2'),null,test_id('concurrent-conflict'));
  raise exception 'Expected concurrent conflict';
 exception when serialization_failure then null; end;
end$$;
SQL
conflict_pid=$!
run > "$tmp/second.log" <<'SQL'
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('owner')::text,false);
select assert_true(set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'job',test_id('t1'),null,test_id('concurrent'))->>'replayed'='true','concurrent replay');
SQL
wait "$conflict_pid"
wait "$pid"
run > "$tmp/conflict.log" <<'SQL'
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('owner')::text,false);
do $$begin
 begin
  perform set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'job',test_id('t2'),null,test_id('conflict'));
  raise exception 'Expected stale conflict';
 exception when serialization_failure then null; end;
end$$;
SQL
run > "$tmp/counts.log" <<'SQL'
select assert_true((select count(*)=1 from job_assignments where job_id=test_id('j') and is_active and assignment_role='primary'),'one active primary');
select assert_true((select count(*)=2 from job_communication_events where job_id=test_id('j') and template_key='technician_assigned'),'one notification pair');
SQL
run -f "$root/docs/jira-173-phase51a-review/verification.sql" > "$tmp/verification.log"
run > "$tmp/reassign.log" <<'SQL'
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('owner')::text,false);
select assert_true(set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'job',test_id('t2'),test_id('t1'),test_id('job-reassign'))->>'changed'='true','job reassign');
select assert_true(set_mobile_technician_assignment_v1(test_id('b'),test_id('j'),'job',null,test_id('t2'),test_id('job-unassign'))->>'changed'='true','job unassign');
SQL
run -f "$root/docs/jira-173-phase51a-review/rollback.sql" > "$tmp/rollback.log"
run -c "select assert_true(to_regprocedure('public.set_mobile_technician_assignment_v1(uuid,uuid,text,uuid,uuid,uuid)') is null,'rollback removed RPC');" >/dev/null
echo "PASS native PostgreSQL: assignment replay, conflict, isolation, state preservation and notification deduplication"
