#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$(mktemp -d "${TMPDIR:-/tmp}/servonas-self-service-pg.XXXXXX")"
pg="${PG_BIN:-/opt/homebrew/opt/postgresql@16/bin}"
cleanup() { "$pg/pg_ctl" -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
"$pg/initdb" -U harness -D "$root/data" --no-locale --encoding=UTF8 --auth=trust >/dev/null
mkdir "$root/socket"
port=$((20000 + RANDOM % 18000))
"$pg/pg_ctl" -D "$root/data" -o "-h '' -k $root/socket -p $port" -w start >/dev/null
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
sql() { "$pg/psql" -X -h "$root/socket" -p "$port" -U harness -d postgres -v ON_ERROR_STOP=1 "$@"; }
q() { sql -Atqc "$1"; }
as_user() { printf "set role authenticated; set test.uid='%s'; %s" "$1" "$2"; }
n=0
eq() { [[ "$1" == "$2" ]] || { echo "FAIL $3: $1 != $2" >&2; exit 1; }; n=$((n+1)); }
reject() { if sql -qc "$1" >/dev/null 2>&1; then echo "FAIL $2" >&2; exit 1; fi; n=$((n+1)); }
sql -f scripts/fixtures/self-service-provisioning-bootstrap.sql >/dev/null
# Load the real base and canonical provisioner bodies from their migrations.
python3 - "$root" <<'PY'
from pathlib import Path
import sys
out=Path(sys.argv[1])
s=Path('supabase/migrations/20260727001000_epic_2_1_checkpoint_1_onboarding_foundation.sql').read_text()
a=s.index('create or replace function public.create_business_workspace(')
b=s.index('grant execute on function public.create_business_workspace',a)
(out/'base.sql').write_text(s[a:b])
s=Path('supabase/migrations/20261218140146_phase2c_rental_activation.sql').read_text()
(out/'canonical.sql').write_text(s[:s.index('-- Only the new self-service')])
s=Path('supabase/migrations/20261122000100_three_tier_pricing_phase_b.sql').read_text()
a=s.index('create or replace function public.pricing_billing_cycle_bounds(')
b=s.index('end $$;',a)+len('end $$;')
(out/'bounds.sql').write_text(s[a:b])
s=Path('supabase/migrations/20261219142748_launch_entitlement_invitation_security.sql').read_text()
a=s.index('create or replace function public.claim_manual_booking_allowance(')
b=s.index('revoke all on function public.claim_manual_booking_allowance',a)
(out/'allowance.sql').write_text(s[a:b]+'''
revoke all on function public.claim_manual_booking_allowance(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.claim_manual_booking_allowance(uuid,text,uuid) to service_role;
''')
PY
sql -f "$root/base.sql" >/dev/null
sql -f "$root/canonical.sql" >/dev/null
sql -f "$root/bounds.sql" >/dev/null
sql -f "$root/allowance.sql" >/dev/null
sql -qc "create function public.create_guided_business_workspace(text,text,text,text,text,text,text,text,text,text,text,text,text) returns public.businesses language sql as \$\$select null::public.businesses\$\$" >/dev/null
sql -f supabase/migrations/20261219172426_secure_self_service_provisioning.sql >/dev/null
sql -f supabase/migrations/20261220050000_phase3g_minimal_registration.sql >/dev/null

sql -qc 'create function public.is_business_member(b uuid) returns boolean language sql stable security definer as $$select exists(select 1 from public.business_members where business_id=b and user_id=auth.uid())$$' >/dev/null
sql -f supabase/migrations/20261220060000_phase3g_personalized_setup.sql >/dev/null
sql -f scripts/fixtures/phase3g3-defaults-bootstrap.sql >/dev/null
sql -f supabase/migrations/20261220070000_phase3g_intelligent_defaults.sql >/dev/null
u=00000000-0000-0000-0000-000000000011
sql -qc "insert into auth.users values('$u','u@example.test',now()); update secure_foundation_rollout_control set paused=false; update minimal_registration_control set enabled=true" >/dev/null
for i in $(seq 1 8); do
 (q "$(as_user "$u" "select complete_minimal_registration('Concurrent',0)")" | tail -1 >"$root/complete$i") &
done
wait
eq "$(cat "$root"/complete* | sort -u | wc -l | tr -d ' ')" 1 'one concurrent result'
eq "$(q "select count(*) from businesses")" 1 'one workspace'
eq "$(q "select count(*) from business_defaults_review")" 1 'one review record'
eq "$(q "select count(*) from booking_settings where enabled=false and rental_deposit_percent=0")" 1 'safe booking defaults'
eq "$(q "select count(*) from booking_availability")" 7 'one weekly schedule'
eq "$(q "select count(*) from business_website_settings")" 0 'no website'
echo "Phase 3G.3 native concurrency: $n assertions passed."
