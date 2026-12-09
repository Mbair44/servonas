#!/usr/bin/env bash
set -euo pipefail
root="$(mktemp -d)"; trap 'rm -rf "$root"' EXIT
pg_bin="${PG_BIN_DIR:-}"
if [[ -z "$pg_bin" ]]; then for prefix in "$(brew --prefix postgresql@16 2>/dev/null || true)" /opt/homebrew/opt/postgresql@16 /usr/local/opt/postgresql@16; do [[ -x "$prefix/bin/psql" && -x "$prefix/bin/initdb" && -x "$prefix/bin/pg_ctl" ]] && pg_bin="$prefix/bin" && break; done; fi
[[ -n "$pg_bin" && -x "$pg_bin/psql" ]] || { echo "PostgreSQL 16 tools required" >&2; exit 2; }
socket="$root/socket"; mkdir "$socket"; port=$((54330 + RANDOM % 200)); "$pg_bin/initdb" -D "$root/data" -A trust --no-locale -U postgres >/dev/null
if ! "$pg_bin/pg_ctl" -D "$root/data" -l "$root/postgres.log" -o "-c listen_addresses='' -k '$socket' -p $port -c shared_memory_type=mmap" -w start >/dev/null; then
 cat "$root/postgres.log" >&2
 exit 1
fi
trap '"$pg_bin/pg_ctl" -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"' EXIT
psql=("$pg_bin/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres)
"${psql[@]}" <<'SQL'
create extension pgcrypto;
create role service_role nologin;
create role anon nologin;
create role authenticated nologin;
create table public.businesses(id uuid primary key);
create table public.customer_messages(business_id uuid not null,id uuid not null,direction text not null,primary key(business_id,id));
create table public.mobile_device_registrations(id uuid primary key,business_id uuid not null,is_active boolean not null default true,deactivated_at timestamptz,updated_at timestamptz not null default now());
create table public.inbound_message_push_outbox(id uuid primary key,business_id uuid not null,message_id uuid not null,device_registration_id uuid not null,status text not null,provider_outcome jsonb not null default '{}'::jsonb,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),delivered_at timestamptz);
SQL
"${psql[@]}" <<'SQL'
insert into businesses values('00000000-0000-0000-0000-000000000009');
insert into customer_messages values('00000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000009','inbound');
insert into mobile_device_registrations values('20000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000009',true,null,'2026-12-08T00:00:00+00:00');
insert into inbound_message_push_outbox(id,business_id,message_id,device_registration_id,status,provider_outcome,delivered_at) values('30000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000009','20000000-0000-0000-0000-000000000009','delivered','{}',now());
SQL
baseline_counts=$("${psql[@]}" -At -c "select (select count(*)::text from inbound_message_push_outbox where id='30000000-0000-0000-0000-000000000009')||(select count(*)::text from customer_messages where id='10000000-0000-0000-0000-000000000009')||(select count(*)::text from mobile_device_registrations where id='20000000-0000-0000-0000-000000000009')")
success_snapshot=$("${psql[@]}" -At -c "select jsonb_build_object('outbox',(select to_jsonb(x) from inbound_message_push_outbox x where id='30000000-0000-0000-0000-000000000009'),'message',(select to_jsonb(x) from customer_messages x where id='10000000-0000-0000-0000-000000000009'),'device',(select to_jsonb(x) from mobile_device_registrations x where id='20000000-0000-0000-0000-000000000009'))")
foundation_dump="$root/foundation.sql"
"$pg_bin/pg_dump" -h "$socket" -p "$port" -U postgres -d postgres --clean --if-exists >"$foundation_dump"
rollback_db="phase4b_rollback_${RANDOM}"
"$pg_bin/createdb" -h "$socket" -p "$port" -U postgres "$rollback_db"
"$pg_bin/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d "$rollback_db" -f "$foundation_dump" >/dev/null
rbpsql=("$pg_bin/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d "$rollback_db")
rollback_snapshot=$("${rbpsql[@]}" -At -c "select jsonb_build_object('outbox',(select to_jsonb(x) from inbound_message_push_outbox x where id='30000000-0000-0000-0000-000000000009'),'message',(select to_jsonb(x) from customer_messages x where id='10000000-0000-0000-0000-000000000009'),'device',(select to_jsonb(x) from mobile_device_registrations x where id='20000000-0000-0000-0000-000000000009'))")
"${psql[@]}" -f scripts/phase4b_receipt_preflight.sql >/dev/null
"${psql[@]}" -f scripts/phase4b_receipt_apply_atomic.sql >/dev/null
echo 'PRESERVATION_CHECK: compare original fields immediately after migration'
success_after_snapshot=$("${psql[@]}" -At -c "select jsonb_build_object('outbox',(select to_jsonb(x) - array['receipt_status','receipt_attempt_count','receipt_next_attempt_at','receipt_lease_owner','receipt_lease_expires_at','receipt_checked_at'] from inbound_message_push_outbox x where id='30000000-0000-0000-0000-000000000009'),'message',(select to_jsonb(x) from customer_messages x where id='10000000-0000-0000-0000-000000000009'),'device',(select to_jsonb(x) from mobile_device_registrations x where id='20000000-0000-0000-0000-000000000009'))")
if [[ "$success_after_snapshot" != "$success_snapshot" ]]; then
 echo 'PRESERVATION_CHECK_FAILED: original-field snapshot differs'
 echo "before=$success_snapshot"
 echo "after=$success_after_snapshot"
 diff_text=$(diff -u <(printf '%s\n' "$success_snapshot") <(printf '%s\n' "$success_after_snapshot") || true)
 echo "diff=$diff_text"
 exit 1
fi
echo 'PRESERVATION_CHECK: original fields unchanged'
echo 'PRESERVATION_CHECK: historical snapshot unchanged'
"${psql[@]}" <<'SQL'
insert into businesses values('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into customer_messages values('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','inbound'),('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','inbound');
insert into mobile_device_registrations values('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',true,null,'2026-12-08T00:00:00+00:00'),('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002',true,null,'2026-12-08T00:00:00+00:00'),('20000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002',true,null,'2026-12-08T00:00:00+00:00');
insert into inbound_message_push_outbox(id,business_id,message_id,device_registration_id,status,provider_outcome,delivered_at) values
 ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','delivered','{"ticket_id":"ticket-a","device_registration_updated_at":"2026-12-08T00:00:00+00:00"}',now()),
 ('30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','delivered','{"ticket_id":"ticket-b","device_registration_updated_at":"2026-12-08T00:00:00+00:00"}',now());
SQL
"${psql[@]}" -At -c "select id from claim_inbound_message_push_receipts(1,'concurrent-alpha');" >"$root/claim-a" & p1=$!
"${psql[@]}" -At -c "select id from claim_inbound_message_push_receipts(1,'concurrent-bravo');" >"$root/claim-b" & p2=$!
wait "$p1" "$p2"; test "$(sort -u "$root/claim-a" "$root/claim-b" | sed '/^$/d' | wc -l | tr -d ' ')" = 2
"${psql[@]}" <<'SQL'
update inbound_message_push_outbox set receipt_lease_owner=null,receipt_lease_expires_at=null where receipt_status='pending';
do $$ declare n int; begin select count(*) into n from claim_inbound_message_push_receipts(100,'owner-alpha'); if n<>2 then raise exception 'initial claim expected two rows, got %',n; end if; end $$;
-- A completed row is idempotent and is never claimable again.
select public.complete_inbound_message_push_receipt('30000000-0000-0000-0000-000000000001','owner-alpha','confirmed','{"receipt_status":"confirmed"}');
do $$ declare n int; begin select count(*) into n from claim_inbound_message_push_receipts(100,'owner-again'); if n<>0 then raise exception 'already-leased or completed rows were reclaimable'; end if; end $$;
-- Lease ownership and expiry are enforced: stale owner cannot complete after replacement claim.
update inbound_message_push_outbox set receipt_status='uncertain',receipt_next_attempt_at=now(),receipt_lease_owner=null,receipt_lease_expires_at=null where id='30000000-0000-0000-0000-000000000002';
select public.claim_inbound_message_push_receipts(1,'owner-bravo');
update inbound_message_push_outbox set receipt_lease_expires_at=now()-interval '1 second' where id='30000000-0000-0000-0000-000000000002';
select public.claim_inbound_message_push_receipts(1,'owner-charlie');
do $$ begin if public.complete_inbound_message_push_receipt('30000000-0000-0000-0000-000000000002','owner-bravo','confirmed','{}') then raise exception 'stale owner completed receipt'; end if; if not public.complete_inbound_message_push_receipt('30000000-0000-0000-0000-000000000002','owner-charlie','permanent_failure','{"receipt_reason":"invalid_device"}',null,true,'2026-12-08T00:00:00+00:00') then raise exception 'current owner failed completion'; end if; end $$;
do $$ begin if (select is_active from mobile_device_registrations where id='20000000-0000-0000-0000-000000000002') then raise exception 'invalid device was not atomically deactivated'; end if; end $$;
-- Cross-tenant device references and refreshed registrations cannot be deactivated by a delayed receipt.
insert into inbound_message_push_outbox(id,business_id,message_id,device_registration_id,status,provider_outcome,delivered_at) values
 ('30000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','delivered','{"ticket_id":"ticket-cross","device_registration_updated_at":"2026-12-08T00:00:00+00:00"}',now()),
 ('30000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','delivered','{"ticket_id":"ticket-delayed","device_registration_updated_at":"2026-12-08T00:00:00+00:00"}',now());
select public.claim_inbound_message_push_receipts(2,'owner-delta');
update mobile_device_registrations set updated_at=now() where id='20000000-0000-0000-0000-000000000001';
do $$ begin if not public.complete_inbound_message_push_receipt('30000000-0000-0000-0000-000000000005','owner-delta','permanent_failure','{"receipt_reason":"invalid_device"}',null,true,'2026-12-08T00:00:00+00:00') then raise exception 'cross-tenant completion failed'; end if; if not public.complete_inbound_message_push_receipt('30000000-0000-0000-0000-000000000006','owner-delta','permanent_failure','{"receipt_reason":"invalid_device"}',null,true,'2026-12-08T00:00:00+00:00') then raise exception 'delayed completion failed'; end if; if not (select is_active from mobile_device_registrations where id='20000000-0000-0000-0000-000000000003') then raise exception 'cross-tenant device was deactivated'; end if; if not (select is_active from mobile_device_registrations where id='20000000-0000-0000-0000-000000000001') then raise exception 'refreshed device was deactivated'; end if; end $$;
-- Exhausted uncertain rows with NULL next-attempt are terminal for polling.
insert into inbound_message_push_outbox(id,business_id,message_id,device_registration_id,status,provider_outcome,delivered_at,receipt_status,receipt_attempt_count,receipt_next_attempt_at) values('30000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','delivered','{"ticket_id":"ticket-exhausted"}',now(),'uncertain',6,null);
do $$ begin if exists(select 1 from claim_inbound_message_push_receipts(100,'owner-exhausted')) then raise exception 'exhausted receipt was claimable'; end if; end $$;
-- Credential failures never deactivate a registration.
insert into inbound_message_push_outbox(id,business_id,message_id,device_registration_id,status,provider_outcome,delivered_at) values('30000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','delivered','{"ticket_id":"ticket-credentials"}',now());
select public.claim_inbound_message_push_receipts(1,'owner-credentials');
select public.complete_inbound_message_push_receipt('30000000-0000-0000-0000-000000000004','owner-credentials','permanent_failure','{"receipt_reason":"provider_credentials_invalid"}',null,false,null);
do $$ begin if not (select is_active from mobile_device_registrations where id='20000000-0000-0000-0000-000000000001') then raise exception 'credential failure deactivated device'; end if; end $$;
-- SECURITY DEFINER entry points are service-role-only.
do $$ begin if has_function_privilege('anon','public.claim_inbound_message_push_receipts(integer,text)','execute') or has_function_privilege('authenticated','public.claim_inbound_message_push_receipts(integer,text)','execute') or has_function_privilege('anon','public.complete_inbound_message_push_receipt(uuid,text,text,jsonb,timestamp with time zone,boolean,timestamp with time zone)','execute') or has_function_privilege('authenticated','public.complete_inbound_message_push_receipt(uuid,text,text,jsonb,timestamp with time zone,boolean,timestamp with time zone)','execute') or not has_function_privilege('service_role','public.complete_inbound_message_push_receipt(uuid,text,text,jsonb,timestamp with time zone,boolean,timestamp with time zone)','execute') then raise exception 'receipt RPC grants are not service-role-only'; end if; end $$;
do $$ begin
 if not exists (select 1 from public.mobile_push_receipt_exhaustion_diagnostics where id='30000000-0000-0000-0000-000000000003') then raise exception 'exhausted receipt is not observable'; end if;
 if has_table_privilege('anon','public.mobile_push_receipt_exhaustion_diagnostics','select') or has_table_privilege('authenticated','public.mobile_push_receipt_exhaustion_diagnostics','select') or not has_table_privilege('service_role','public.mobile_push_receipt_exhaustion_diagnostics','select') then raise exception 'diagnostic privileges are not service-role-only'; end if;
end $$;
do $$ declare claim_oid oid := to_regprocedure('public.claim_inbound_message_push_receipts(integer,text)'); complete_oid oid := to_regprocedure('public.complete_inbound_message_push_receipt(uuid,text,text,jsonb,timestamptz,boolean,timestamptz)'); begin
 if claim_oid is null or complete_oid is null then raise exception 'exact receipt signatures missing'; end if;
 if has_function_privilege('anon',claim_oid,'execute') or has_function_privilege('authenticated',claim_oid,'execute') or has_function_privilege('anon',complete_oid,'execute') or has_function_privilege('authenticated',complete_oid,'execute') then raise exception 'explicit receipt grants remain'; end if;
 if not has_function_privilege('service_role',claim_oid,'execute') or not has_function_privilege('service_role',complete_oid,'execute') then raise exception 'service_role receipt grants missing'; end if;
end $$;
select 'mobile push receipt reconciliation PostgreSQL integration passed' as result;
SQL
echo 'HANDOFF_CHECK: execute post-verification SQL'
if ! "${psql[@]}" -f scripts/phase4b_receipt_postverify.sql >"$root/postverify.log" 2>&1; then
 echo 'HANDOFF_CHECK_FAILED: post-verification SQL'; sed -n '1,160p' "$root/postverify.log"; exit 1
fi
echo 'HANDOFF_CHECK: post-verification SQL passed'
set +e
"$pg_bin/psql" -X -v ON_ERROR_STOP=0 -h "$socket" -p "$port" -U postgres -d postgres <<'SQL' >/dev/null 2>&1
begin;
alter table public.inbound_message_push_outbox add column phase4b_rollback_probe integer;
do $$ begin raise exception 'intentional rollback assertion'; end $$;
commit;
SQL
rollback_status=$?
set -e
echo "HANDOFF_CHECK: intentional probe exit=$rollback_status"
test "$rollback_status" -eq 0
test "$("${psql[@]}" -At -c "select count(*) from information_schema.columns where table_schema='public' and table_name='inbound_message_push_outbox' and column_name='phase4b_rollback_probe';")" = 0
test "$("${psql[@]}" -At -c "select (select count(*)::text from inbound_message_push_outbox where id='30000000-0000-0000-0000-000000000009')||(select count(*)::text from customer_messages where id='10000000-0000-0000-0000-000000000009')||(select count(*)::text from mobile_device_registrations where id='20000000-0000-0000-0000-000000000009')")" = "$baseline_counts"
rollback_copy="$root/phase4b-atomic-rollback.sql"
sed '$s/^commit;$/do \$\$ begin raise exception '\''forced handoff assertion failure'\''; end \$\$;/' scripts/phase4b_receipt_apply_atomic.sql >"$rollback_copy"
echo 'ROLLBACK_CHECK: execute atomic handoff with forced assertion'
set +e
"${rbpsql[@]}" -f "$rollback_copy" >"$root/rollback.log" 2>&1
rollback_atomic_status=$?
set -e
trap 'status=$?; if [[ "$status" -ne 0 ]]; then echo "ROLLBACK_CHECK_FAILED: assertion status=$status"; cat "$root/rollback.log"; fi; exit "$status"' ERR
test "$rollback_atomic_status" -ne 0
grep -Fq 'forced handoff assertion failure' "$root/rollback.log" || { echo 'ROLLBACK_CHECK_FAILED: intended assertion missing'; cat "$root/rollback.log"; exit 1; }
echo 'ROLLBACK_CHECK: receipt columns and functions absent'
test "$("${rbpsql[@]}" -At -c "select count(*) from information_schema.columns where table_schema='public' and table_name='inbound_message_push_outbox' and column_name in ('receipt_status','receipt_attempt_count','receipt_next_attempt_at','receipt_lease_owner','receipt_lease_expires_at','receipt_checked_at')")" = 0
test "$("${rbpsql[@]}" -At -c "select count(*) from pg_proc where oid in (to_regprocedure('public.claim_inbound_message_push_receipts(integer,text)'),to_regprocedure('public.complete_inbound_message_push_receipt(uuid,text,text,jsonb,timestamptz,boolean,timestamptz)'))")" = 0
test "$("${rbpsql[@]}" -At -c "select count(*) from pg_class where relname='inbound_message_push_receipt_claim_idx' or relname='mobile_push_receipt_exhaustion_diagnostics'")" = 0
test "$("${rbpsql[@]}" -At -c "select jsonb_build_object('outbox',(select to_jsonb(x) from inbound_message_push_outbox x where id='30000000-0000-0000-0000-000000000009'),'message',(select to_jsonb(x) from customer_messages x where id='10000000-0000-0000-0000-000000000009'),'device',(select to_jsonb(x) from mobile_device_registrations x where id='20000000-0000-0000-0000-000000000009'))")" = "$rollback_snapshot"
echo 'ROLLBACK_CHECK: cleanup isolated rollback database'
"$pg_bin/dropdb" -h "$socket" -p "$port" -U postgres "$rollback_db"
trap - ERR
echo 'phase4b handoff scripts and rollback test passed'
