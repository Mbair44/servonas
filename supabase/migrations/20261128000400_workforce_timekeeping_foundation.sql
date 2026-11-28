-- PR 6: timekeeping is deliberately separate from jobs, routing and payroll.
create table public.business_timekeeping_settings(
 business_id uuid primary key references public.businesses(id) on delete cascade,
 enabled boolean not null default false,time_zone text not null default 'America/Phoenix',
 workweek_start_day smallint not null default 1 check(workweek_start_day between 0 and 6),workweek_start_time time not null default '00:00',
 pay_period_cadence text not null default 'biweekly' check(pay_period_cadence in('weekly','biweekly','semimonthly','monthly')),
 pay_period_anchor_date date,weekly_overtime_threshold_minutes integer not null default 2400 check(weekly_overtime_threshold_minutes between 0 and 10080),
 capture_punch_location boolean not null default false,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),updated_by uuid references auth.users(id) on delete set null
);

create table public.time_shifts(
 id uuid primary key default gen_random_uuid(),business_id uuid not null,employee_id uuid not null,
 clock_in_at timestamptz not null,clock_out_at timestamptz,status text not null default 'open' check(status in('open','closed','corrected')),
 source text not null default 'web' check(source in('web','mobile','offline_sync','manager_correction')),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 created_by uuid references auth.users(id) on delete set null,updated_by uuid references auth.users(id) on delete set null,
 check(clock_out_at is null or clock_out_at>=clock_in_at),check((status='open')=(clock_out_at is null)),
 foreign key(business_id,employee_id) references public.employees(business_id,id) on delete restrict,
 unique(business_id,id)
);
create unique index time_shifts_one_open_employee on public.time_shifts(business_id,employee_id) where status='open';
create index time_shifts_employee_clock_idx on public.time_shifts(business_id,employee_id,clock_in_at desc);

create table public.time_breaks(
 id uuid primary key default gen_random_uuid(),business_id uuid not null,employee_id uuid not null,shift_id uuid not null,
 started_at timestamptz not null,ended_at timestamptz,paid boolean not null default false,status text not null default 'open' check(status in('open','closed','corrected')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),created_by uuid references auth.users(id) on delete set null,updated_by uuid references auth.users(id) on delete set null,
 check(ended_at is null or ended_at>=started_at),check((status='open')=(ended_at is null)),
 foreign key(business_id,employee_id) references public.employees(business_id,id) on delete restrict,
 foreign key(business_id,shift_id) references public.time_shifts(business_id,id) on delete restrict,
 unique(business_id,id)
);
create unique index time_breaks_one_open_employee on public.time_breaks(business_id,employee_id) where status='open';
create index time_breaks_shift_idx on public.time_breaks(business_id,shift_id,started_at);

create table public.time_punch_events(
 id uuid primary key default gen_random_uuid(),business_id uuid not null,employee_id uuid not null,shift_id uuid,break_id uuid,
 event_type text not null check(event_type in('clock_in','clock_out','break_start','break_end','correction_requested','correction_applied')),
 occurred_at timestamptz not null,received_at timestamptz not null default now(),source text not null check(source in('web','mobile','offline_sync','manager_correction')),
 actor_user_id uuid references auth.users(id) on delete set null,client_request_id uuid not null,location jsonb,
 correction_reason text,metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object'),
 foreign key(business_id,employee_id) references public.employees(business_id,id) on delete restrict,
 foreign key(business_id,shift_id) references public.time_shifts(business_id,id) on delete restrict,
 foreign key(business_id,break_id) references public.time_breaks(business_id,id) on delete restrict,
 unique(business_id,employee_id,client_request_id,event_type)
);
create index time_punch_events_employee_idx on public.time_punch_events(business_id,employee_id,occurred_at desc);

create table public.time_correction_requests(
 id uuid primary key default gen_random_uuid(),business_id uuid not null,employee_id uuid not null,shift_id uuid,
 status text not null default 'requested' check(status in('requested','approved','rejected','applied','cancelled')),
 requested_at timestamptz not null default now(),requested_by uuid references auth.users(id) on delete set null,reason text not null check(length(trim(reason)) between 1 and 2000),
 original_values jsonb not null default '{}'::jsonb,requested_values jsonb not null default '{}'::jsonb,reviewed_at timestamptz,reviewed_by uuid references auth.users(id) on delete set null,review_note text,
 foreign key(business_id,employee_id) references public.employees(business_id,id) on delete restrict,
 foreign key(business_id,shift_id) references public.time_shifts(business_id,id) on delete restrict
);

create table public.pay_periods(
 id uuid primary key default gen_random_uuid(),business_id uuid not null,starts_on date not null,ends_on date not null,status text not null default 'open' check(status in('open','review','approved','exported','locked')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),created_by uuid references auth.users(id) on delete set null,updated_by uuid references auth.users(id) on delete set null,
 check(ends_on>=starts_on),unique(business_id,id),foreign key(business_id) references public.businesses(id) on delete cascade
);
create index pay_periods_business_dates_idx on public.pay_periods(business_id,starts_on desc);
create or replace function public.prevent_overlapping_pay_periods() returns trigger language plpgsql set search_path=public as $$begin
 if exists(select 1 from public.pay_periods p where p.business_id=new.business_id and p.id<>new.id and daterange(p.starts_on,p.ends_on,'[]') && daterange(new.starts_on,new.ends_on,'[]')) then raise exception 'Pay periods cannot overlap' using errcode='23P01'; end if; return new; end$$;
create trigger pay_periods_prevent_overlap before insert or update on public.pay_periods for each row execute function public.prevent_overlapping_pay_periods();

alter table public.business_timekeeping_settings enable row level security;
alter table public.time_shifts enable row level security; alter table public.time_breaks enable row level security; alter table public.time_punch_events enable row level security; alter table public.time_correction_requests enable row level security; alter table public.pay_periods enable row level security;
create policy "owners admins manage timekeeping settings" on public.business_timekeeping_settings for all to authenticated using(public.has_business_role(business_id,array['owner','admin'])) with check(public.has_business_role(business_id,array['owner','admin']));
create policy "employees read own shifts" on public.time_shifts for select to authenticated using(auth.uid()=(select e.auth_user_id from public.employees e where e.id=employee_id and e.business_id=time_shifts.business_id) or public.has_business_role(business_id,array['owner','admin']));
create policy "employees read own breaks" on public.time_breaks for select to authenticated using(auth.uid()=(select e.auth_user_id from public.employees e where e.id=employee_id and e.business_id=time_breaks.business_id) or public.has_business_role(business_id,array['owner','admin']));
create policy "employees read own punch events" on public.time_punch_events for select to authenticated using(auth.uid()=(select e.auth_user_id from public.employees e where e.id=employee_id and e.business_id=time_punch_events.business_id) or public.has_business_role(business_id,array['owner','admin']));
create policy "employees request own corrections" on public.time_correction_requests for select to authenticated using(auth.uid()=(select e.auth_user_id from public.employees e where e.id=employee_id and e.business_id=time_correction_requests.business_id) or public.has_business_role(business_id,array['owner','admin']));
create policy "employees create own corrections" on public.time_correction_requests for insert to authenticated with check(auth.uid()=requested_by and auth.uid()=(select e.auth_user_id from public.employees e where e.id=employee_id and e.business_id=time_correction_requests.business_id));
create policy "owners admins manage corrections" on public.time_correction_requests for all to authenticated using(public.has_business_role(business_id,array['owner','admin'])) with check(public.has_business_role(business_id,array['owner','admin']));
create policy "owners admins manage pay periods" on public.pay_periods for all to authenticated using(public.has_business_role(business_id,array['owner','admin'])) with check(public.has_business_role(business_id,array['owner','admin']));

create or replace function public.timekeeping_employee(p_business_id uuid) returns uuid language plpgsql security definer set search_path=public as $$declare v_employee uuid;begin
 select id into v_employee from public.employees where business_id=p_business_id and auth_user_id=auth.uid() and is_active limit 1;
 if v_employee is null then raise exception 'Active employee identity required' using errcode='42501'; end if; return v_employee; end$$;
create or replace function public.timekeeping_clock_in(p_business_id uuid,p_occurred_at timestamptz,p_client_request_id uuid,p_source text default 'web') returns uuid language plpgsql security definer set search_path=public as $$declare v_employee uuid;v_shift uuid;begin
 if not exists(select 1 from public.business_timekeeping_settings where business_id=p_business_id and enabled) then raise exception 'Timekeeping is disabled' using errcode='42501'; end if; v_employee:=public.timekeeping_employee(p_business_id);
 select shift_id into v_shift from public.time_punch_events where business_id=p_business_id and employee_id=v_employee and client_request_id=p_client_request_id and event_type='clock_in'; if v_shift is not null then return v_shift; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||v_employee::text,0));
 if exists(select 1 from public.time_shifts where business_id=p_business_id and employee_id=v_employee and status='open') then raise exception 'An open shift already exists' using errcode='23505'; end if;
 insert into public.time_shifts(business_id,employee_id,clock_in_at,source,created_by,updated_by) values(p_business_id,v_employee,p_occurred_at,p_source,auth.uid(),auth.uid()) returning id into v_shift;
 insert into public.time_punch_events(business_id,employee_id,shift_id,event_type,occurred_at,source,actor_user_id,client_request_id) values(p_business_id,v_employee,v_shift,'clock_in',p_occurred_at,p_source,auth.uid(),p_client_request_id); return v_shift;end$$;
create or replace function public.timekeeping_clock_out(p_business_id uuid,p_occurred_at timestamptz,p_client_request_id uuid,p_source text default 'web') returns uuid language plpgsql security definer set search_path=public as $$declare v_employee uuid;v_shift uuid;begin
 v_employee:=public.timekeeping_employee(p_business_id);select shift_id into v_shift from public.time_punch_events where business_id=p_business_id and employee_id=v_employee and client_request_id=p_client_request_id and event_type='clock_out';if v_shift is not null then return v_shift;end if;perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||v_employee::text,0));select id into v_shift from public.time_shifts where business_id=p_business_id and employee_id=v_employee and status='open' for update;if v_shift is null then raise exception 'No open shift exists' using errcode='P0002';end if;if exists(select 1 from public.time_breaks where business_id=p_business_id and employee_id=v_employee and status='open') then raise exception 'End the active break before clocking out' using errcode='23514';end if;update public.time_shifts set clock_out_at=p_occurred_at,status='closed',updated_at=now(),updated_by=auth.uid() where id=v_shift and p_occurred_at>=clock_in_at;if not found then raise exception 'Clock-out cannot precede clock-in' using errcode='22023';end if;insert into public.time_punch_events(business_id,employee_id,shift_id,event_type,occurred_at,source,actor_user_id,client_request_id) values(p_business_id,v_employee,v_shift,'clock_out',p_occurred_at,p_source,auth.uid(),p_client_request_id);return v_shift;end$$;
create or replace function public.timekeeping_break(p_business_id uuid,p_occurred_at timestamptz,p_client_request_id uuid,p_paid boolean,p_start boolean) returns uuid language plpgsql security definer set search_path=public as $$declare v_employee uuid;v_shift uuid;v_break uuid;v_event text:=case when p_start then 'break_start' else 'break_end' end;begin
 v_employee:=public.timekeeping_employee(p_business_id);select break_id into v_break from public.time_punch_events where business_id=p_business_id and employee_id=v_employee and client_request_id=p_client_request_id and event_type=v_event;if v_break is not null then return v_break;end if;perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||v_employee::text,0));if p_start then select id into v_shift from public.time_shifts where business_id=p_business_id and employee_id=v_employee and status='open' for update;if v_shift is null then raise exception 'No open shift exists' using errcode='P0002';end if;if exists(select 1 from public.time_breaks where business_id=p_business_id and employee_id=v_employee and status='open') then raise exception 'An active break already exists' using errcode='23505';end if;insert into public.time_breaks(business_id,employee_id,shift_id,started_at,paid,created_by,updated_by) values(p_business_id,v_employee,v_shift,p_occurred_at,p_paid,auth.uid(),auth.uid()) returning id into v_break;else select id,shift_id into v_break,v_shift from public.time_breaks where business_id=p_business_id and employee_id=v_employee and status='open' for update;if v_break is null then raise exception 'No active break exists' using errcode='P0002';end if;update public.time_breaks set ended_at=p_occurred_at,status='closed',updated_at=now(),updated_by=auth.uid() where id=v_break and p_occurred_at>=started_at;if not found then raise exception 'Break end cannot precede start' using errcode='22023';end if;end if;insert into public.time_punch_events(business_id,employee_id,shift_id,break_id,event_type,occurred_at,source,actor_user_id,client_request_id) values(p_business_id,v_employee,v_shift,v_break,v_event,p_occurred_at,'web',auth.uid(),p_client_request_id);return v_break;end$$;
revoke all on function public.timekeeping_employee(uuid) from public;revoke all on function public.timekeeping_clock_in(uuid,timestamptz,uuid,text) from public;revoke all on function public.timekeeping_clock_out(uuid,timestamptz,uuid,text) from public;revoke all on function public.timekeeping_break(uuid,timestamptz,uuid,boolean,boolean) from public;
grant execute on function public.timekeeping_clock_in(uuid,timestamptz,uuid,text),public.timekeeping_clock_out(uuid,timestamptz,uuid,text),public.timekeeping_break(uuid,timestamptz,uuid,boolean,boolean) to authenticated;
notify pgrst,'reload schema';
