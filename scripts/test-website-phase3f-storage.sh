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
export PHASE3F_STATE_FILE="$work/state.json"
node --import tsx "$root/scripts/website-phase3f-storage.mjs"
export NEXT_PUBLIC_SUPABASE_URL="$API_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY"
export SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" WEBSITE_VISUAL_PUBLIC_ENABLED=true
export WEBSITE_BOOKING_SIGNING_SECRET=local-only-phase3f-booking-signing-secret-123456789
export SERVONAS_SUBDOMAINS_ENABLED=true NEXT_PUBLIC_APP_URL=http://127.0.0.1:4192
pnpm exec next dev --hostname 127.0.0.1 --port 4192 > "$work/next.log" 2>&1 &
server=$!
stop_server(){ kill "$server" >/dev/null 2>&1 || true; }
trap 'stop_server; cleanup' EXIT
for attempt in $(seq 1 90); do
  if curl -fsS http://127.0.0.1:4192/robots.txt >/dev/null 2>&1; then break; fi
  if ! kill -0 "$server" 2>/dev/null; then tail -80 "$work/next.log"; exit 1; fi
  sleep 2
done
if ! node --import tsx "$root/scripts/website-phase3f-smoke.mjs"; then
  tail -100 "$work/next.log"; exit 1
fi
