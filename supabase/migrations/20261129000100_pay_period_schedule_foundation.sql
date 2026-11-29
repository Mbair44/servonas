-- PP1: immutable, tenant-scoped schedule history for future pay-period generation.
-- Date ranges are inclusive on both ends, matching the existing Timecards
-- `starts_on` / `ends_on` display and allocation contract.

create extension if not exists btree_gist;

-- Do not guess how to repair existing payroll history. Fail loudly before
-- introducing constraints that would otherwise make the migration ambiguous.
do $$
begin
 if exists(
  select 1 from public.pay_periods
  group by business_id,starts_on,ends_on having count(*)>1
 ) then
  raise exception 'Cannot add pay-period boundary uniqueness: exact duplicate periods already exist';
 end if;
 if exists(
  select 1
  from public.pay_periods a
  join public.pay_periods b on b.business_id=a.business_id and b.id>a.id
   and daterange(a.starts_on,a.ends_on,'[]') && daterange(b.starts_on,b.ends_on,'[]')
 ) then
  raise exception 'Cannot add pay-period exclusion constraint: overlapping periods already exist';
 end if;
end $$;

create table public.pay_period_schedule_revisions(
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 cadence text not null check(cadence in('weekly','biweekly','semimonthly','monthly')),
 anchor_date date not null,
 effective_start_date date not null,
 time_zone text not null check(length(trim(time_zone))>0),
 workweek_start_day smallint not null check(workweek_start_day between 0 and 6),
 workweek_start_time time not null,
 payday_offset_days integer not null default 0 check(payday_offset_days between 0 and 366),
 created_at timestamptz not null default now(),
 created_by uuid not null references auth.users(id) on delete restrict,
 unique(business_id,id),
 unique(business_id,effective_start_date)
);
create index pay_period_schedule_revisions_business_effective_idx on public.pay_period_schedule_revisions(business_id,effective_start_date desc);

-- A revision is an audit record. New schedule choices are represented by a new
-- effective-dated row, never by rewriting an old payroll calendar.
create or replace function public.prevent_pay_period_schedule_revision_mutation()
returns trigger language plpgsql set search_path=public as $$
begin
 raise exception 'Pay-period schedule revisions are immutable; create a new effective-dated revision instead' using errcode='55000';
end $$;
create trigger pay_period_schedule_revisions_immutable
 before update or delete on public.pay_period_schedule_revisions
 for each row execute function public.prevent_pay_period_schedule_revision_mutation();

alter table public.pay_periods
 add column schedule_revision_id uuid,
 add column scheduled_payday date;

-- A composite foreign key is required because a globally valid schedule UUID
-- must still never be usable by another tenant's pay period.
alter table public.pay_periods
 add constraint pay_periods_schedule_revision_tenant_fk
 foreign key(business_id,schedule_revision_id)
 references public.pay_period_schedule_revisions(business_id,id) on delete restrict,
 add constraint pay_periods_schedule_payday_pair_check
 check((schedule_revision_id is null and scheduled_payday is null)
    or (schedule_revision_id is not null and scheduled_payday is not null)),
 add constraint pay_periods_exact_boundary_unique unique(business_id,starts_on,ends_on),
 add constraint pay_periods_tenant_date_range_excl
 exclude using gist (business_id with =,daterange(starts_on,ends_on,'[]') with &&);

create index pay_periods_schedule_revision_idx on public.pay_periods(business_id,schedule_revision_id);
comment on column public.pay_periods.starts_on is 'Inclusive tenant-local calendar date.';
comment on column public.pay_periods.ends_on is 'Inclusive tenant-local calendar date.';
comment on column public.pay_periods.scheduled_payday is 'Tenant-local calendar payday generated from the immutable schedule revision.';

alter table public.pay_period_schedule_revisions enable row level security;
create policy "owners admins read pay period schedules"
 on public.pay_period_schedule_revisions for select to authenticated
 using(public.has_business_role(business_id,array['owner','admin']));
create policy "owners admins create pay period schedules"
 on public.pay_period_schedule_revisions for insert to authenticated
 with check(public.has_business_role(business_id,array['owner','admin']) and created_by=auth.uid());
