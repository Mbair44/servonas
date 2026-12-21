#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
pg_bin="${PG_BIN:-/opt/homebrew/opt/postgresql@17/bin}"
tmp="$(mktemp -d "${TMPDIR:-/tmp}/jira173-pg17.XXXXXX")"
cleanup(){ "$pg_bin/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
share_args=()
if [[ -n "${PG_SHARE:-}" ]]; then share_args=(-L "$PG_SHARE"); fi
"$pg_bin/initdb" -D "$tmp/data" "${share_args[@]}" --auth=trust --no-locale --set=shared_memory_type=mmap --set=dynamic_shared_memory_type=mmap >/dev/null
"$pg_bin/pg_ctl" -D "$tmp/data" -l "$tmp/server.log" -o "-k $tmp -c listen_addresses='' -c shared_memory_type=mmap -c dynamic_shared_memory_type=mmap" start >/dev/null || { cat "$tmp/server.log"; exit 1; }
export PGHOST="$tmp" PGDATABASE=postgres PGUSER="$(id -un)"
psql="$pg_bin/psql"
python3 - "$root" "$tmp/canonical.sql" <<'PY'
from pathlib import Path
import sys
root=Path(sys.argv[1])/'supabase/migrations'
specs=[
 ('20261209000300_jira48_employee_deactivation_authorization.sql','create or replace function public.is_active_assigned_job_technician('),
 ('20261209000500_jira126_rental_operations.sql','create or replace function public.is_active_assigned_rental_operation('),
 ('20261217050000_p0_rental_return_custody.sql','create function public.rental_return_manifest('),
 ('20261212190000_jira126_pickup_resource_readiness.sql','create or replace function public.rental_pickup_checklist_ready('),
 ('20261219223745_configurable_job_workflow.sql','create function public.job_workflow_enforced('),
 ('20261219223745_configurable_job_workflow.sql','create function public.guard_job_workflow_operation('),
 ('20261219223745_configurable_job_workflow.sql','create or replace function public.transition_assigned_rental_operation_v1(')]
out=[]
for filename,marker in specs:
 s=(root/filename).read_text();start=s.index(marker);end=s.index('$$;',start)+3;out.append(s[start:end])
Path(sys.argv[2]).write_text('\n'.join(out))
PY
"$psql" -X -q -v ON_ERROR_STOP=1 -f "$root/tests/fixtures/jira173-phase5g/base.sql"
"$psql" -X -q -v ON_ERROR_STOP=1 -f "$tmp/canonical.sql"
"$psql" -X -q -v ON_ERROR_STOP=1 -f "$root"/supabase/migrations/*jira173_operation_scoped_rental_return.sql
"$psql" -X -q -v ON_ERROR_STOP=1 -c "create trigger guard_job_workflow_operation before update of status on rental_operations for each row execute function public.guard_job_workflow_operation();"
"$psql" -X -q -v ON_ERROR_STOP=1 -f "$root/tests/fixtures/jira173-phase5g/seed.sql"
"$psql" -X -q -v ON_ERROR_STOP=1 -f "$root/tests/fixtures/jira173-phase5g/behavior.sql" > "$tmp/behavior.log"
# Two independent sessions contend on the same booking and request ID.
cat > "$tmp/first.sql" <<'SQL'
\set ON_ERROR_STOP on
begin;
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('pickup')::text,true);
select record_rental_return(test_id('b'),test_id('j4'),test_id('concurrent'),rental_return_context(test_id('b'),test_id('j4'))->>'fingerprint','returned');
\echo LOCKED
select pg_sleep(1);
commit;
SQL
"$psql" -X -q -v ON_ERROR_STOP=1 -f "$tmp/first.sql" > "$tmp/first.log" 2>&1 &
pid=$!
for i in $(seq 1 100); do grep -q LOCKED "$tmp/first.log" && break; sleep .05; done
grep -q LOCKED "$tmp/first.log" || { cat "$tmp/first.log"; exit 1; }
"$psql" -X -q -v ON_ERROR_STOP=1 > "$tmp/second.log" <<'SQL'
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('pickup')::text,false);
select assert_true(record_rental_return(test_id('b'),test_id('j4'),test_id('concurrent'),rental_return_context(test_id('b'),test_id('j4'))->>'fingerprint','returned')->>'replayed'='true','concurrent replay');
SQL
wait "$pid"
"$psql" -X -q -v ON_ERROR_STOP=1 -c "select assert_true((select count(*)=1 from rental_return_receipts where booking_id=test_id('b4') and outcome='returned'),'one concurrent receipt');" >/dev/null
"$psql" -X -q -v ON_ERROR_STOP=1 -f "$root/tests/fixtures/jira173-phase5g/transitions.sql" > "$tmp/transitions.log"
# Contend on a real canonical operation transition, including its guard trigger.
cat > "$tmp/complete.sql" <<'SQL'
\set ON_ERROR_STOP on
begin;
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('pickup')::text,true);
select transition_assigned_rental_operation_v1(test_id('p4'),'completed',test_id('complete'));
\echo LOCKED
select pg_sleep(1);
commit;
SQL
"$psql" -X -q -v ON_ERROR_STOP=1 -f "$tmp/complete.sql" > "$tmp/complete.log" 2>&1 &
pid=$!
for i in $(seq 1 100); do grep -q LOCKED "$tmp/complete.log" && break; sleep .05; done
grep -q LOCKED "$tmp/complete.log" || { cat "$tmp/complete.log"; exit 1; }
"$psql" -X -q -v ON_ERROR_STOP=1 > "$tmp/replay.log" <<'SQL'
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('pickup')::text,false);
select assert_true(transition_assigned_rental_operation_v1(test_id('p4'),'completed',test_id('complete'))->>'replayed'='true','concurrent completion replay');
do $$begin
 begin
  perform transition_assigned_rental_operation_v1(test_id('p4'),'arrived',test_id('complete'));
  raise exception 'Expected request reuse denial';
 exception when unique_violation then null; end;
end$$;
SQL
wait "$pid"
"$psql" -X -q -v ON_ERROR_STOP=1 -c "select assert_true((select count(*)=1 from rental_operation_events where operation_id=test_id('p4') and to_status='completed'),'one completion event');" >/dev/null
review="$root/docs/jira-173-phase5g-review"
"$psql" -X -q -v ON_ERROR_STOP=1 -f "$review/post-migration-verification.sql" > "$tmp/verification.log"
"$psql" -X -q -v ON_ERROR_STOP=1 -f "$review/production-preflight.sql" > "$tmp/preflight.log"
"$psql" -X -q -v ON_ERROR_STOP=1 -f "$review/emergency-rollback.sql" > "$tmp/rollback.log"
"$psql" -X -q -v ON_ERROR_STOP=1 > "$tmp/rollback-check.log" <<'SQL'
set role authenticated;
select set_config('request.jwt.claim.sub',test_id('pickup')::text,false);
select expect_denied($q$select rental_return_context(test_id('b'),test_id('j1'))$q$);
select set_config('request.jwt.claim.sub',test_id('parent')::text,false);
select assert_true(rental_return_context(test_id('b'),test_id('j1')) is not null,'rollback restores parent');
SQL
echo "PostgreSQL 17: authorization, custody, exceptions, transitions, concurrent replay and rollback passed."
