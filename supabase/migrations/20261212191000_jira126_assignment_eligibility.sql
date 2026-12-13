-- Jira #126: assignment eligibility at the shared server boundary. No identity
-- provisioning or historical assignment rows are modified.
begin;
create or replace function public.is_assignable_technician_v1(p_business_id uuid,p_technician_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists (
    select 1 from public.technician_profiles t
    join public.employees e on e.business_id=t.business_id and e.id=t.employee_id
    join public.business_members m on m.business_id=t.business_id and m.user_id=t.member_user_id
    where t.business_id=p_business_id and t.id=p_technician_id
      and t.is_active and t.is_technician and t.can_be_assigned_jobs
      and e.is_active and e.employment_status='active' and e.termination_date is null
      and e.auth_user_id=t.member_user_id
      and m.role in ('owner','admin','manager','staff')
  );
$$;
revoke all on function public.is_assignable_technician_v1(uuid,uuid) from public,anon;
grant execute on function public.is_assignable_technician_v1(uuid,uuid) to authenticated,service_role;

create or replace view public.assignable_technician_directory_v1
with (security_invoker=true) as
select * from public.technician_directory d
where public.is_assignable_technician_v1(d.business_id,d.id);
revoke all on public.assignable_technician_directory_v1 from public,anon;
grant select on public.assignable_technician_directory_v1 to authenticated;

create or replace function public.set_job_primary_technician(
  p_job_id uuid,
  p_technician_id uuid
) returns uuid
language plpgsql
security definer
set search_path=public
as $$
declare
  v_business_id uuid;
  v_assignment_id uuid;
begin
  select business_id into v_business_id
  from public.jobs
  where id=p_job_id and is_deleted=false
  for update;

  if v_business_id is null then
    raise exception 'Job not found' using errcode='no_data_found';
  end if;
  if not (
    public.has_business_role(v_business_id,array['owner','admin','manager'])
    or coalesce(auth.role(),'')='service_role'
  ) then
    raise exception 'Permission denied' using errcode='insufficient_privilege';
  end if;
  if p_technician_id is not null and not public.is_assignable_technician_v1(v_business_id,p_technician_id) then
    raise exception 'Technician is not assignable to this job'
      using errcode='foreign_key_violation';
  end if;

  perform set_config('servonas.assignment_sync','on',true);

  update public.job_assignments
  set is_active=false,removed_at=now(),removed_by=auth.uid()
  where business_id=v_business_id
    and job_id=p_job_id
    and assignment_role='primary'
    and is_active=true;

  if p_technician_id is not null then
    update public.job_assignments
    set assignment_role='primary'
    where business_id=v_business_id
      and job_id=p_job_id
      and technician_id=p_technician_id
      and is_active=true
    returning id into v_assignment_id;

    if v_assignment_id is null then
      insert into public.job_assignments(
        business_id,job_id,technician_id,assignment_role,assigned_by
      ) values (
        v_business_id,p_job_id,p_technician_id,'primary',auth.uid()
      )
      returning id into v_assignment_id;
    end if;
  end if;

  update public.jobs
  set assigned_technician_id=p_technician_id,updated_by=auth.uid()
  where id=p_job_id and business_id=v_business_id;

  perform set_config('servonas.assignment_sync','off',true);
  return v_assignment_id;
end; $$;

create or replace function public.set_rental_operation_assignment_v1(
  p_operation_id uuid, p_technician_id uuid, p_assignment_role text, p_request_id uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_operation public.rental_operations%rowtype; v_existing public.rental_operation_assignments%rowtype; v_old uuid;
begin
 if auth.uid() is null or p_request_id is null or p_assignment_role not in ('primary','secondary') then raise exception 'Invalid assignment request' using errcode='22023'; end if;
 select * into v_operation from public.rental_operations where id=p_operation_id for update;
 if not found or not public.has_business_role(v_operation.business_id,array['owner','admin','manager']) then raise exception 'Rental operation assignment denied' using errcode='42501'; end if;
 if exists(select 1 from public.rental_operation_assignment_events where operation_id=p_operation_id and actor_id=auth.uid() and request_id=p_request_id) then return jsonb_build_object('operationId',p_operation_id,'replayed',true); end if;
 if not public.is_assignable_technician_v1(v_operation.business_id,p_technician_id) then raise exception 'Technician cannot be assigned' using errcode='42501'; end if;
 if p_assignment_role='primary' then
   select id,technician_id into v_old,v_existing.technician_id from public.rental_operation_assignments where operation_id=p_operation_id and assignment_role='primary' and is_active for update;
   update public.rental_operation_assignments set is_active=false,removed_at=now(),removed_by=auth.uid() where operation_id=p_operation_id and assignment_role='primary' and is_active and technician_id<>p_technician_id;
 end if;
 select * into v_existing from public.rental_operation_assignments where operation_id=p_operation_id and technician_id=p_technician_id and assignment_role=p_assignment_role and is_active for update;
 if not found then
   insert into public.rental_operation_assignments(business_id,operation_id,technician_id,assignment_role,assigned_by,assignment_source) values(v_operation.business_id,p_operation_id,p_technician_id,p_assignment_role,auth.uid(),'explicit');
 end if;
 insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata) values(v_operation.business_id,p_operation_id,auth.uid(),p_technician_id,case when v_old is null then 'assigned' else 'reassigned' end,p_assignment_role,'explicit',p_request_id,jsonb_build_object('previousAssignmentId',v_old));
 return jsonb_build_object('operationId',p_operation_id,'replayed',false);
end $$;

create or replace function public.sync_rental_parent_assignment_v1(p_job_id uuid,p_technician_id uuid,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare b uuid; op record; existing public.rental_operation_assignments%rowtype;
begin
  select business_id into b from public.jobs where id=p_job_id and not is_deleted for update;
  if b is null or not public.has_business_role(b,array['owner','admin','manager']) then raise exception 'Parent rental assignment denied' using errcode='42501'; end if;
  if p_request_id is null then raise exception 'Request ID is required' using errcode='22023'; end if;
  if p_technician_id is not null and not public.is_assignable_technician_v1(b,p_technician_id) then
    raise exception 'Technician cannot be assigned' using errcode='42501';
  end if;
  for op in select id from public.rental_operations where business_id=b and job_id=p_job_id for update loop
    if exists(select 1 from public.rental_operation_assignments where operation_id=op.id and assignment_source='explicit' and assignment_role='primary' and is_active) then
      continue;
    end if;
    if p_technician_id is null then
      with revoked as (update public.rental_operation_assignments set is_active=false,removed_at=now(),removed_by=auth.uid() where operation_id=op.id and assignment_source='inherited' and is_active returning technician_id,assignment_role)
      insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata)
      select b,op.id,auth.uid(),technician_id,'removed',assignment_role,'inherited',p_request_id,jsonb_build_object('reason','parent_assignment_removed') from revoked;
    elsif public.is_assignable_technician_v1(b,p_technician_id) then
      select * into existing from public.rental_operation_assignments where operation_id=op.id and assignment_source='inherited' and assignment_role='primary' and is_active for update;
      if found then
        if existing.technician_id is distinct from p_technician_id then
          update public.rental_operation_assignments set technician_id=p_technician_id,assigned_by=auth.uid(),assigned_at=now() where id=existing.id;
          insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata) values(b,op.id,auth.uid(),p_technician_id,'reassigned','primary','inherited',p_request_id,jsonb_build_object('previousTechnicianId',existing.technician_id));
        end if;
      else
        insert into public.rental_operation_assignments(business_id,operation_id,technician_id,assignment_role,assigned_by,assignment_source) values(b,op.id,p_technician_id,'primary',auth.uid(),'inherited');
        insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata) values(b,op.id,auth.uid(),p_technician_id,'assigned','primary','inherited',p_request_id,'{}'::jsonb);
      end if;
    else raise exception 'Technician cannot be assigned' using errcode='42501'; end if;
  end loop;
  return jsonb_build_object('jobId',p_job_id,'replayed',false);
end $$;
create or replace function public.set_job_technicians(
  p_job_id uuid,
  p_technician_ids uuid[]
) returns void
language plpgsql
security definer
set search_path=public
as $$
declare
  v_business_id uuid;
  v_ids uuid[];
  v_technician_id uuid;
  v_position integer := 0;
begin
  select business_id into v_business_id
  from public.jobs
  where id=p_job_id and is_deleted=false
  for update;

  if v_business_id is null then
    raise exception 'Job not found' using errcode='no_data_found';
  end if;
  if not (
    public.has_business_role(v_business_id,array['owner','admin','manager'])
    or coalesce(auth.role(),'')='service_role'
  ) then
    raise exception 'Permission denied' using errcode='insufficient_privilege';
  end if;

  select coalesce(array_agg(id order by first_position), array[]::uuid[])
  into v_ids
  from (
    select id, min(position) as first_position
    from unnest(coalesce(p_technician_ids,array[]::uuid[])) with ordinality as requested(id,position)
    where id is not null
    group by id
  ) deduplicated;

  if exists (
    select 1 from unnest(v_ids) requested(id)
    where not public.is_assignable_technician_v1(v_business_id,requested.id)
  ) then
    raise exception 'Technician is not assignable to this job'
      using errcode='foreign_key_violation';
  end if;

  perform set_config('servonas.assignment_sync','on',true);

  update public.job_assignments
  set is_active=false, removed_at=now(), removed_by=auth.uid()
  where business_id=v_business_id and job_id=p_job_id and is_active=true;

  foreach v_technician_id in array v_ids loop
    v_position := v_position + 1;
    insert into public.job_assignments (
      business_id, job_id, technician_id, assignment_role, assigned_by
    ) values (
      v_business_id, p_job_id, v_technician_id,
      case when v_position=1 then 'primary' else 'helper' end,
      auth.uid()
    );
  end loop;

  update public.jobs
  set assigned_technician_id=v_ids[1], updated_by=auth.uid()
  where id=p_job_id and business_id=v_business_id;

  perform set_config('servonas.assignment_sync','off',true);
end;
$$;
create or replace function public.inherit_job_location_technician()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_technician_id uuid;
  v_assignment_id uuid;
begin
  if new.assigned_technician_id is not null or new.service_location_id is null then return new; end if;
  select default_technician_id into v_technician_id
  from public.service_locations
  where business_id=new.business_id and id=new.service_location_id
    and is_active and not is_deleted;
  if v_technician_id is null or not public.is_assignable_technician_v1(new.business_id,v_technician_id) then return new; end if;

  perform set_config('servonas.assignment_sync','on',true);
  insert into public.job_assignments(
    business_id,job_id,technician_id,assignment_role,assigned_by
  ) values (
    new.business_id,new.id,v_technician_id,'primary',coalesce(auth.uid(),new.created_by)
  ) returning id into v_assignment_id;
  update public.jobs
  set assigned_technician_id=v_technician_id,
      updated_by=coalesce(auth.uid(),new.updated_by)
  where business_id=new.business_id and id=new.id;
  perform set_config('servonas.assignment_sync','off',true);
  return new;
end $$;
revoke all on function public.inherit_job_location_technician() from public,anon,authenticated;
revoke all on function public.set_job_technicians(uuid,uuid[]) from public;
grant execute on function public.set_job_technicians(uuid,uuid[]) to authenticated,service_role;
revoke all on function public.set_job_primary_technician(uuid,uuid) from public;
grant execute on function public.set_job_primary_technician(uuid,uuid) to authenticated,service_role;
revoke all on function public.set_rental_operation_assignment_v1(uuid,uuid,text,uuid) from public,anon;
grant execute on function public.set_rental_operation_assignment_v1(uuid,uuid,text,uuid) to authenticated;
revoke all on function public.sync_rental_parent_assignment_v1(uuid,uuid,uuid) from public,anon;
grant execute on function public.sync_rental_parent_assignment_v1(uuid,uuid,uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
