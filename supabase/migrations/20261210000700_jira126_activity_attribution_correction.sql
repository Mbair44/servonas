-- Jira #126: project assignment and operation activity with the actual employee.
-- Forward-only correction; foundational tables and timeline columns already exist.
begin;

create or replace function public.log_rental_operation_activity()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_employee_id uuid; v_actor_name text;
begin
  select coalesce(new.actor_employee_id,e.id), coalesce(nullif(e.preferred_name,''),new.actor_name)
    into v_employee_id,v_actor_name
  from public.employees e
  where e.business_id=new.business_id
    and (e.id=new.actor_employee_id or e.auth_user_id=new.actor_id)
  order by (e.id=new.actor_employee_id) desc
  limit 1;
  insert into public.job_timeline_events(business_id,job_id,event_type,summary,actor_id,actor_employee_id,actor_name,source_key,metadata)
  select new.business_id,o.job_id,'rental_operation_status',
    initcap(new.operation_type)||' operation: '||coalesce(new.from_status,'created')||' → '||new.to_status,
    new.actor_id,v_employee_id,coalesce(v_actor_name,new.actor_name,'Team member'),'rental_operation_event:'||new.id::text,
    jsonb_build_object('operation_id',new.operation_id,'operation_type',new.operation_type,'from_status',new.from_status,'to_status',new.to_status,'occurred_at',new.occurred_at)
  from public.rental_operations o where o.id=new.operation_id and o.job_id is not null
  on conflict (job_id,source_key) do nothing;
  if new.to_status='completed' then perform public.reconcile_rental_parent_after_operation_v1(new.operation_id); end if;
  return new;
end $$;

create or replace function public.log_rental_operation_assignment_activity()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_job_id uuid; v_employee_id uuid; v_actor_name text;
begin
  select o.job_id into v_job_id from public.rental_operations o
  where o.id=new.operation_id and o.business_id=new.business_id;
  if v_job_id is null then return new; end if;
  select e.id,coalesce(nullif(e.preferred_name,''),'Team member') into v_employee_id,v_actor_name
  from public.employees e where e.business_id=new.business_id and e.auth_user_id=new.actor_id limit 1;
  insert into public.job_timeline_events(business_id,job_id,event_type,summary,actor_id,actor_employee_id,actor_name,source_key,metadata)
  values(new.business_id,v_job_id,'rental_operation_assignment',
    initcap(new.action)||' '||coalesce(new.assignment_role,'operation')||' operation assignment',
    new.actor_id,v_employee_id,v_actor_name,'rental_operation_assignment_event:'||new.id::text,
    jsonb_build_object('operation_id',new.operation_id,'technician_id',new.technician_id,'assignment_role',new.assignment_role,'assignment_source',new.assignment_source,'request_id',new.request_id))
  on conflict (job_id,source_key) do nothing;
  return new;
end $$;
drop trigger if exists rental_operation_assignment_activity on public.rental_operation_assignment_events;
create trigger rental_operation_assignment_activity after insert on public.rental_operation_assignment_events
for each row execute function public.log_rental_operation_assignment_activity();
revoke all on function public.log_rental_operation_activity(),public.log_rental_operation_assignment_activity() from public,anon,authenticated;

commit;
