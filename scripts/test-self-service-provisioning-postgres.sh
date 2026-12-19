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
sql -f supabase/migrations/20261219172426_secure_self_service_provisioning.sql >/dev/null
u=00000000-0000-0000-0000-000000000011
v=00000000-0000-0000-0000-000000000012
w=00000000-0000-0000-0000-000000000013
sql -qc "insert into auth.users values('$u','u@example.test',now()),('$v','v@example.test',null),('$w','w@example.test',now())" >/dev/null
as_user() { printf "set role authenticated; set test.uid='%s'; %s" "$1" "$2"; }
reject "$(as_user "$u" "select provision_customer_onboarding('Test','new')")" 'paused'
reject "$(as_user "$v" "select provision_customer_onboarding('Test','new')")" 'unverified'
reject "$(as_user "$u" "select create_business_workspace('Test','test','u@example.test','rentals','#000000','[]')")" 'legacy base denied'
reject "$(as_user "$u" "select create_guided_business_workspace('a','b','c','d','e','f','g','h','i','j','k','l')")" 'guided denied'
eq "$(q "select has_function_privilege('authenticated','provision_customer_onboarding_internal(text,text)','execute')")" f 'internal denied'
eq "$(q "select has_table_privilege('authenticated','businesses','insert')")" f 'direct insert denied'
eq "$(q "select has_function_privilege('authenticated','claim_manual_booking_allowance(uuid,text,uuid)','execute')")" f 'ledger client denied'
eq "$(q "select has_function_privilege('service_role','provision_website_builder_draft(text,text,text,text,text,text,text,text,text,text,text[],text,text,text,text,uuid)','execute')")" f 'anonymous allocator denied'
sql -qc "update secure_foundation_rollout_control set paused=false" >/dev/null
for i in $(seq 1 12); do
 (q "$(as_user "$u" "select provision_customer_onboarding('Test Business','new','starter-acceptance-1219')")" >"$root/r$i") &
done
wait
eq "$(cat "$root"/r* | grep -E '^[a-f0-9-]{36}$' | sort -u | wc -l | tr -d ' ')" 1 'concurrent same workspace'
eq "$(q "select count(*) from businesses")" 1 'single business'
eq "$(q "select slug from businesses")" starter-acceptance-1219 'hyphenated slug'
eq "$(q "select count(*) from business_entitlements where entitlement_key='pilot'")" 0 'no pilot assignment'
reject "$(as_user "$w" "select provision_customer_onboarding('Other','new','starter-acceptance-1219')")" 'slug collision'
eq "$(q "select count(*) from businesses")" 1 'collision rollback'
eq "$(q "select count(*) from business_members where user_id='$u' and role='owner'")" 1 'owner'
eq "$(q "select count(*) from business_entitlements where entitlement_key='starter' and status='active' and source='system'")" 1 'starter'
eq "$(q "select count(*) from customer_onboarding")" 1 'onboarding'
eq "$(q "$(as_user "$u" "select provision_customer_onboarding('Test Business','new','starter-acceptance-1219')")" | tail -1)" "$(q "select business_id from customer_onboarding")" 'retry'
sql -qc "create function fail_setup() returns trigger language plpgsql as \$\$begin raise exception 'injected'; end\$\$; create trigger fail_setup before insert on customer_onboarding for each row execute function fail_setup()" >/dev/null
reject "$(as_user "$w" "select provision_customer_onboarding('Failure','new')")" 'rollback'
eq "$(q "select count(*) from businesses")" 1 'business rollback'
eq "$(q "select count(*) from business_members where user_id='$w'")" 0 'membership rollback'
sql -qc "drop trigger fail_setup on customer_onboarding" >/dev/null
eq "$(q "select has_function_privilege('anon','create_website_first_workspace(text,text,text,text,text,text,text,text,text[],text,text,text,text)','execute')")" f 'anon wrapper denied'
reject "$(as_user "$v" "select create_website_first_workspace('Test','test','x','x','x','x','x','x',array['x'],'x','x','x','x')")" 'unverified website'
sql -qc "update secure_foundation_rollout_control set paused=true" >/dev/null
reject "$(as_user "$w" "select create_website_first_workspace('Test','test','x','x','x','x','x','x',array['x'],'x','x','x','x')")" 'paused website'
reject "insert into website_builder_drafts(business_id) values(gen_random_uuid())" 'paused draft'
sql -qc "update secure_foundation_rollout_control set paused=false" >/dev/null
q "$(as_user "$w" "select (create_website_first_workspace('Website','website','ignored','x','x','x','x','x',array['x'],'source','x','x','x')).id")" >/dev/null
eq "$(q "select count(*) from business_entitlements e join businesses b on b.id=e.business_id where b.slug='website' and e.entitlement_key='starter' and e.status='active'")" 1 'website starter'
eq "$(q "select count(*) from business_entitlements e join businesses b on b.id=e.business_id where b.slug='website' and e.entitlement_key='pilot' and e.status='superseded'")" 1 'pilot superseded'
business="$(q "select id from businesses where slug='starter-acceptance-1219'")"
for i in $(seq 1 18); do
 (q "select allowed from claim_manual_booking_allowance('$business','staff-$i','$u')" >"$root/m$i") &
done
wait
eq "$(grep -l '^t$' "$root"/m* | wc -l | tr -d ' ')" 10 'concurrent starter allowance'
eq "$(q "select count(*) from manual_booking_usage_ledger where business_id='$business'")" 10 'ledger boundary'
eq "$(q "select reason from claim_manual_booking_allowance('$business','$(q "select request_key from manual_booking_usage_ledger limit 1")','$u')")" idempotent 'allowance retry'
eq "$(q "select allowed from claim_manual_booking_allowance('$business','overflow','$u')")" f 'allowance overflow'
echo "Native PostgreSQL targeted provisioning: $n assertions passed; specialized website engine stubbed."
