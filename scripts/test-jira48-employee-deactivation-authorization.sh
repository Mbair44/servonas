#!/usr/bin/env bash
set -euo pipefail

pg="${PG_BIN_DIR:-}"
if [[ -n "$pg" && ! -x "$pg/psql" ]]; then pg=""; fi
if [[ -z "$pg" ]]; then
  for prefix in "$(brew --prefix postgresql@16 2>/dev/null || true)" /opt/homebrew/opt/postgresql@16 /usr/local/opt/postgresql@16; do
    [[ -x "$prefix/bin/psql" && -x "$prefix/bin/initdb" && -x "$prefix/bin/pg_ctl" ]] && pg="$prefix/bin" && break
  done
fi
[[ -n "$pg" ]] || { echo "PostgreSQL 16 is required." >&2; exit 2; }

root="$(mktemp -d "${TMPDIR:-/tmp}/servonas-jira48-auth.XXXXXX")"
socket="$root/socket"
port=$((20000 + RANDOM % 10000))
mkdir "$socket"
cleanup() { "$pg/pg_ctl" -D "$root/data" -m fast stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT

"$pg/initdb" -D "$root/data" -A trust -U postgres >/dev/null
"$pg/pg_ctl" -D "$root/data" -o "-k '$socket' -p $port -c shared_buffers=16MB -c shared_memory_type=mmap -c dynamic_shared_memory_type=mmap" -w start >/dev/null
psql=("$pg/psql" -X -v ON_ERROR_STOP=1 -h "$socket" -p "$port" -U postgres -d postgres)

"${psql[@]}" <<'SQL'
create extension pgcrypto;
create schema auth;
create role anon;
create role authenticated;
create role service_role;

create function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create table public.employees(
  id uuid primary key,
  business_id uuid not null,
  auth_user_id uuid,
  is_active boolean not null default true,
  unique(business_id,id)
);
create table public.technician_profiles(
  id uuid primary key,
  business_id uuid not null,
  employee_id uuid,
  member_user_id uuid,
  is_active boolean not null default true,
  is_technician boolean not null default true,
  can_be_assigned_jobs boolean not null default true
);
create table public.jobs(
  id uuid primary key,
  business_id uuid not null,
  assigned_technician_id uuid,
  customer_id uuid,
  service_location_id uuid,
  is_deleted boolean not null default false,
  status text not null default 'dispatched'
);
create table public.job_assignments(
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  job_id uuid not null,
  technician_id uuid not null,
  assignment_role text not null,
  is_active boolean not null default true
);
create table public.customers(id uuid primary key, business_id uuid not null);
create table public.service_locations(id uuid primary key, business_id uuid not null);
create table public.job_status_history(id uuid primary key, business_id uuid not null, job_id uuid not null);
create table public.job_photos(id uuid primary key, business_id uuid not null, job_id uuid not null, uploaded_by uuid);
create table public.employee_compensation_rates(id uuid primary key, business_id uuid not null);
create table public.employee_onboarding(id uuid primary key, business_id uuid not null);
create table public.employee_role_assignments(id uuid primary key, business_id uuid not null);
create table public.recruiting_hires(id uuid primary key, business_id uuid not null);
create table public.business_invitations(id uuid primary key, business_id uuid not null);
create table public.job_applications(id uuid primary key, business_id uuid not null);
create table public.job_postings(id uuid primary key, business_id uuid not null);
create table public.business_members(id uuid primary key, business_id uuid not null);
create table public.bookings(id uuid primary key, business_id uuid not null);
create table public.rental_manifest_progress(id uuid primary key, business_id uuid not null);

create function public.has_business_role(uuid,text[]) returns boolean
language sql stable security definer set search_path=public
as $$ select false $$;

create function public.hire_recruiting_applicant(uuid,uuid,text,text,date,text,integer,text,uuid,text) returns void language plpgsql as $$ begin return; end $$;
create function public.set_employee_compensation(uuid,text,integer,text,date) returns void language plpgsql as $$ begin return; end $$;
create function public.accept_business_invitation(uuid) returns void language plpgsql as $$ begin return; end $$;
create function public.transition_assigned_job_status(uuid,text) returns void language plpgsql as $$ begin return; end $$;
create function public.transition_assigned_job_status_v2(uuid,text,uuid) returns void language plpgsql as $$ begin return; end $$;
create function public.append_assigned_job_note(uuid,text) returns void language plpgsql as $$ begin return; end $$;
create function public.append_assigned_job_note_v2(uuid,text,uuid) returns void language plpgsql as $$ begin return; end $$;
create function public.is_active_assigned_job_technician(uuid,uuid) returns boolean language sql as $$ select false $$;
create function public.is_active_primary_job_technician(uuid,uuid) returns boolean language sql as $$ select false $$;

alter table public.jobs enable row level security;
alter table public.customers enable row level security;
alter table public.service_locations enable row level security;
alter table public.job_assignments enable row level security;
alter table public.job_status_history enable row level security;
alter table public.job_photos enable row level security;

insert into public.employees values
 ('00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011',true),
 ('00000000-0000-0000-0000-000000000102','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000012',true),
 ('00000000-0000-0000-0000-000000000201','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000021',true);
insert into public.technician_profiles values
 ('00000000-0000-0000-0000-000000001001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000101','00000000-0000-0000-0000-000000000011',true,true,true),
 ('00000000-0000-0000-0000-000000001002','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000102','00000000-0000-0000-0000-000000000012',true,true,true),
 ('00000000-0000-0000-0000-000000002001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000201','00000000-0000-0000-0000-000000000021',true,true,true);
insert into public.jobs values
 ('00000000-0000-0000-0000-000000010001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000001001','00000000-0000-0000-0000-000000020001','00000000-0000-0000-0000-000000030001',false,'dispatched'),
 ('00000000-0000-0000-0000-000000010002','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000001002','00000000-0000-0000-0000-000000020002','00000000-0000-0000-0000-000000030002',false,'dispatched'),
 ('00000000-0000-0000-0000-000000020001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000002001','00000000-0000-0000-0000-000000020003','00000000-0000-0000-0000-000000030003',false,'dispatched');
insert into public.job_assignments(business_id,job_id,technician_id,assignment_role) values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000010001','00000000-0000-0000-0000-000000001001','primary'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000010001','00000000-0000-0000-0000-000000001002','helper'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000020001','00000000-0000-0000-0000-000000002001','primary');

create policy "members can view customers" on public.customers
  for select to authenticated using (true);
create policy "Members can view customers" on public.customers
  for select to authenticated using (true);

\i supabase/migrations/20261209000300_jira48_employee_deactivation_authorization.sql
\i supabase/migrations/20261209000400_jira48_policy_privilege_reconciliation.sql

create policy jira48_jobs on public.jobs for select to authenticated
using (public.is_assigned_technician(business_id,id));
create policy jira48_customers on public.customers for select to authenticated
using (public.technician_can_access_customer(business_id,id));
create policy jira48_locations on public.service_locations for select to authenticated
using (public.technician_can_access_location(business_id,id));
create policy jira48_assignments on public.job_assignments for select to authenticated
using (public.is_assigned_technician(business_id,job_id));
create policy jira48_history on public.job_status_history for select to authenticated
using (public.is_assigned_technician(business_id,job_id));
create policy jira48_photos on public.job_photos for select to authenticated
using (public.is_assigned_technician(business_id,job_id));

grant usage on schema public to authenticated;
grant select on public.jobs,public.customers,public.service_locations,public.job_assignments,public.job_status_history,public.job_photos to authenticated;

do $$ begin
  if exists (select 1 from pg_policies where schemaname='public' and tablename='customers' and policyname in ('members can view customers','Members can view customers')) then
    raise exception 'legacy customer policy survived reconciliation';
  end if;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
do $$ begin
  if not public.is_assigned_technician('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000010001') then raise exception 'active primary denied'; end if;
  if not public.technician_can_access_customer('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000020001') then raise exception 'active primary customer denied'; end if;
  if not public.technician_can_access_location('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000030001') then raise exception 'active primary location denied'; end if;
  if public.is_assigned_technician('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000020001') then raise exception 'cross tenant allowed'; end if;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000012',false);
do $$ begin
  if not public.is_assigned_technician('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000010001') then raise exception 'active secondary denied'; end if;
end $$;

update public.employees
set is_active=false
where id='00000000-0000-0000-0000-000000000102';
do $$ begin
  if public.is_assigned_technician('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000010001') then raise exception 'inactive secondary allowed'; end if;
  if public.technician_can_access_customer('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000020001') then raise exception 'inactive customer access allowed'; end if;
  if public.technician_can_access_location('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000030001') then raise exception 'inactive location access allowed'; end if;
end $$;

update public.job_assignments
set is_active=false
where technician_id='00000000-0000-0000-0000-000000001001';
update public.jobs
set assigned_technician_id=null
where id='00000000-0000-0000-0000-000000010001';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000011',false);
do $$ begin
  if public.is_assigned_technician('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000010001') then raise exception 'removed assignment allowed'; end if;
end $$;

do $$ begin
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
    where n.nspname='public'
      and p.oid='public.is_assigned_technician(uuid,uuid)'::regprocedure
      and acl.grantee=0
      and acl.privilege_type='EXECUTE'
  ) then raise exception 'PUBLIC function privilege present'; end if;
  if not has_function_privilege('authenticated','public.is_assigned_technician(uuid,uuid)','execute') then raise exception 'authenticated function privilege missing'; end if;
end $$;

select 'jira48 authorization behavior: PASS';
SQL
