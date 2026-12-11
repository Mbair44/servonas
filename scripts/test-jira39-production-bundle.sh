#!/usr/bin/env bash
set -Eeuo pipefail

# Apply the exact reviewed Jira #39 production bundle to the disposable local
# Supabase database produced by the repository bootstrap. This is intentionally
# never pointed at a hosted or production database.
repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work_root="$(mktemp -d "${TMPDIR:-/tmp}/jira39-bundle-stack.XXXXXX")"
cleanup(){
  if [[ -n "$work_root" && -d "$work_root/supabase" ]]; then
    pnpm dlx supabase@3.5.0 stop --workdir "$work_root" >/dev/null 2>&1 || true
    rm -rf "$work_root"
  fi
  rmdir "$work_root" 2>/dev/null || true
}
trap cleanup EXIT

if ! TICKET39_KEEP_LOCAL_STACK=1 TICKET39_SUPABASE_ROOT="$work_root" bash "$repo_root/scripts/bootstrap-ticket39-supabase.sh"; then
  echo "disposable Supabase bootstrap failed" >&2
  [[ -f "$work_root/start.log" ]] && { echo '--- Supabase start log (tail) ---' >&2; tail -240 "$work_root/start.log" >&2; }
  [[ -d "$work_root/diagnostics" ]] && find "$work_root/diagnostics" -type f -maxdepth 1 -print -exec sed -n '1,120p' {} \; >&2
  exit 1
fi
[[ -f "$work_root/ticket39.local.env" ]] || { echo "bootstrap did not create $work_root/ticket39.local.env" >&2; find "$work_root" -maxdepth 2 -type f -print >&2; exit 1; }
set -a
source "$work_root/ticket39.local.env"
set +a

psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/docs/jira39-release2-production-package/combined.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$repo_root/docs/jira39-release2-production-package/post-migration.sql" >/dev/null
psql "$DB_URL" -X -v ON_ERROR_STOP=1 <<'SQL'
do $$
begin
  if to_regprocedure('public.commit_booking_amendment_setup_derived(uuid,uuid,uuid,uuid)') is null then
    raise exception 'exact Jira #39 production bundle did not install derived commit function';
  end if;
  if (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname in (
    'persist_booking_amendment_financial_snapshot',
    'create_booking_amendment_refund_intent',
    'commit_booking_amendment_setup_derived'
  )) <> 3 then
    raise exception 'exact Jira #39 production bundle installed an incomplete function set';
  end if;
end $$;
select 'exact Jira #39 production bundle applied successfully' as result;
SQL
