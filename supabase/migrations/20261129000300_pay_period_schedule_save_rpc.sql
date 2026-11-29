-- PP4B: the only write path for immutable tenant pay-period schedule revisions.
-- This shares PP2's tenant calendar lock so saving and generation serialize.

drop policy if exists "owners admins create pay period schedules" on public.pay_period_schedule_revisions;
revoke insert,update,delete on public.pay_period_schedule_revisions from authenticated;

create or replace function public.save_pay_period_schedule_revision(
 p_business_id uuid,
 p_cadence text,
 p_anchor_date date,
 p_effective_start_date date,
 p_payday_offset_days integer
)
returns uuid
language plpgsql
security definer
set search_path=public
as $$
declare
 v_settings public.business_timekeeping_settings%rowtype;
 v_latest public.pay_period_schedule_revisions%rowtype;
 v_existing_id uuid;
 v_latest_period_end date;
 v_expected_effective date;
 v_today date;
 v_span integer;
 v_old_period_start date;
begin
 if auth.uid() is null or not public.has_business_role(p_business_id,array['owner','admin']) then
  raise exception 'Only owners and administrators can save pay-period schedules' using errcode='42501';
 end if;
 if p_cadence not in ('weekly','biweekly','semimonthly','monthly') then
  raise exception 'Choose a supported pay frequency' using errcode='22023';
 end if;
 if p_anchor_date is null or p_effective_start_date is null then
  raise exception 'Anchor date and effective start date are required' using errcode='22023';
 end if;
 if p_payday_offset_days is null or p_payday_offset_days<0 or p_payday_offset_days>366 then
  raise exception 'Payday offset must be between 0 and 366 calendar days' using errcode='22023';
 end if;
 if p_cadence in ('semimonthly','monthly') and extract(day from p_anchor_date)<>1 then
  raise exception '% schedules require an anchor on the first day of a month',p_cadence using errcode='22023';
 end if;
 if p_cadence in ('weekly','biweekly') then
  v_span:=case when p_cadence='weekly' then 7 else 14 end;
  if p_effective_start_date<>p_anchor_date+(floor((p_effective_start_date-p_anchor_date)::numeric/v_span)::integer*v_span) then
   raise exception 'Effective start date must be a % pay-period boundary for its anchor date',p_cadence using errcode='22023';
  end if;
 elsif p_cadence='semimonthly' and extract(day from p_effective_start_date) not in (1,16) then
  raise exception 'Semi-monthly schedules must begin on the 1st or 16th' using errcode='22023';
 elsif p_cadence='monthly' and extract(day from p_effective_start_date)<>1 then
  raise exception 'Monthly schedules must begin on the first day of a month' using errcode='22023';
 end if;

 perform pg_advisory_xact_lock(hashtextextended('pay-period-generation:'||p_business_id::text,0));
 select * into v_settings from public.business_timekeeping_settings where business_id=p_business_id for share;
 if not found then
  raise exception 'Configure timekeeping time zone and workweek settings before saving a pay schedule' using errcode='P0002';
 end if;
 v_today:=(now() at time zone v_settings.time_zone)::date;

 -- An exact retry is safe and returns the immutable record already created.
 select id into v_existing_id from public.pay_period_schedule_revisions
 where business_id=p_business_id and cadence=p_cadence and anchor_date=p_anchor_date
  and effective_start_date=p_effective_start_date and payday_offset_days=p_payday_offset_days;
 if v_existing_id is not null then return v_existing_id; end if;

 select * into v_latest from public.pay_period_schedule_revisions
 where business_id=p_business_id order by effective_start_date desc limit 1;
 select max(ends_on) into v_latest_period_end from public.pay_periods where business_id=p_business_id;

 if v_latest is null then
  if p_effective_start_date<v_today then
   raise exception 'An initial pay schedule cannot begin before the current tenant-local date (%)',v_today using errcode='22023';
  end if;
 elsif p_effective_start_date<=v_latest.effective_start_date then
  raise exception 'A schedule change must be effective after the latest immutable schedule revision (%)',v_latest.effective_start_date using errcode='23514';
 end if;

 if v_latest_period_end is not null then
  v_expected_effective:=v_latest_period_end+1;
  if p_effective_start_date<>v_expected_effective then
   raise exception 'Existing pay periods run through %. The next schedule revision must begin % to avoid a gap or rewrite.',v_latest_period_end,v_expected_effective using errcode='23514';
  end if;
 end if;

 -- A revision must begin exactly at the previous cadence boundary. Otherwise
 -- PP2 would correctly reject a generated period crossing the revision.
 if v_latest is not null then
  if v_latest.cadence in ('weekly','biweekly') then
   v_span:=case when v_latest.cadence='weekly' then 7 else 14 end;
   v_old_period_start:=v_latest.anchor_date+(floor((p_effective_start_date-v_latest.anchor_date)::numeric/v_span)::integer*v_span);
  elsif v_latest.cadence='semimonthly' then
   v_old_period_start:=date_trunc('month',p_effective_start_date)::date+case when extract(day from p_effective_start_date)<=15 then 0 else 15 end;
  else
   v_old_period_start:=date_trunc('month',p_effective_start_date)::date;
  end if;
  if p_effective_start_date<>v_old_period_start then
   raise exception 'Schedule revisions must begin on the current schedule''s pay-period boundary (%)',v_old_period_start using errcode='23514';
  end if;
 end if;

 insert into public.pay_period_schedule_revisions(
  business_id,cadence,anchor_date,effective_start_date,time_zone,workweek_start_day,workweek_start_time,payday_offset_days,created_by
 ) values(
  p_business_id,p_cadence,p_anchor_date,p_effective_start_date,v_settings.time_zone,v_settings.workweek_start_day,v_settings.workweek_start_time,p_payday_offset_days,auth.uid()
 ) returning id into v_existing_id;
 return v_existing_id;
end $$;

revoke all on function public.save_pay_period_schedule_revision(uuid,text,date,date,integer) from public;
grant execute on function public.save_pay_period_schedule_revision(uuid,text,date,date,integer) to authenticated;
notify pgrst,'reload schema';
