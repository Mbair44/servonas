-- Jira #126: production-safe correction for inherited assignment sync.
-- This is additive because 20261209000600 has already been applied in production.
begin;

create or replace function public.sync_rental_parent_assignment_v1(p_job_id uuid,p_technician_id uuid,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_business_id uuid; v_operation record; v_existing public.rental_operation_assignments%rowtype;
begin
 select business_id into v_business_id from public.jobs where id=p_job_id and not is_deleted for update;
 if v_business_id is null or not public.has_business_role(v_business_id,array['owner','admin','manager']) then raise exception 'Parent rental assignment denied' using errcode='42501'; end if;
 if p_request_id is null then raise exception 'Request ID is required' using errcode='22023'; end if;
 for v_operation in select id from public.rental_operations where business_id=v_business_id and job_id=p_job_id for update loop
  if p_technician_id is null then
   with revoked as (
     update public.rental_operation_assignments
     set is_active=false,removed_at=now(),removed_by=auth.uid()
     where operation_id=v_operation.id and assignment_source='inherited' and is_active
     returning technician_id,assignment_role
   )
   insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata)
   select v_business_id,v_operation.id,auth.uid(),technician_id,'removed',assignment_role,'inherited',p_request_id,jsonb_build_object('reason','parent_assignment_removed') from revoked;
  elsif exists(select 1 from public.technician_profiles where business_id=v_business_id and id=p_technician_id and is_active and is_technician and can_be_assigned_jobs) then
   if exists(select 1 from public.rental_operation_assignments where operation_id=v_operation.id and assignment_source='explicit' and assignment_role='primary' and is_active) then
    with revoked as (
      update public.rental_operation_assignments
      set is_active=false,removed_at=now(),removed_by=auth.uid()
      where operation_id=v_operation.id and assignment_source='inherited' and assignment_role='primary' and is_active
      returning technician_id,assignment_role
    )
    insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata)
    select v_business_id,v_operation.id,auth.uid(),technician_id,'removed',assignment_role,'inherited',p_request_id,jsonb_build_object('reason','explicit_operation_override_preserved') from revoked;
   else
    select * into v_existing from public.rental_operation_assignments where operation_id=v_operation.id and assignment_source='inherited' and assignment_role='primary' and is_active for update;
    if found then
      update public.rental_operation_assignments set technician_id=p_technician_id,assigned_by=auth.uid(),assigned_at=now() where id=v_existing.id;
      insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata)
      values(v_business_id,v_operation.id,auth.uid(),p_technician_id,'reassigned','primary','inherited',p_request_id,jsonb_build_object('previousTechnicianId',v_existing.technician_id));
    elsif exists(select 1 from public.rental_operation_assignments where operation_id=v_operation.id and technician_id=p_technician_id and is_active) then null;
    else
      insert into public.rental_operation_assignments(business_id,operation_id,technician_id,assignment_role,assigned_by,assignment_source) values(v_business_id,v_operation.id,p_technician_id,'primary',auth.uid(),'inherited');
      insert into public.rental_operation_assignment_events(business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata)
      values(v_business_id,v_operation.id,auth.uid(),p_technician_id,'assigned','primary','inherited',p_request_id,'{}'::jsonb);
    end if;
   end if;
  else raise exception 'Technician cannot be assigned' using errcode='42501'; end if;
 end loop;
 return jsonb_build_object('jobId',p_job_id,'replayed',false);
end $$;
revoke all on function public.sync_rental_parent_assignment_v1(uuid,uuid,uuid) from public,anon;
grant execute on function public.sync_rental_parent_assignment_v1(uuid,uuid,uuid) to authenticated;

commit;
