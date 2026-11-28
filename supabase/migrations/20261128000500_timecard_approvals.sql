-- PR 7: approved timecards are immutable snapshots; source punches are never rewritten.
create table public.timecard_approvals(
 id uuid primary key default gen_random_uuid(),business_id uuid not null,employee_id uuid not null,pay_period_id uuid not null,
 status text not null default 'pending' check(status in('pending','approved','reopened','locked','exported')),
 revision integer not null default 0,calculation_version text not null default 'timecard-v1',
 regular_seconds bigint, overtime_seconds bigint,total_payable_seconds bigint,
 compensation_snapshot jsonb, gross_earnings_cents bigint, settings_snapshot jsonb not null default '{}'::jsonb,
 source_revision bigint not null default 0,approved_by uuid references auth.users(id) on delete set null,approved_at timestamptz,
 reopened_by uuid references auth.users(id) on delete set null,reopened_at timestamptz,reopen_reason text,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),updated_by uuid references auth.users(id) on delete set null,
 foreign key(business_id,employee_id) references public.employees(business_id,id) on delete restrict,
 foreign key(business_id,pay_period_id) references public.pay_periods(business_id,id) on delete restrict,
 unique(business_id,employee_id,pay_period_id,revision),unique(business_id,id),
 check((status='approved' and approved_at is not null and approved_by is not null) or status<>'approved'),
 check(reopened_at is null or reopen_reason is not null)
);
create table public.timecard_approval_history(
 id uuid primary key default gen_random_uuid(),business_id uuid not null,timecard_approval_id uuid not null,event_type text not null check(event_type in('approved','reopened','locked','exported')),
 actor_user_id uuid references auth.users(id) on delete set null,occurred_at timestamptz not null default now(),reason text,snapshot jsonb not null default '{}'::jsonb,
 foreign key(business_id,timecard_approval_id) references public.timecard_approvals(business_id,id) on delete restrict
);
-- PR 6 predates this composite reference. Add the matching unique key here
-- rather than weakening the correction-history FK to a global id reference.
alter table public.time_correction_requests
 add constraint time_correction_requests_business_id_id_unique unique(business_id,id);

create table public.timecard_correction_history(
 id uuid primary key default gen_random_uuid(),business_id uuid not null,employee_id uuid not null,correction_request_id uuid,
 action text not null check(action in('requested','approved','rejected','applied')),reason text not null,original_values jsonb not null default '{}'::jsonb,corrected_values jsonb not null default '{}'::jsonb,
 actor_user_id uuid references auth.users(id) on delete set null,created_at timestamptz not null default now(),
 foreign key(business_id,employee_id) references public.employees(business_id,id) on delete restrict,
 foreign key(business_id,correction_request_id) references public.time_correction_requests(business_id,id) on delete restrict
);
create index timecard_correction_history_employee_idx on public.timecard_correction_history(business_id,employee_id,created_at desc);
alter table public.timecard_approvals enable row level security;alter table public.timecard_approval_history enable row level security;
alter table public.timecard_correction_history enable row level security;
create policy "owners admins manage timecard approvals" on public.timecard_approvals for all to authenticated using(public.has_business_role(business_id,array['owner','admin'])) with check(public.has_business_role(business_id,array['owner','admin']));
create policy "employees read own timecard approvals" on public.timecard_approvals for select to authenticated using(auth.uid()=(select auth_user_id from public.employees where id=employee_id and business_id=timecard_approvals.business_id));
create policy "owners admins read approval history" on public.timecard_approval_history for select to authenticated using(public.has_business_role(business_id,array['owner','admin']));
create policy "owners admins read correction history" on public.timecard_correction_history for select to authenticated using(public.has_business_role(business_id,array['owner','admin']));
create policy "employees read own correction history" on public.timecard_correction_history for select to authenticated using(auth.uid()=(select auth_user_id from public.employees where id=employee_id and business_id=timecard_correction_history.business_id));
create or replace function public.decide_time_correction(p_request_id uuid,p_approve boolean,p_reason text) returns uuid language plpgsql security definer set search_path=public as $$declare c public.time_correction_requests;begin
 select * into c from public.time_correction_requests where id=p_request_id for update;
 if not found or not public.has_business_role(c.business_id,array['owner','admin']) then raise exception 'Permission denied' using errcode='42501';end if;
 if c.status<>'requested' or length(trim(coalesce(p_reason,'')))=0 then raise exception 'Only pending corrections with a review reason may be decided' using errcode='23514';end if;
 if exists(select 1 from public.timecard_approvals a join public.pay_periods p on p.id=a.pay_period_id and p.business_id=a.business_id where a.business_id=c.business_id and a.employee_id=c.employee_id and a.status in('approved','locked','exported') and c.requested_at::date between p.starts_on and p.ends_on) then raise exception 'Reopen the approved timecard before changing recorded time' using errcode='23514';end if;
 update public.time_correction_requests set status=case when p_approve then 'approved' else 'rejected' end,reviewed_at=now(),reviewed_by=auth.uid(),review_note=trim(p_reason) where id=c.id;
 insert into public.timecard_correction_history(business_id,employee_id,correction_request_id,action,reason,original_values,corrected_values,actor_user_id) values(c.business_id,c.employee_id,c.id,case when p_approve then 'approved' else 'rejected' end,trim(p_reason),c.original_values,c.requested_values,auth.uid());return c.id;end$$;
create or replace function public.reopen_timecard(p_approval_id uuid,p_reason text) returns uuid language plpgsql security definer set search_path=public as $$declare a public.timecard_approvals;begin
 select * into a from public.timecard_approvals where id=p_approval_id for update;
 if not found or not public.has_business_role(a.business_id,array['owner','admin']) then raise exception 'Permission denied' using errcode='42501';end if;
 if a.status in('locked','exported') then raise exception 'Locked or exported timecards require an adjustment workflow' using errcode='23514';end if;
 if a.status<>'approved' or length(trim(coalesce(p_reason,'')))=0 then raise exception 'Only approved timecards can be reopened with a reason' using errcode='23514';end if;
 update public.timecard_approvals set status='reopened',reopened_by=auth.uid(),reopened_at=now(),reopen_reason=trim(p_reason),updated_at=now(),updated_by=auth.uid() where id=a.id;
 insert into public.timecard_approval_history(business_id,timecard_approval_id,event_type,actor_user_id,reason,snapshot) values(a.business_id,a.id,'reopened',auth.uid(),trim(p_reason),jsonb_build_object('prior_status',a.status,'revision',a.revision));return a.id;end$$;
create or replace function public.approve_timecard(p_business_id uuid,p_employee_id uuid,p_pay_period_id uuid,p_source_revision bigint,p_snapshot jsonb) returns uuid language plpgsql security definer set search_path=public as $$declare p public.pay_periods;a uuid;begin
 select * into p from public.pay_periods where id=p_pay_period_id and business_id=p_business_id for update;
 if not found or not public.has_business_role(p_business_id,array['owner','admin']) then raise exception 'Permission denied' using errcode='42501';end if;
 perform 1 from public.employees where id=p_employee_id and business_id=p_business_id for update;if not found then raise exception 'Employee not found' using errcode='23503';end if;
 if exists(select 1 from public.time_shifts s where s.business_id=p_business_id and s.employee_id=p_employee_id and s.status='open' and s.clock_in_at::date<=p.ends_on) then raise exception 'Open shifts must be resolved before approval' using errcode='23514';end if;
 if exists(select 1 from public.time_breaks b join public.time_shifts s on s.id=b.shift_id where b.business_id=p_business_id and b.employee_id=p_employee_id and b.status='open' and s.clock_in_at::date<=p.ends_on) then raise exception 'Open breaks must be resolved before approval' using errcode='23514';end if;
 if exists(select 1 from public.time_correction_requests c where c.business_id=p_business_id and c.employee_id=p_employee_id and c.status in('requested','approved')) then raise exception 'Pending corrections must be resolved before approval' using errcode='23514';end if;
 if exists(select 1 from public.timecard_approvals t where t.business_id=p_business_id and t.employee_id=p_employee_id and t.pay_period_id=p_pay_period_id and t.status='approved') then raise exception 'Timecard is already approved' using errcode='23505';end if;
 if jsonb_typeof(p_snapshot)<>'object' or not (p_snapshot ? 'regular_seconds' and p_snapshot ? 'overtime_seconds' and p_snapshot ? 'total_payable_seconds' and p_snapshot ? 'compensation_allocations' and p_snapshot ? 'settings') then raise exception 'A complete server-calculated approval snapshot is required' using errcode='22023';end if;
 insert into public.timecard_approvals(business_id,employee_id,pay_period_id,status,revision,regular_seconds,overtime_seconds,total_payable_seconds,compensation_snapshot,gross_earnings_cents,settings_snapshot,source_revision,approved_by,approved_at,updated_by) values(p_business_id,p_employee_id,p_pay_period_id,'approved',1,(p_snapshot->>'regular_seconds')::bigint,(p_snapshot->>'overtime_seconds')::bigint,(p_snapshot->>'total_payable_seconds')::bigint,p_snapshot->'compensation_allocations',nullif(p_snapshot->>'gross_earnings_cents','')::bigint,p_snapshot->'settings',p_source_revision,auth.uid(),now(),auth.uid()) returning id into a;
 insert into public.timecard_approval_history(business_id,timecard_approval_id,event_type,actor_user_id,snapshot) values(p_business_id,a,'approved',auth.uid(),p_snapshot);return a;end$$;
revoke all on function public.reopen_timecard(uuid,text) from public;grant execute on function public.reopen_timecard(uuid,text) to authenticated;
revoke all on function public.decide_time_correction(uuid,boolean,text) from public;grant execute on function public.decide_time_correction(uuid,boolean,text) to authenticated;
-- Approval persistence is intentionally service-role only. The browser cannot
-- submit a payroll snapshot; the server-side calculation service supplies it.
revoke all on function public.approve_timecard(uuid,uuid,uuid,bigint,jsonb) from public;
notify pgrst,'reload schema';
