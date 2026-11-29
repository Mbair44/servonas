#!/usr/bin/env bash
set -euo pipefail

mode="${1:-auto}"; backend=""; root=""; name=""; pg=""; socket=""; port="55439"
cleanup(){ [[ "$backend" == native ]] && "$pg/pg_ctl" -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; [[ "$backend" == docker ]] && docker rm -f "$name" >/dev/null 2>&1 || true; [[ -n "$root" ]] && rm -rf "$root"; }
trap cleanup EXIT
for prefix in "$(brew --prefix postgresql@16 2>/dev/null || true)" /opt/homebrew/opt/postgresql@16 /usr/local/opt/postgresql@16; do [[ -x "$prefix/bin/psql" && -x "$prefix/bin/initdb" && -x "$prefix/bin/pg_ctl" ]] && pg="$prefix/bin" && break || true; done
native(){ [[ -n "$pg" ]] || return 1; backend=native; root="$(mktemp -d)"; socket="$root/socket"; mkdir "$socket"; "$pg/initdb" -D "$root/data" -A trust -U postgres >/dev/null; "$pg/pg_ctl" -D "$root/data" -o "-k $socket -p $port" -w start >/dev/null; }
docker_mode(){ command -v docker >/dev/null && docker info >/dev/null 2>&1 || return 1; backend=docker; name="servonas-pay-period-$RANDOM"; docker run -d --name "$name" -e POSTGRES_PASSWORD=postgres postgres:16-alpine >/dev/null; for _ in $(seq 1 30); do docker exec "$name" pg_isready -U postgres >/dev/null && break; sleep 1; done; }
case "$mode" in native) native;; docker) docker_mode;; auto) native || docker_mode || { echo 'No isolated PostgreSQL runner. Install postgresql@16 or start Docker.' >&2; exit 2; };; *) exit 2;; esac
sql(){ if [[ "$backend" == native ]]; then "$pg/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres "$@"; else docker exec -i "$name" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; fi; }
q(){ sql -Atqc "$1"; }
eq(){ [[ "$1" == "$2" ]] || { echo "assertion failed: $3 ($1 != $2)" >&2; exit 1; }; }

sql <<'SQL'
create extension pgcrypto;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.businesses(id uuid primary key);
create table public.employees(id uuid not null,business_id uuid not null,auth_user_id uuid,is_active boolean not null default true,primary key(business_id,id));
create table public.business_memberships(business_id uuid not null,user_id uuid not null,role text not null);
create function public.has_business_role(p_business_id uuid,p_roles text[]) returns boolean language sql stable security definer set search_path=public as $$select exists(select 1 from public.business_memberships where business_id=p_business_id and user_id=auth.uid() and role=any(p_roles))$$;
SQL
if [[ "$backend" == native ]]; then sql -f supabase/migrations/20261128000400_workforce_timekeeping_foundation.sql; else docker cp supabase/migrations/20261128000400_workforce_timekeeping_foundation.sql "$name:/004.sql"; docker exec "$name" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres -f /004.sql; fi

sql <<'SQL'
insert into auth.users values ('00000000-0000-0000-0000-000000000011'),('00000000-0000-0000-0000-000000000012'),('00000000-0000-0000-0000-000000000013');
insert into public.businesses values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.business_memberships values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','owner'),('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012','manager'),('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000013','owner');
insert into public.pay_periods(business_id,starts_on,ends_on) values ('00000000-0000-0000-0000-000000000001','2026-01-05','2026-01-18');
SQL
if [[ "$backend" == native ]]; then sql -f supabase/migrations/20261129000100_pay_period_schedule_foundation.sql; else docker cp supabase/migrations/20261129000100_pay_period_schedule_foundation.sql "$name:/pp1.sql"; docker exec "$name" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres -f /pp1.sql; fi
sql <<'SQL'
insert into public.pay_period_schedule_revisions(business_id,cadence,anchor_date,effective_start_date,time_zone,workweek_start_day,workweek_start_time,payday_offset_days,created_by) values ('00000000-0000-0000-0000-000000000001','biweekly','2026-01-05','2026-01-05','America/Phoenix',1,'00:00',5,'00000000-0000-0000-0000-000000000011');
insert into public.pay_periods(business_id,starts_on,ends_on,schedule_revision_id,scheduled_payday) values ('00000000-0000-0000-0000-000000000001','2026-01-19','2026-02-01',(select id from public.pay_period_schedule_revisions where business_id='00000000-0000-0000-0000-000000000001'),'2026-02-06');
insert into public.pay_periods(business_id,starts_on,ends_on) values ('00000000-0000-0000-0000-000000000002','2026-01-05','2026-01-18');
SQL
eq "$(q "select count(*) from public.pay_periods")" "3" "existing/new periods preserved"
eq "$(q "select count(*) from public.pay_periods where business_id='00000000-0000-0000-0000-000000000001' and starts_on='2026-01-05' and schedule_revision_id is null")" "1" "legacy period remains unmodified"
if sql -c "insert into public.pay_periods(business_id,starts_on,ends_on) values ('00000000-0000-0000-0000-000000000001','2026-01-05','2026-01-18')" >/dev/null 2>&1; then echo 'duplicate period was accepted' >&2; exit 1; fi
if sql -c "insert into public.pay_periods(business_id,starts_on,ends_on) values ('00000000-0000-0000-0000-000000000001','2026-01-18','2026-01-25')" >/dev/null 2>&1; then echo 'overlapping period was accepted' >&2; exit 1; fi
sql -c "insert into public.pay_periods(business_id,starts_on,ends_on) values ('00000000-0000-0000-0000-000000000001','2026-02-02','2026-02-15')" >/dev/null
if sql -c "insert into public.pay_periods(business_id,starts_on,ends_on,schedule_revision_id,scheduled_payday) values ('00000000-0000-0000-0000-000000000002','2026-02-02','2026-02-15',(select id from public.pay_period_schedule_revisions where business_id='00000000-0000-0000-0000-000000000001'),'2026-02-20')" >/dev/null 2>&1; then echo 'cross-tenant schedule reference was accepted' >&2; exit 1; fi
sql -c "grant usage on schema public to authenticated; grant select,insert on public.pay_period_schedule_revisions to authenticated" >/dev/null
sql -c "set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000011'; insert into public.pay_period_schedule_revisions(business_id,cadence,anchor_date,effective_start_date,time_zone,workweek_start_day,workweek_start_time,created_by) values ('00000000-0000-0000-0000-000000000001','weekly','2026-02-02','2026-02-02','America/Phoenix',1,'00:00','00000000-0000-0000-0000-000000000011')" >/dev/null
if sql -c "set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000012'; insert into public.pay_period_schedule_revisions(business_id,cadence,anchor_date,effective_start_date,time_zone,workweek_start_day,workweek_start_time,created_by) values ('00000000-0000-0000-0000-000000000001','weekly','2026-02-16','2026-02-16','America/Phoenix',1,'00:00','00000000-0000-0000-0000-000000000012')" >/dev/null 2>&1; then echo 'manager schedule insert was accepted' >&2; exit 1; fi
if sql -c "update public.pay_period_schedule_revisions set cadence='weekly' where business_id='00000000-0000-0000-0000-000000000001'" >/dev/null 2>&1; then echo 'immutable revision update was accepted' >&2; exit 1; fi
eq "$(q "select count(*) from public.pay_period_schedule_revisions where business_id='00000000-0000-0000-0000-000000000001' and cadence='biweekly'")" "1" "historical revision preserved"
echo "pay-period foundation database validation passed ($backend)"
