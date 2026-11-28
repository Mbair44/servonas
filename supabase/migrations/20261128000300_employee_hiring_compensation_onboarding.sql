-- PR 5: reuse public.employees; applicants never become employees automatically.
create table public.employee_compensation_rates(
 id uuid primary key default gen_random_uuid(),business_id uuid not null,employee_id uuid not null,
 compensation_type text not null check(compensation_type in('hourly','annual_salary')),
 amount_cents integer not null check(amount_cents>0),currency text not null default 'USD' check(currency ~ '^[A-Z]{3}$'),
 effective_start_date date not null,effective_end_date date,
 created_by uuid references auth.users(id) on delete set null,created_at timestamptz not null default now(),
 ended_by uuid references auth.users(id) on delete set null,ended_at timestamptz,
 check(effective_end_date is null or effective_end_date>=effective_start_date),
 foreign key(business_id,employee_id) references public.employees(business_id,id) on delete restrict
);
create index employee_compensation_rates_lookup_idx on public.employee_compensation_rates(business_id,employee_id,effective_start_date desc);

create or replace function public.prevent_overlapping_employee_compensation()
returns trigger language plpgsql set search_path=public as $$
begin
 if exists(select 1 from public.employee_compensation_rates r where r.business_id=new.business_id and r.employee_id=new.employee_id and r.id<>new.id and daterange(r.effective_start_date,coalesce(r.effective_end_date,'infinity'::date),'[]') && daterange(new.effective_start_date,coalesce(new.effective_end_date,'infinity'::date),'[]')) then
  raise exception 'Employee compensation periods cannot overlap' using errcode='23P01';
 end if; return new;
end $$;
create trigger employee_compensation_prevent_overlap before insert or update on public.employee_compensation_rates for each row execute function public.prevent_overlapping_employee_compensation();

create table public.employee_onboarding(
 employee_id uuid primary key,business_id uuid not null,status text not null default 'not_started' check(status in('not_started','invited','account_accepted','ready','paused')),
 profile_completed boolean not null default false,workspace_role_assigned boolean not null default false,compensation_configured boolean not null default false,
 invitation_sent boolean not null default false,invitation_accepted boolean not null default false,field_worker_access_configured boolean not null default false,
 external_payroll_onboarding_completed boolean not null default false,training_completed boolean not null default false,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),updated_by uuid references auth.users(id) on delete set null,
 foreign key(business_id,employee_id) references public.employees(business_id,id) on delete cascade
);

create table public.recruiting_hires(
 id uuid primary key default gen_random_uuid(),business_id uuid not null,application_id uuid not null,employee_id uuid not null,
 hired_by uuid references auth.users(id) on delete set null,hired_at timestamptz not null default now(),employment_type text not null,
 start_date date not null,workforce_role_id uuid,workspace_access_role text check(workspace_access_role in('staff','manager','admin')),
 invitation_id uuid,invitation_status text not null default 'not_requested' check(invitation_status in('not_requested','pending','sent','accepted','failed','revoked')),
 source_snapshot jsonb not null default '{}'::jsonb check(jsonb_typeof(source_snapshot)='object'),
 unique(business_id,application_id),unique(business_id,employee_id),
 foreign key(business_id,application_id) references public.job_applications(business_id,id) on delete restrict,
 foreign key(business_id,employee_id) references public.employees(business_id,id) on delete restrict,
 foreign key(business_id,workforce_role_id) references public.workforce_roles(business_id,id) on delete restrict,
 foreign key(business_id,invitation_id) references public.business_invitations(business_id,id) on delete set null
);
create index recruiting_hires_employee_idx on public.recruiting_hires(business_id,employee_id);

alter table public.employee_compensation_rates enable row level security;
alter table public.employee_onboarding enable row level security;
alter table public.recruiting_hires enable row level security;
-- Compensation is intentionally not exposed through the general employee read
-- policies. Historical rate rows are append-only; rate changes go through the
-- narrowly scoped RPC below so the previous period is preserved.
create policy "owners admins read compensation" on public.employee_compensation_rates for select to authenticated using(public.has_business_role(business_id,array['owner','admin']));
create policy "owners admins add compensation" on public.employee_compensation_rates for insert to authenticated with check(public.has_business_role(business_id,array['owner','admin']));
create policy "owners admins manage onboarding" on public.employee_onboarding for all to authenticated using(public.has_business_role(business_id,array['owner','admin'])) with check(public.has_business_role(business_id,array['owner','admin']));
create policy "owners admins manage recruiting hires" on public.recruiting_hires for all to authenticated using(public.has_business_role(business_id,array['owner','admin'])) with check(public.has_business_role(business_id,array['owner','admin']));

create or replace function public.hire_recruiting_applicant(p_application_id uuid,p_employee_id uuid,p_job_title text,p_employee_type text,p_start_date date,p_compensation_type text,p_amount_cents integer,p_currency text,p_workforce_role_id uuid,p_workspace_access_role text)
returns table(hire_id uuid,employee_id uuid,already_hired boolean) language plpgsql security definer set search_path=public as $$
declare a public.job_applications; e public.employees; h public.recruiting_hires; v_employee uuid;
begin
 select * into a from public.job_applications where id=p_application_id for update;
 if not found or not public.has_business_role(a.business_id,array['owner','admin']) then raise exception 'Permission denied' using errcode='42501'; end if;
 select * into h from public.recruiting_hires where business_id=a.business_id and application_id=a.id;
 if found then return query select h.id,h.employee_id,true; return; end if;
 if a.status<>'hired' then raise exception 'Only hired applicants can be onboarded' using errcode='23514'; end if;
 if p_compensation_type not in('hourly','annual_salary') or p_amount_cents<=0 or p_start_date is null then raise exception 'Invalid hiring configuration' using errcode='22023'; end if;
 if p_employee_id is not null then select * into e from public.employees where id=p_employee_id and business_id=a.business_id for update; if not found then raise exception 'Employee not found' using errcode='23503'; end if; v_employee=e.id;
 elsif exists(select 1 from public.employees where business_id=a.business_id and lower(email)=lower(a.email)) then raise exception 'A matching employee exists; select that employee to link' using errcode='23505';
 else insert into public.employees(business_id,first_name,last_name,preferred_name,legal_name,email,phone,job_title,employee_type,hire_date,employment_status,is_active,created_by,updated_by) values(a.business_id,a.first_name,a.last_name,a.first_name,a.first_name||' '||a.last_name,lower(a.email),a.phone,p_job_title,p_employee_type,p_start_date,'active',true,auth.uid(),auth.uid()) returning id into v_employee; end if;
 if p_workforce_role_id is not null and not exists(select 1 from public.workforce_roles where id=p_workforce_role_id and business_id=a.business_id and is_active) then raise exception 'Invalid workforce role' using errcode='23503'; end if;
 if p_workforce_role_id is not null then insert into public.employee_role_assignments(business_id,employee_id,workforce_role_id,effective_from,assigned_by) values(a.business_id,v_employee,p_workforce_role_id,p_start_date,auth.uid()) on conflict do nothing; end if;
 insert into public.employee_compensation_rates(business_id,employee_id,compensation_type,amount_cents,currency,effective_start_date,created_by) values(a.business_id,v_employee,p_compensation_type,p_amount_cents,coalesce(nullif(p_currency,''),'USD'),p_start_date,auth.uid());
 insert into public.employee_onboarding(employee_id,business_id,status,profile_completed,workspace_role_assigned,compensation_configured,updated_by) values(v_employee,a.business_id,'not_started',true,p_workforce_role_id is not null,true,auth.uid()) on conflict(employee_id) do update set compensation_configured=true,updated_at=now(),updated_by=auth.uid();
 insert into public.recruiting_hires(business_id,application_id,employee_id,hired_by,employment_type,start_date,workforce_role_id,workspace_access_role,source_snapshot) values(a.business_id,a.id,v_employee,auth.uid(),p_employee_type,p_start_date,p_workforce_role_id,p_workspace_access_role,jsonb_build_object('application_status',a.status,'job_posting_id',a.job_posting_id,'converted_at',now())) returning id into hire_id;
 employee_id:=v_employee;already_hired:=false; return next;
end $$;
revoke all on function public.hire_recruiting_applicant(uuid,uuid,text,text,date,text,integer,text,uuid,text) from public;
grant execute on function public.hire_recruiting_applicant(uuid,uuid,text,text,date,text,integer,text,uuid,text) to authenticated;

create or replace function public.set_employee_compensation(
 p_employee_id uuid,p_compensation_type text,p_amount_cents integer,p_currency text,p_effective_start_date date
) returns uuid language plpgsql security definer set search_path=public as $$
declare v_business_id uuid; v_rate_id uuid; v_previous public.employee_compensation_rates;
begin
 select business_id into v_business_id from public.employees where id=p_employee_id for update;
 if v_business_id is null or not public.has_business_role(v_business_id,array['owner','admin']) then
  raise exception 'Permission denied' using errcode='42501';
 end if;
 if p_compensation_type not in('hourly','annual_salary') or p_amount_cents<=0 or p_effective_start_date is null or coalesce(nullif(p_currency,''),'USD') !~ '^[A-Z]{3}$' then
  raise exception 'Invalid compensation configuration' using errcode='22023';
 end if;
 select * into v_previous from public.employee_compensation_rates
  where business_id=v_business_id and employee_id=p_employee_id and effective_start_date<p_effective_start_date
  and (effective_end_date is null or effective_end_date>=p_effective_start_date)
  order by effective_start_date desc limit 1 for update;
 if found then
  update public.employee_compensation_rates set effective_end_date=p_effective_start_date-1,ended_at=now(),ended_by=auth.uid()
   where id=v_previous.id;
 end if;
 insert into public.employee_compensation_rates(business_id,employee_id,compensation_type,amount_cents,currency,effective_start_date,created_by)
  values(v_business_id,p_employee_id,p_compensation_type,p_amount_cents,coalesce(nullif(p_currency,''),'USD'),p_effective_start_date,auth.uid()) returning id into v_rate_id;
 insert into public.employee_onboarding(employee_id,business_id,compensation_configured,updated_at,updated_by)
  values(p_employee_id,v_business_id,true,now(),auth.uid())
  on conflict(employee_id) do update set compensation_configured=true,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
 return v_rate_id;
end $$;
revoke all on function public.set_employee_compensation(uuid,text,integer,text,date) from public;
grant execute on function public.set_employee_compensation(uuid,text,integer,text,date) to authenticated;
notify pgrst,'reload schema';
