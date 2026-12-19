#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
pg="$(pg_config --bindir)"
root="$(mktemp -d "${TMPDIR:-/tmp}/job-workflow.XXXXXXXX")"
cleanup(){
 if [[ -f "$root/data/postmaster.pid" ]]; then "$pg/pg_ctl" -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; fi
 rm -rf "$root"
}
trap cleanup EXIT
"$pg/initdb" -D "$root/data" -A trust --no-locale -U workflow_test >/dev/null
"$pg/pg_ctl" -D "$root/data" -l "$root/server.log" -o "-c listen_addresses='' -k $root" -w start >/dev/null
unset PGHOST PGPORT PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS
sql=("$pg/psql" -X -q -v ON_ERROR_STOP=1 -h "$root" -U workflow_test -d postgres)
"${sql[@]}" -f scripts/p0_rental_return_fixture.sql >/dev/null
"${sql[@]}" -f supabase/migrations/20261217050000_p0_rental_return_custody.sql >/dev/null
"${sql[@]}" -f scripts/job_workflow_fixture.sql >/dev/null
awk '/^create or replace function public.rental_pickup_checklist_ready/{copy=1} /^revoke all on function public.rental_pickup_checklist_ready/{copy=0} copy' \
 supabase/migrations/20261212190000_jira126_pickup_resource_readiness.sql > "$root/readiness.sql"
awk '/^create or replace function public.rental_job_completion_ready/{copy=1} /^revoke all on function public.rental_job_completion_ready/{copy=0} copy' \
 supabase/migrations/20261212190000_jira126_pickup_resource_readiness.sql >> "$root/readiness.sql"
"${sql[@]}" -f "$root/readiness.sql" >/dev/null
"${sql[@]}" -f supabase/migrations/*_configurable_job_workflow.sql >/dev/null
"${sql[@]}" -f scripts/job_workflow_behavioral.sql
