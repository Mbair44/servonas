-- Jira #126: consolidated forward-only correction for the deployed rental schema.
-- This migration assumes the foundational rental/assignment/event tables and
-- authorization functions already exist in the production baseline.
begin;

create or replace function public.remove_rental_operation_assignment_v1(
  p_assignment_id uuid, p_request_id uuid
) returns jsonb language plpgsql security definer set search_path=public as $$
declare a public.rental_operation_assignments%rowtype; o public.rental_operations%rowtype;
begin
  if auth.uid() is null or p_request_id is null then raise exception 'Authentication and request ID are required' using errcode='insufficient_privilege'; end if;
  select * into a from public.rental_operation_assignments where id=p_assignment_id for update;
  if not found then raise exception 'Rental operation assignment not found' using errcode='no_data_found'; end if;
  select * into o from public.rental_operations where id=a.operation_id for update;
  if not public.has_business_role(o.business_id,array['owner','admin','manager']) then raise exception 'Rental operation assignment denied' using errcode='42501'; end if;
  if exists(select 1 from public.rental_operation_assignment_events where operation_id=o.id and actor_id=auth.uid() and request_id=p_request_id) then return jsonb_build_object('assignmentId',p_assignment_id,'replayed',true); end if;
  if o.status='completed' then raise exception 'Completed operation history is immutable' using errcode='55000'; end if;
  update public.rental_operation_assignments set is_active=false,removed_at=now(),removed_by=auth.uid() where id=p_assignment_id and is_active;
  if found then
    insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata)
    values(o.business_id,o.id,auth.uid(),a.technician_id,'removed',a.assignment_role,a.assignment_source,p_request_id,jsonb_build_object('assignmentId',p_assignment_id,'previousActive',true));
  end if;
  return jsonb_build_object('assignmentId',p_assignment_id,'replayed',false);
end $$;
revoke all on function public.remove_rental_operation_assignment_v1(uuid,uuid) from public,anon;
grant execute on function public.remove_rental_operation_assignment_v1(uuid,uuid) to authenticated;

create or replace function public.sync_rental_parent_assignment_v1(p_job_id uuid,p_technician_id uuid,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare b uuid; op record; existing public.rental_operation_assignments%rowtype;
begin
  select business_id into b from public.jobs where id=p_job_id and not is_deleted for update;
  if b is null or not public.has_business_role(b,array['owner','admin','manager']) then raise exception 'Parent rental assignment denied' using errcode='42501'; end if;
  if p_request_id is null then raise exception 'Request ID is required' using errcode='22023'; end if;
  for op in select id from public.rental_operations where business_id=b and job_id=p_job_id for update loop
    if exists(select 1 from public.rental_operation_assignments where operation_id=op.id and assignment_source='explicit' and assignment_role='primary' and is_active) then
      continue;
    end if;
    if p_technician_id is null then
      with revoked as (update public.rental_operation_assignments set is_active=false,removed_at=now(),removed_by=auth.uid() where operation_id=op.id and assignment_source='inherited' and is_active returning technician_id,assignment_role)
      insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata)
      select b,op.id,auth.uid(),technician_id,'removed',assignment_role,'inherited',p_request_id,jsonb_build_object('reason','parent_assignment_removed') from revoked;
    elsif exists(select 1 from public.technician_profiles where business_id=b and id=p_technician_id and is_active and is_technician and can_be_assigned_jobs) then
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
revoke all on function public.sync_rental_parent_assignment_v1(uuid,uuid,uuid) from public,anon;
grant execute on function public.sync_rental_parent_assignment_v1(uuid,uuid,uuid) to authenticated;
commit;
