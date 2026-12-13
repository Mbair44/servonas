#!/usr/bin/env bash
set -euo pipefail
mode="${1:-auto}"; backend=""; root=""; name=""; pg=""; socket=""; port="55441"
cleanup(){ [[ "$backend" == native ]] && "$pg/pg_ctl" -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; [[ "$backend" == docker ]] && docker rm -f "$name" >/dev/null 2>&1 || true; [[ -n "$root" ]] && rm -rf "$root"; }
trap cleanup EXIT
if [[ -n "${PG_BIN_DIR:-}" && -x "$PG_BIN_DIR/psql" ]]; then pg="$PG_BIN_DIR"; fi
for prefix in "$(brew --prefix postgresql@16 2>/dev/null || true)" /opt/homebrew/opt/postgresql@16 /usr/local/opt/postgresql@16; do [[ -n "$pg" ]] && break; [[ -x "$prefix/bin/psql" && -x "$prefix/bin/initdb" && -x "$prefix/bin/pg_ctl" ]] && pg="$prefix/bin" && break || true; done
native(){ [[ -n "$pg" ]] || return 1; backend=native; root="$(mktemp -d)"; socket="$root/socket"; mkdir "$socket"; "$pg/initdb" -D "$root/data" -A trust -U postgres >/dev/null; "$pg/pg_ctl" -D "$root/data" -l "$root/server.log" -o "-k $socket -p $port -c listen_addresses='' -c shared_memory_type=mmap -c dynamic_shared_memory_type=mmap -c shared_buffers=1MB -c max_connections=10" -w start >/dev/null || { cat "$root/server.log" >&2; return 1; }; }
docker_mode(){ command -v docker >/dev/null && docker info >/dev/null 2>&1 || return 1; backend=docker; name="servonas-timekeeping-r1-$RANDOM"; docker run -d --name "$name" -e POSTGRES_PASSWORD=postgres postgres:16-alpine >/dev/null; for _ in $(seq 1 30); do docker exec "$name" pg_isready -U postgres >/dev/null && break; sleep 1; done; }
case "$mode" in native) native;; docker) docker_mode;; auto) native || docker_mode || { echo 'No isolated PostgreSQL runner.' >&2; exit 2; };; *) exit 2;; esac
sql(){ if [[ "$backend" == native ]]; then "$pg/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres "$@"; else docker exec -i "$name" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; fi; }
q(){ sql -Atqc "$1"; }
eq(){ [[ "$1" == "$2" ]] || { echo "assertion failed: $3 ($1 != $2)" >&2; exit 1; }; }
apply_migration(){ if [[ "$backend" == native ]]; then sql -f "$1"; else local target="/$(basename "$1")"; docker cp "$1" "$name:$target" >/dev/null; docker exec "$name" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres -f "$target"; fi; }
sql <<'SQL'
create extension pgcrypto;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.businesses(id uuid primary key);
create table public.business_members(business_id uuid not null,user_id uuid not null,role text not null,primary key(business_id,user_id));
create table public.employees(id uuid not null,business_id uuid not null,auth_user_id uuid,is_active boolean not null default true,primary key(business_id,id));
create function public.has_business_role(p_business_id uuid,p_roles text[]) returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from public.business_members where business_id=p_business_id and user_id=auth.uid() and role=any(p_roles))$$;
grant usage on schema public,auth to authenticated;
grant select on public.businesses,public.business_members,public.employees to authenticated;
SQL
apply_migration supabase/migrations/20261128000400_workforce_timekeeping_foundation.sql
apply_migration supabase/migrations/20261209000100_timekeeping_employee_settings_read.sql
sql <<'SQL'
create policy "employees read own fixture identity" on public.employees for select to authenticated using(auth_user_id=auth.uid());
grant execute on function auth.uid() to authenticated;
insert into auth.users values ('00000000-0000-0000-0000-000000000011'),('00000000-0000-0000-0000-000000000012'),('00000000-0000-0000-0000-000000000013');
insert into public.businesses values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.business_members values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','owner'),('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012','employee'),('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000013','employee');
insert into public.employees(id,business_id,auth_user_id,is_active) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012',true),('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000013',true),('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000013',false);
insert into public.business_timekeeping_settings(business_id,enabled,time_zone,workweek_start_day,workweek_start_time,updated_by) values ('00000000-0000-0000-0000-000000000001',true,'America/Phoenix',1,'00:00','00000000-0000-0000-0000-000000000011'),('00000000-0000-0000-0000-000000000002',true,'America/Phoenix',1,'00:00','00000000-0000-0000-0000-000000000013');
grant select on public.business_timekeeping_settings,time_shifts,time_breaks,time_punch_events to authenticated;
SQL
as_employee="set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000012';"
eq "$(sql -Atqc "$as_employee select count(*) from public.employees where id='10000000-0000-0000-0000-000000000001'")" "1" "active employee self-read"
eq "$(sql -Atqc "$as_employee select count(*) from public.business_timekeeping_settings where business_id='00000000-0000-0000-0000-000000000001'")" "0" "direct settings row denied"
eq "$(sql -Atqc "$as_employee select count(*) from public.timekeeping_settings_for_employee('00000000-0000-0000-0000-000000000001')")" "1" "member settings RPC read"
eq "$(sql -Atqc "$as_employee select count(*) from public.business_timekeeping_settings where business_id='00000000-0000-0000-0000-000000000002'")" "0" "cross-tenant settings denied"
eq "$(sql -Atqc "set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000013'; select count(*) from public.business_timekeeping_settings where business_id='00000000-0000-0000-0000-000000000001'")" "0" "wrong-tenant settings denied"
eq "$(sql -Atqc "set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000011'; select count(*) from public.business_timekeeping_settings where business_id='00000000-0000-0000-0000-000000000001'")" "1" "owner direct settings access preserved"
sql -c "
update public.employees set is_active=false
where business_id='00000000-0000-0000-0000-000000000002'
  and auth_user_id='00000000-0000-0000-0000-000000000013';
"
eq "$(sql -Atqc "set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000013'; select count(*) from public.timekeeping_settings_for_employee('00000000-0000-0000-0000-000000000002')")" "0" "deactivated employee RPC denied"
sql -c "delete from public.business_members where business_id='00000000-0000-0000-0000-000000000001' and user_id='00000000-0000-0000-0000-000000000012';"
eq "$(sql -Atqc "$as_employee select count(*) from public.timekeeping_settings_for_employee('00000000-0000-0000-0000-000000000001')")" "0" "revoked membership RPC denied"
sql -c "insert into public.business_members values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012','employee');"
if sql -c "$as_employee update public.business_timekeeping_settings set enabled=false where business_id='00000000-0000-0000-0000-000000000001'" >/dev/null 2>&1; then echo 'employee settings update was accepted' >&2; exit 1; fi
clock_in(){ sql -Atqc "set role authenticated; set request.jwt.claim.sub='$1'; select public.timekeeping_clock_in('$2',now(),'$3','web')"; }
clock_out(){ sql -Atqc "set role authenticated; set request.jwt.claim.sub='$1'; select public.timekeeping_clock_out('$2',now(),'$3','web')"; }
employee='00000000-0000-0000-0000-000000000012'; business='00000000-0000-0000-0000-000000000001'; request='20000000-0000-0000-0000-000000000001'
clock_in "$employee" "$business" "$request" >/dev/null
eq "$(q "select count(*) from public.time_shifts where business_id='$business' and status='open'")" "1" "clock-in without job"
eq "$(clock_in "$employee" "$business" "$request")" "$(q "select id from public.time_shifts where business_id='$business'")" "duplicate clock-in idempotency"
clock_out "$employee" "$business" '20000000-0000-0000-0000-000000000002' >/dev/null
eq "$(q "select count(*) from public.time_shifts where business_id='$business' and status='closed'")" "1" "clock-out persists"
echo "Jira #49 timekeeping RLS and punch integration validation passed ($backend)"
