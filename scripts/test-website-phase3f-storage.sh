#!/usr/bin/env bash
set -euo pipefail
for key in SUPABASE_ACCESS_TOKEN SUPABASE_PROJECT_REF SUPABASE_DB_URL; do
  [[ -z "${!key:-}" ]] || { echo "Unset $key for disposable validation" >&2; exit 1; }
done
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/servonas-phase3f.XXXXXX")
cleanup(){
  if [[ -d "$work/supabase" ]]; then
    pnpm dlx supabase@3.5.0 stop --workdir "$work" >/dev/null 2>&1 || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT
PHASE3F_LOCAL_STORAGE=1 TICKET39_KEEP_LOCAL_STACK=1 TICKET39_SUPABASE_ROOT="$work" \
  bash "$root/scripts/bootstrap-ticket39-supabase.sh"
pnpm dlx supabase@3.5.0 status --workdir "$work" --output env > "$work/status.env"
set -a
source "$work/status.env"
set +a
# The bootstrap verifies DB_URL is loopback. Check the API endpoint again.
node -e 'for(const k of ["API_URL","DB_URL"]){const u=new URL(process.env[k]);if(u.hostname!=="127.0.0.1")throw Error("Nonlocal "+k)}'
node --import tsx "$root/scripts/website-phase3f-storage.mjs"
