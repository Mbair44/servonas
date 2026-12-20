#!/usr/bin/env bash
set -euo pipefail
[[ "${CI:-}" == true && "${PHASE3G7_DISPOSABLE:-}" == true ]] || { echo 'Disposable CI only' >&2; exit 1; }
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS DATABASE_URL
export PGPASSWORD=postgres
sql(){ psql -X -h 127.0.0.1 -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
q(){ sql -qAtc "$1"; }
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
u=37000000-0000-4000-8000-000000000011
v=37000000-0000-4000-8000-000000000012
bad=37000000-0000-4000-8000-000000000013
actor(){ printf "set request.jwt.claim.sub='%s'; set role authenticated; %s" "$1" "$2"; }
reject(){ if sql -qc "$1" >/dev/null 2>&1; then echo "FAIL: expected rejection $2" >&2; exit 1; fi; }
eq(){ [[ "$1" == "$2" ]] || { echo "FAIL: $3 ($1 != $2)" >&2; exit 1; }; }
parallel(){
 local name=$1 statement=$2
 mkdir "$tmp/$name"
 for i in $(seq 1 16); do
  (if q "$statement" >"$tmp/$name/$i" 2>"$tmp/$name/$i.err"; then echo ok; else echo failed; fi >"$tmp/$name/$i.status") &
 done
 wait
 eq "$(grep -l '^ok$' "$tmp/$name/"*.status | wc -l | tr -d ' ')" 16 "$name sessions"
}
sql -qc "create schema g7_validation;
 create table g7_validation.old_businesses as select id,to_jsonb(b) data from public.businesses b;
 create table g7_validation.old_websites as select business_id,to_jsonb(w) data from public.business_website_settings w;
 create table g7_validation.old_accounts as select business_id,to_jsonb(a) data from public.business_payment_accounts a;
 create table g7_validation.old_entitlements as select id,to_jsonb(e) data from public.business_entitlements e;
 insert into auth.users(id,email,email_confirmed_at) values
 ('$u','g7-owner@example.invalid',now()),('$v','g7-other@example.invalid',now()),('$bad','g7-unverified@example.invalid',null);
 update public.secure_foundation_rollout_control set paused=false;
 update public.minimal_registration_control set enabled=true;" >/dev/null
reject "$(actor "$bad" "select public.complete_minimal_registration('Unverified',0)")" unverified
parallel provision "$(actor "$u" "select public.complete_minimal_registration('G7 Owner',0)")"
eq "$(grep -hE '^[a-f0-9-]{36}$' "$tmp/provision/"[0-9]* | sort -u | wc -l | tr -d ' ')" 1 'one workspace result'
business=$(q "select business_id from public.minimal_registration_drafts where user_id='$u'")
other=$(q "$(actor "$v" "select public.complete_minimal_registration('G7 Other',0)")" | tail -1)
[[ -n "$business" && -n "$other" && "$business" != "$other" ]]
eq "$(q "select count(*) from public.business_members where user_id='$u'")" 1 'one membership'
eq "$(q "select count(*) from public.business_entitlements where business_id='$business' and entitlement_key='starter' and status='active'")" 1 'starter'
reject "$(actor "$v" "select public.update_personalized_workspace_setup('$business',1,array['inventory'],null,null)")" 'tenant isolation'
reject "$(actor "$v" "select public.reserve_stripe_connect('$business')")" 'cross tenant Connect'
reject "$(actor "$v" "select public.reserve_subscription_checkout('$business','growth','{}')")" 'billing service only'
parallel connect "$(actor "$u" "select public.reserve_stripe_connect('$business')")"
eq "$(grep -h '"reservation_id"' "$tmp/connect/"[0-9]* | sort -u | wc -l | tr -d ' ')" 1 'one Connect reservation'
parallel checkout "set role service_role; select public.reserve_subscription_checkout('$business','growth','{\"priceId\":\"price_test\"}')"
eq "$(grep -h '"attempt_id"' "$tmp/checkout/"[0-9]* | sort -u | wc -l | tr -d ' ')" 1 'one checkout reservation'
parallel allowance "set role service_role; select allowed from public.claim_manual_booking_allowance('$business','g7-'||pg_backend_pid(),'$u')"
eq "$(grep -h '^t$' "$tmp/allowance/"[0-9]* | wc -l | tr -d ' ')" 10 'ten allowed'
eq "$(grep -h '^f$' "$tmp/allowance/"[0-9]* | wc -l | tr -d ' ')" 6 'six rejected'
# Optimistic autosave: one writer wins, all others receive a conflict.
version=$(q "select version from public.personalized_workspace_setup where business_id='$business'")
mkdir "$tmp/autosave"
for i in $(seq 1 12); do
 (if q "$(actor "$u" "select public.update_personalized_workspace_setup('$business',$version,array['inventory'],null,null)")" >"$tmp/autosave/$i" 2>/dev/null; then echo ok; else echo conflict; fi >"$tmp/autosave/$i.status") &
done
wait
eq "$(grep -l '^ok$' "$tmp/autosave/"*.status | wc -l | tr -d ' ')" 1 'one autosave winner'
q "$(actor "$u" "select public.set_onboarding_reminders('$business',true)")" >/dev/null
q "update public.onboarding_reminder_preferences set enabled_at=now()-interval '25 hours' where business_id='$business';
 update public.personalized_workspace_setup set updated_at=now()-interval '25 hours' where business_id='$business';" >/dev/null
mkdir "$tmp/reminder"
for i in $(seq 1 12); do
 (q "select public.claim_onboarding_reminder('$business','$u',1,array[24,72,168,336],array['inventory'],'{}','g7-owner@example.invalid')" >"$tmp/reminder/$i") &
done
wait
eq "$(grep -h '^t$' "$tmp/reminder/"* | wc -l | tr -d ' ')" 1 'one reminder claim'
q "select public.disable_onboarding_reminders('$business','$u')" >/dev/null
eq "$(q "select count(*) from public.due_onboarding_reminders(array[24,72,168,336]) where business_id='$business'")" 0 'opt out'
eq "$(q "select count(*) from g7_validation.old_businesses o join public.businesses b on b.id=o.id where to_jsonb(b)<>o.data")" 0 'legacy business unchanged'
eq "$(q "select count(*) from g7_validation.old_websites o left join public.business_website_settings w using(business_id) where w.business_id is null or to_jsonb(w)<>o.data")" 0 'legacy websites unchanged'
eq "$(q "select count(*) from g7_validation.old_accounts o left join public.business_payment_accounts a on a.business_id=o.business_id and to_jsonb(a)=o.data where a.id is null")" 0 'legacy accounts unchanged'
eq "$(q "select count(*) from g7_validation.old_entitlements o left join public.business_entitlements e using(id) where e.id is null or to_jsonb(e)<>o.data")" 0 'legacy entitlements unchanged'
echo 'Phase 3G.7 native concurrency and preservation passed: provisioning, autosave, Connect, checkout, allowance, reminders.'
