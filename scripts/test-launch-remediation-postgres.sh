#!/usr/bin/env bash
set -euo pipefail
# Isolated local PostgreSQL only. No linked project or database URL is read.
root="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/servonas-launch-pg.XXXXXX")"
pg="${PG_BIN:-/opt/homebrew/opt/postgresql@16/bin}"
cleanup() { "$pg/pg_ctl" -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
"$pg/initdb" -U launch_harness -D "$root/data" --no-locale --encoding=UTF8 --auth=trust >/dev/null
mkdir "$root/socket"
port=$((20000 + RANDOM % 18000))
"$pg/pg_ctl" -D "$root/data" -o "-h '' -k $root/socket -p $port" -w start >/dev/null
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
export PGHOST="$root/socket" PGPORT="$port" PGDATABASE=postgres PGUSER=launch_harness
sql() { "$pg/psql" -X -h "$root/socket" -p "$port" -U launch_harness -d postgres -v ON_ERROR_STOP=1 "$@"; }
q() { sql -Atqc "$1"; }
n=0
eq() { [[ "$1" == "$2" ]] || { echo "FAIL $3: $1 != $2" >&2; exit 1; }; n=$((n+1)); }
sql -f scripts/fixtures/launch-remediation-bootstrap.sql >/dev/null
migration=(supabase/migrations/*_launch_entitlement_invitation_security.sql)
sql -f "${migration[0]}" >/dev/null
a=00000000-0000-0000-0000-000000000001
b=00000000-0000-0000-0000-000000000002
c=00000000-0000-0000-0000-000000000003
u=00000000-0000-0000-0000-000000000011
v=00000000-0000-0000-0000-000000000012
w=00000000-0000-0000-0000-000000000013
d=00000000-0000-0000-0000-000000000004
sql >/dev/null <<SQL
insert into auth.users values('$u','owner@example.test',now()),('$v','other@example.test',null),('$w','verified-other@example.test',now());
insert into businesses(id,name) values('$a','Internal'),('$b','Starter'),('$c','Legacy'),('$d','Other Starter');
set test.admin='yes'; set test.uid='$u';
insert into platform_business_owner_setups(business_id,owner_email,owner_status,customer_type) values('$a','owner@example.test','not_invited','internal_test');
insert into business_entitlements(business_id,entitlement_key,status,source,metadata) values
 ('$b','starter','active','system','{"provisioned_by":"self_service"}'),('$c','growth','active','billing_sync','{}'),('$d','starter','active','system','{"provisioned_by":"self_service"}');
SQL
eq "$(q "select entitlement_key from business_entitlements where business_id='$a'")" pilot 'internal entitlement'
eq "$(q "select count(*) from business_entitlement_audit_events where business_id='$a'")" 1 'audit'
eq "$(q "set test.admin='yes'; select ensure_internal_test_entitlement('$a','retry internal'); select count(*) from business_entitlements where business_id='$a'")" "$(printf '\n1')" 'internal idempotency'
eq "$(q "select has_function_privilege('authenticated','activate_admin_created_business_owner(uuid,uuid,text)','execute')")" f 'client activation denied'
eq "$(q "select has_function_privilege('anon','claim_manual_booking_allowance(uuid,text,uuid)','execute')")" f 'client ledger denied'
if sql -qc "select ensure_internal_test_entitlement('$c','unauthorized attempt')" >/dev/null 2>&1; then echo 'FAIL unauthorized admin'; exit 1; fi; n=$((n+1))
if sql -qc "set test.admin='yes'; select ensure_internal_test_entitlement('$c','wrong type')" >/dev/null 2>&1; then echo 'FAIL legacy mutation'; exit 1; fi; n=$((n+1))
if sql -qc "select activate_admin_created_business_owner('$a','$v','other@example.test')" >/dev/null 2>&1; then echo 'FAIL unverified activation'; exit 1; fi; n=$((n+1))
if sql -qc "select activate_admin_created_business_owner('$a','$w','verified-other@example.test')" >/dev/null 2>&1; then echo 'FAIL cross-tenant activation'; exit 1; fi; n=$((n+1))
if sql -qc "set role authenticated; select activate_admin_created_business_owner('$a','$u','owner@example.test')" >/dev/null 2>&1; then echo 'FAIL client activation'; exit 1; fi; n=$((n+1))
sql -qc "create function fail_membership() returns trigger language plpgsql as \$\$begin raise exception 'injected'; end\$\$; create trigger fail_membership before insert on business_members for each row execute function fail_membership();" >/dev/null
if sql -qc "select activate_admin_created_business_owner('$a','$u','owner@example.test')" >/dev/null 2>&1; then echo 'FAIL injected rollback'; exit 1; fi; n=$((n+1))
eq "$(q "select count(*) from business_members where business_id='$a'")" 0 'membership rollback'
eq "$(q "select owner_status from platform_business_owner_setups where business_id='$a'")" not_invited 'status rollback'
sql -qc "drop trigger fail_membership on business_members; drop function fail_membership();" >/dev/null
sql -qc "select activate_admin_created_business_owner('$a','$u','owner@example.test'); select activate_admin_created_business_owner('$a','$u','owner@example.test');" >/dev/null
eq "$(q "select count(*) from business_members where business_id='$a' and user_id='$u' and role='owner'")" 1 'owner activation retry'
sql -qc "set test.admin='yes'; set test.uid='$u'; select admin_mark_owner_invitation_status('$a','invited',now(),null,'$u')" >/dev/null
eq "$(q "select owner_status from platform_business_owner_setups where business_id='$a'")" activated 'no status regression'
eq "$(q "select allowed from claim_manual_booking_allowance('$c','legacy',null)")" t 'legacy unmetered'
# Independent PostgreSQL sessions race for ten slots.
for i in $(seq 1 18); do (q "select allowed from claim_manual_booking_allowance('$b','request-$i',null)" > "$root/r$i") & done
wait
eq "$(grep -l '^t$' "$root"/r* | wc -l | tr -d ' ')" 10 'concurrent allowance'
eq "$(q "select count(*) from manual_booking_usage_ledger where business_id='$b' and state='reserved'")" 10 'ledger count'
eq "$(q "select allowed from claim_manual_booking_allowance('$b','overflow',null)")" f 'limit boundary'
eq "$(q "select allowed from claim_manual_booking_allowance('$d','request-1',null)")" t 'other tenant allowance'
eq "$(q "select count(*) from manual_booking_usage_ledger where business_id='$b' and state='reserved'")" 10 'tenant ledger isolation'
key="$(q "select request_key from manual_booking_usage_ledger where business_id='$b' limit 1")"
eq "$(q "select reason from claim_manual_booking_allowance('$b','$key',null)")" idempotent 'retry'
sql -qc "update manual_booking_usage_ledger set state='released' where business_id='$b' and request_key='$key'" >/dev/null
eq "$(q "select allowed from claim_manual_booking_allowance('$b','$key',null)")" t 'released retry'
eq "$(q "select count(*) from business_entitlements where business_id='$c' and entitlement_key='growth'")" 1 'legacy unchanged'
echo "Native PostgreSQL launch remediation: $n assertions passed (targeted prerequisite fixture; not full Supabase rehearsal)."
