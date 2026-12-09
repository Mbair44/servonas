#!/usr/bin/env bash
set -euo pipefail
root="$(mktemp -d "${TMPDIR:-/tmp}/servonas-amendment-pr1.XXXXXX")"
data="$root/data"; socket="$root/socket"; port="${PGPORT:-55441}"; pg_bin_dir="${PG_BIN_DIR:-}"
if [[ -n "$pg_bin_dir" && -x "$pg_bin_dir/pg_ctl" ]]; then pg_ctl_bin="$pg_bin_dir/pg_ctl"; initdb_bin="$pg_bin_dir/initdb"; psql_bin="$pg_bin_dir/psql"; else pg_ctl_bin="$(command -v pg_ctl)"; initdb_bin="$(command -v initdb)"; psql_bin="$(command -v psql)"; fi
cleanup(){ "$pg_ctl_bin" -D "$data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
echo "postgresql=$($psql_bin --version)"
"$initdb_bin" -D "$data" -A trust --no-locale -U postgres >/dev/null
mkdir -p "$socket"
"$pg_ctl_bin" -D "$data" -o "-k $socket -p $port -c shared_memory_type=mmap -c dynamic_shared_memory_type=mmap -c max_connections=20 -c shared_buffers=16MB" -l "$root/server.log" -w start >/dev/null || { cat "$root/server.log" >&2; exit 1; }
sql(){ "$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres "$@"; }
sql <<'SQL'
create extension if not exists pgcrypto;
create schema auth;
create table auth.users(id uuid primary key);
insert into auth.users(id) values
  ('10000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000002');
create role authenticated;
create role anon;
create role service_role;
create role inherited_anon inherit;
grant anon to inherited_anon;
alter default privileges in schema public grant select,insert,update,delete,truncate,references,trigger on tables to anon,authenticated,service_role;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create or replace function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),current_user) $$;
create table public.businesses(id uuid primary key);
create table public.bookings(id uuid primary key,business_id uuid not null references public.businesses(id));
alter table public.bookings add constraint bookings_business_id_id_key unique(business_id,id);
create table public.booking_amendments(
 id uuid primary key default gen_random_uuid(),business_id uuid not null references public.businesses(id),booking_id uuid not null references public.bookings(id),
 amendment_type text not null check(amendment_type='add_items'),requested_items jsonb not null default '[]',pricing_snapshot jsonb not null default '{}',old_totals jsonb not null default '{}',new_totals jsonb not null default '{}',required_payment_cents integer not null default 0,
 status text not null default 'pending_payment' check(status in('pending_payment','payment_processing','applying','paid','applied','failed','cancelled','expired','application_failed')),idempotency_key text not null,created_at timestamptz not null default now(),expires_at timestamptz not null,unique(booking_id,idempotency_key)
 );
create or replace function public.has_business_role(p_business_id uuid,p_roles text[]) returns boolean language sql stable as $$ select p_business_id::text=current_setting('app.business_id',true) and current_setting('app.business_role',true)=any(p_roles) $$;
insert into public.businesses values('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.bookings values('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000002');
insert into public.booking_amendments(id,business_id,booking_id,amendment_type,requested_items,idempotency_key,expires_at,status) values('00000000-0000-0000-0000-000000000033','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','add_items','[{"inventoryItemId":"i","quantity":1}]','legacy',now()+interval '1 hour','applied');
SQL
"$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres -f supabase/migrations/20261208000200_booking_amendment_lifecycle_foundation.sql >/dev/null
"$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres -f supabase/migrations/20261208000300_booking_amendment_lifecycle_permissions.sql >/dev/null
"$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres -f supabase/migrations/20261209000100_booking_amendment_persistent_lifecycle.sql >/dev/null
expect_denied(){
  local role="$1"; local statement="$2"
  if "$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres -c "set role $role; $statement" >"$root/denied-$role.log" 2>&1; then
    cat "$root/denied-$role.log" >&2
    echo "unauthorized operation unexpectedly succeeded for $role: $statement" >&2
    exit 1
  fi
}
expect_denied anon "insert into public.booking_amendment_transition_context values(1,gen_random_uuid(),'draft','previewed')"
expect_denied anon "update public.booking_amendment_transition_context set to_status='cancelled'"
expect_denied anon "delete from public.booking_amendment_transition_context"
expect_denied anon "truncate public.booking_amendment_transition_context"
expect_denied authenticated "insert into public.booking_amendment_transition_context values(2,gen_random_uuid(),'draft','previewed')"
expect_denied service_role "insert into public.booking_amendment_transition_context values(3,gen_random_uuid(),'draft','previewed')"
expect_denied inherited_anon "insert into public.booking_amendment_transition_context values(4,gen_random_uuid(),'draft','previewed')"
rollback_db="servonas_pr1_rollback"
"$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres -c "create database $rollback_db" >/dev/null
rollback_sql(){ "$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d "$rollback_db" "$@"; }
rollback_sql <<'SQL'
create extension if not exists pgcrypto;
create schema auth;
create table auth.users(id uuid primary key);
create role rollback_authenticated;
create role rollback_anon;
create role rollback_service_role;
create table public.businesses(id uuid primary key);
create table public.bookings(id uuid primary key,business_id uuid not null references public.businesses(id));
alter table public.bookings add constraint bookings_business_id_id_key unique(business_id,id);
create table public.booking_amendments(id uuid primary key default gen_random_uuid(),business_id uuid not null references public.businesses(id),booking_id uuid not null references public.bookings(id),amendment_type text not null check(amendment_type='add_items'),requested_items jsonb not null default '[]',pricing_snapshot jsonb not null default '{}',old_totals jsonb not null default '{}',new_totals jsonb not null default '{}',required_payment_cents integer not null default 0,status text not null default 'applied' check(status in('pending_payment','payment_processing','applying','paid','applied','failed','cancelled','expired','application_failed')),idempotency_key text not null,created_at timestamptz not null default now(),expires_at timestamptz not null,unique(booking_id,idempotency_key));
create or replace function public.has_business_role(uuid,text[]) returns boolean language sql stable as $$ select true $$;
insert into public.businesses values('00000000-0000-0000-0000-000000000001');
insert into public.bookings values('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001');
insert into public.booking_amendments(id,business_id,booking_id,amendment_type,idempotency_key,expires_at) values('00000000-0000-0000-0000-000000000033','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','add_items','rollback-legacy',now()+interval '1 hour');
SQL
rollback_sql -f supabase/migrations/20261208000200_booking_amendment_lifecycle_foundation.sql >/dev/null
rollback_sql -f supabase/migrations/20261208000300_booking_amendment_lifecycle_permissions.sql >/dev/null
rollback_before="$(rollback_sql -At -c "select (select count(*) from public.booking_amendments),(select count(*) from public.booking_amendment_lifecycle_events),(select count(*) from pg_proc where pronamespace='public'::regnamespace and proname='has_business_role'),(select coalesce(relacl::text,'') from pg_class where oid='public.booking_amendments'::regclass),(select count(*) from pg_policies where schemaname='public' and tablename like 'booking_amendment%')")"
rollback_body="$root/rollback-pr1.sql"
awk 'tolower($0)!~/^[[:space:]]*begin;[[:space:]]*$/ && tolower($0)!~/^[[:space:]]*commit;[[:space:]]*$/' supabase/migrations/20261209000100_booking_amendment_persistent_lifecycle.sql >"$rollback_body"
printf "\nselect 1/0;\n" >>"$rollback_body"
if rollback_sql -1 -f "$rollback_body" >"$root/rollback-output.log" 2>&1; then
  cat "$root/rollback-output.log" >&2
  echo 'intentional PR1 migration failure did not fail' >&2
  exit 1
fi
rollback_after="$(rollback_sql -At -c "select (select count(*) from public.booking_amendments),(select count(*) from public.booking_amendment_lifecycle_events),(select count(*) from pg_proc where pronamespace='public'::regnamespace and proname='has_business_role'),(select coalesce(relacl::text,'') from pg_class where oid='public.booking_amendments'::regclass),(select count(*) from pg_policies where schemaname='public' and tablename like 'booking_amendment%')")"
if [[ "$rollback_before" != "$rollback_after" ]]; then
  echo "rollback baseline changed: before=$rollback_before after=$rollback_after" >&2
  exit 1
fi
rollback_objects="$(rollback_sql -At -c "select count(*) from (values ('booking_amendment_revisions'::text),('booking_amendment_acceptances'),('booking_amendment_recovery_claims'),('booking_amendment_revision_events'),('booking_amendment_transition_context')) names(name) where to_regclass('public.'||name) is not null")"
if [[ "$rollback_objects" != "0" ]]; then
  echo "PR1 objects survived rollback: $rollback_objects" >&2
  exit 1
fi
echo 'pr1_atomic_rollback=passed'
"$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres -c "drop database $rollback_db" >/dev/null
parallel_proposal_sql="set role authenticated; set request.jwt.claim.role='authenticated'; set request.jwt.claim.sub='10000000-0000-0000-0000-000000000001'; set app.business_id='00000000-0000-0000-0000-000000000001'; set app.business_role='owner'; select public.create_booking_amendment_revision('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000033','00000000-0000-0000-0000-000000000011','observed:booking:parallel','new_date','{\"rentalDate\":\"2035-02-01\"}','idem-parallel');"
"$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres -c "$parallel_proposal_sql" >"$root/parallel-proposal-1.log" 2>&1 & parallel_proposal_1=$!
"$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres -c "$parallel_proposal_sql" >"$root/parallel-proposal-2.log" 2>&1 & parallel_proposal_2=$!
if ! wait "$parallel_proposal_1" "$parallel_proposal_2"; then
  cat "$root/parallel-proposal-1.log" "$root/parallel-proposal-2.log" >&2
  exit 1
fi

parallel_accept_setup="set role authenticated; set request.jwt.claim.role='authenticated'; set request.jwt.claim.sub='10000000-0000-0000-0000-000000000001'; set app.business_id='00000000-0000-0000-0000-000000000001'; set app.business_role='owner'; select public.transition_booking_amendment_revision('00000000-0000-0000-0000-000000000001',(select id from public.booking_amendment_revisions order by amendment_revision desc limit 1),'draft','previewed');"
"$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres -c "$parallel_accept_setup" >/dev/null
parallel_accept_sql="set role authenticated; set request.jwt.claim.role='authenticated'; set request.jwt.claim.sub='10000000-0000-0000-0000-000000000001'; set app.business_id='00000000-0000-0000-0000-000000000001'; set app.business_role='owner'; select public.record_booking_amendment_acceptance_evidence('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000033',(select id from public.booking_amendment_revisions order by amendment_revision desc limit 1),'staff_recorded',null,'{\"rentalDate\":\"2035-02-01\"}',null,'Parallel operational review','{\"channel\":\"parallel-test\"}');"
"$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres -c "$parallel_accept_sql" >"$root/parallel-accept-1.log" 2>&1 & parallel_accept_1=$!
"$psql_bin" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres -c "$parallel_accept_sql" >"$root/parallel-accept-2.log" 2>&1 & parallel_accept_2=$!
if ! wait "$parallel_accept_1" "$parallel_accept_2"; then
  cat "$root/parallel-accept-1.log" "$root/parallel-accept-2.log" >&2
  exit 1
fi
sql <<'SQL'
set role authenticated;
set request.jwt.claim.role='authenticated'; set request.jwt.claim.sub='10000000-0000-0000-0000-000000000001'; set app.business_id='00000000-0000-0000-0000-000000000001'; set app.business_role='owner';
select public.create_booking_amendment_revision('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000033','00000000-0000-0000-0000-000000000011','observed:booking:1','new_date','{"rentalDate":"2035-01-02"}','idem-1');
do $$ begin
 if (select count(*) from public.booking_amendment_revisions)<>2 then raise exception 'proposal was not persisted'; end if;
 if (select count(*) from public.booking_amendment_revisions where idempotency_key='idem-1')<>1 then raise exception 'proposal idempotency failed'; end if;
end $$;
select public.create_booking_amendment_revision('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000033','00000000-0000-0000-0000-000000000011','observed:booking:1','new_date','{"rentalDate":"2035-01-02"}','idem-1');
select public.create_booking_amendment_revision('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000033','00000000-0000-0000-0000-000000000011','observed:booking:1','new_date','{"rentalDate":"2035-01-02"}','idem-2');
do $$ begin
 begin perform public.create_booking_amendment_revision('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000033','00000000-0000-0000-0000-000000000011','observed:booking:1','new_date','{"rentalDate":"2035-01-03"}','idem-1'); raise exception 'conflicting retry accepted'; exception when unique_violation then null; end;
 begin perform public.transition_booking_amendment_revision('00000000-0000-0000-0000-000000000001',(select id from booking_amendment_revisions limit 1),'draft','committing'); raise exception 'committing became reachable'; exception when insufficient_privilege then null; end;
end $$;
select public.transition_booking_amendment_revision('00000000-0000-0000-0000-000000000001',(select id from booking_amendment_revisions order by amendment_revision desc limit 1),'draft','previewed');
select public.record_booking_amendment_acceptance_evidence('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000033',(select id from booking_amendment_revisions order by amendment_revision desc limit 1),'staff_recorded',null,'{"rentalDate":"2035-01-02"}',null,'Reviewed with customer; operational date only','{"channel":"internal_review"}');
reset role;
do $$ declare v_role text; begin
 if exists(select 1 from booking_amendment_revisions where status in('committing','committed')) then raise exception 'financial state reachable'; end if;
 if (select count(*) from booking_amendment_acceptances)<>2 then raise exception 'acceptance evidence concurrency failed'; end if;
 if (select count(*) from booking_amendment_revision_events)<>2 then raise exception 'transition history concurrency failed'; end if;
 if (select count(*) from booking_amendments where status='applied')<>1 then raise exception 'legacy amendment changed'; end if;
 if exists(select 1 from pg_policies where tablename in('booking_amendment_revisions','booking_amendment_acceptances','booking_amendment_recovery_claims') and cmd in('INSERT','UPDATE','DELETE')) then raise exception 'client mutation policy exists'; end if;
 if has_table_privilege('service_role','public.booking_amendment_revisions','select')=false then raise exception 'service_role SELECT grant missing'; end if;
 if has_table_privilege('service_role','public.booking_amendment_revisions','insert') or has_table_privilege('service_role','public.booking_amendment_revisions','update') or has_table_privilege('service_role','public.booking_amendment_revisions','delete') or has_table_privilege('service_role','public.booking_amendment_revisions','truncate') or has_table_privilege('service_role','public.booking_amendment_revisions','references') or has_table_privilege('service_role','public.booking_amendment_revisions','trigger') then raise exception 'service_role mutation privilege remains'; end if;
 if current_setting('server_version_num')::integer >= 170000 and has_table_privilege('service_role','public.booking_amendment_revisions','maintain') then raise exception 'service_role MAINTAIN privilege remains'; end if;
 if exists(select 1 from pg_class c, lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a where c.oid='public.booking_amendment_transition_context'::regclass and a.grantee=0) then raise exception 'PUBLIC privilege remains on transition context'; end if;
 for v_role in select unnest(array['anon','authenticated','service_role','inherited_anon']) loop
   if has_table_privilege(v_role,'public.booking_amendment_transition_context','select') or has_table_privilege(v_role,'public.booking_amendment_transition_context','insert') or has_table_privilege(v_role,'public.booking_amendment_transition_context','update') or has_table_privilege(v_role,'public.booking_amendment_transition_context','delete') or has_table_privilege(v_role,'public.booking_amendment_transition_context','truncate') or has_table_privilege(v_role,'public.booking_amendment_transition_context','references') or has_table_privilege(v_role,'public.booking_amendment_transition_context','trigger') then raise exception 'untrusted transition-context privilege remains for %',v_role; end if;
   if current_setting('server_version_num')::integer >= 170000 and has_table_privilege(v_role,'public.booking_amendment_transition_context','maintain') then raise exception 'untrusted MAINTAIN privilege remains for %',v_role; end if;
 end loop;
 if (select count(*) from public.booking_amendment_transition_context)<>0 then raise exception 'transition context residue remains'; end if;
 begin update public.booking_amendment_revisions set status='previewed' where id=(select id from public.booking_amendment_revisions where idempotency_key='idem-1'); raise exception 'direct lifecycle update bypassed authorization'; exception when insufficient_privilege then null; end;
 begin insert into public.booking_amendment_revisions(business_id,amendment_id,booking_id,amendment_revision,base_booking_revision,pricing_mode,normalized_proposal,proposal_fingerprint,idempotency_key,preview_expires_at,created_by) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000033','00000000-0000-0000-0000-000000000022',999,'mismatch','new_date','{}',repeat('a',64),'mismatch',now()+interval '1 hour','10000000-0000-0000-0000-000000000001'); raise exception 'same-tenant booking mismatch accepted'; exception when foreign_key_violation then null; end;
 if has_function_privilege('service_role',to_regprocedure('public.record_booking_amendment_recovery_claim(uuid,uuid,uuid,text,text,text,text)'),'execute') then raise exception 'deferred recovery RPC is exposed'; end if;
end $$;
select 'transition_context_security=passed' as result;
set role authenticated;
do $$ begin
 if not has_table_privilege('authenticated','public.booking_amendment_revisions','select') then raise exception 'authenticated SELECT grant missing'; end if;
 if has_table_privilege('authenticated','public.booking_amendment_revisions','insert') or has_table_privilege('authenticated','public.booking_amendment_revisions','update') or has_table_privilege('authenticated','public.booking_amendment_revisions','delete') then raise exception 'authenticated mutation grant remains'; end if;
end $$;
set app.business_id='00000000-0000-0000-0000-000000000002'; set app.business_role='owner';
do $$ begin if (select count(*) from public.booking_amendment_revisions)<>0 then raise exception 'cross-tenant revision read succeeded'; end if; end $$;
set app.business_id='00000000-0000-0000-0000-000000000001'; set app.business_role='staff';
do $$ begin if (select count(*) from public.booking_amendment_revisions)<>0 then raise exception 'unauthorized staff revision read succeeded'; end if; end $$;
reset role;
select 'booking amendment persistent lifecycle PostgreSQL checks passed' as result;
SQL
