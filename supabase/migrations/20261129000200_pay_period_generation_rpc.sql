-- PP2: generate immutable, tenant-local calendar pay periods from PP1 schedule revisions.
-- `starts_on` and `ends_on` remain inclusive tenant-local dates.

create or replace function public.generate_pay_periods(
 p_business_id uuid,
 p_as_of_date date default null,
 p_period_count integer default 4
)
returns table(
 id uuid,
 starts_on date,
 ends_on date,
 scheduled_payday date,
 schedule_revision_id uuid
)
language plpgsql
security definer
set search_path=public
as $$
declare
 v_latest public.pay_period_schedule_revisions%rowtype;
 v_schedule public.pay_period_schedule_revisions%rowtype;
 v_next_effective date;
 v_today date;
 v_cursor date;
 v_start date;
 v_end date;
 v_existing public.pay_periods%rowtype;
 v_count integer:=0;
 v_span integer;
begin
 if auth.uid() is null or not public.has_business_role(p_business_id,array['owner','admin']) then
  raise exception 'Only owners and administrators can generate pay periods' using errcode='42501';
 end if;
 if p_period_count is null or p_period_count<1 or p_period_count>24 then
  raise exception 'Pay-period generation must request between 1 and 24 periods' using errcode='22023';
 end if;

 -- Serializes all calendar generation for this tenant. The exclusion constraint
 -- remains the final database guarantee against overlaps.
 perform pg_advisory_xact_lock(hashtextextended('pay-period-generation:'||p_business_id::text,0));

 select * into v_latest from public.pay_period_schedule_revisions
 where business_id=p_business_id order by effective_start_date desc limit 1;
 if not found then
  raise exception 'Create a pay-period schedule before generating periods' using errcode='P0002';
 end if;
 v_today:=coalesce(p_as_of_date,(now() at time zone v_latest.time_zone)::date);

 select * into v_schedule from public.pay_period_schedule_revisions
 where business_id=p_business_id and effective_start_date<=v_today
 order by effective_start_date desc limit 1;
 if not found then
  raise exception 'No pay-period schedule is effective on %',v_today using errcode='P0002';
 end if;
 v_cursor:=v_today;

 while v_count<p_period_count loop
  -- Resolve the revision from the candidate date, not merely from the initial
  -- request date, so a boundary-aligned future revision is honored.
  select * into v_schedule from public.pay_period_schedule_revisions
  where business_id=p_business_id and effective_start_date<=v_cursor
  order by effective_start_date desc limit 1;
  if not found then
   raise exception 'No pay-period schedule is effective on %',v_cursor using errcode='P0002';
  end if;

  if v_schedule.cadence in ('weekly','biweekly') then
   v_span:=case when v_schedule.cadence='weekly' then 7 else 14 end;
   v_start:=v_schedule.anchor_date + (floor((v_cursor-v_schedule.anchor_date)::numeric/v_span)::integer*v_span);
   v_end:=v_start+(v_span-1);
  elsif v_schedule.cadence='semimonthly' then
   v_start:=date_trunc('month',v_cursor)::date + case when extract(day from v_cursor)<=15 then 0 else 15 end;
   v_end:=case when extract(day from v_cursor)<=15 then date_trunc('month',v_cursor)::date+14 else (date_trunc('month',v_cursor)::date+interval '1 month - 1 day')::date end;
  else
   v_start:=date_trunc('month',v_cursor)::date;
   v_end:=(date_trunc('month',v_cursor)::date+interval '1 month - 1 day')::date;
  end if;

  select effective_start_date into v_next_effective from public.pay_period_schedule_revisions
  where business_id=p_business_id and effective_start_date>v_schedule.effective_start_date
  order by effective_start_date limit 1;
  if v_next_effective is not null and v_next_effective>v_start and v_next_effective<=v_end then
   raise exception 'Schedule revision effective % falls inside generated period % through %. Choose a period-boundary effective date.',v_next_effective,v_start,v_end using errcode='23514';
  end if;

  select p.* into v_existing from public.pay_periods p
  where p.business_id=p_business_id and p.starts_on=v_start and p.ends_on=v_end;
  if found then
   -- Legacy periods are deliberately retained as-is. A generated period must
   -- exactly match its immutable revision and payday or the administrator must
   -- resolve the incompatible historical/future calendar manually.
   if v_existing.schedule_revision_id is not null and
      (v_existing.schedule_revision_id<>v_schedule.id or v_existing.scheduled_payday<>(v_end+v_schedule.payday_offset_days)) then
    raise exception 'Existing pay period % through % is incompatible with the effective schedule revision',v_start,v_end using errcode='23514';
   end if;
  else
   if exists(select 1 from public.pay_periods p where p.business_id=p_business_id and daterange(p.starts_on,p.ends_on,'[]') && daterange(v_start,v_end,'[]')) then
    raise exception 'Existing pay period overlaps generated period % through %; historical periods were not changed',v_start,v_end using errcode='23P01';
   end if;
   insert into public.pay_periods(business_id,starts_on,ends_on,schedule_revision_id,scheduled_payday,created_by,updated_by)
   values(p_business_id,v_start,v_end,v_schedule.id,v_end+v_schedule.payday_offset_days,auth.uid(),auth.uid())
   returning * into v_existing;
  end if;

  id:=v_existing.id; starts_on:=v_existing.starts_on; ends_on:=v_existing.ends_on;
  scheduled_payday:=v_existing.scheduled_payday; schedule_revision_id:=v_existing.schedule_revision_id;
  return next;
  v_count:=v_count+1;
  v_cursor:=v_end+1;
 end loop;
end $$;

revoke all on function public.generate_pay_periods(uuid,date,integer) from public;
grant execute on function public.generate_pay_periods(uuid,date,integer) to authenticated;
notify pgrst,'reload schema';
