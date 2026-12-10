-- Jira #126 corrective migration: close the direct-removal audit bypass.
begin;

create or replace function public.remove_rental_operation_assignment_v1(
  p_assignment_id uuid,
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path=public
as $$
declare
  v_assignment public.rental_operation_assignments%rowtype;
  v_operation public.rental_operations%rowtype;
begin
  if auth.uid() is null or p_request_id is null then
    raise exception 'Authentication and request ID are required' using errcode='insufficient_privilege';
  end if;
  select a.* into v_assignment
  from public.rental_operation_assignments a
  where a.id=p_assignment_id
  for update;
  if not found then raise exception 'Rental operation assignment not found' using errcode='no_data_found'; end if;
  select o.* into v_operation from public.rental_operations o where o.id=v_assignment.operation_id for update;
  if not public.has_business_role(v_operation.business_id,array['owner','admin','manager']) then
    raise exception 'Rental operation assignment denied' using errcode='42501';
  end if;
  if exists(select 1 from public.rental_operation_assignment_events where operation_id=v_operation.id and actor_id=auth.uid() and request_id=p_request_id) then
    return jsonb_build_object('assignmentId',p_assignment_id,'replayed',true);
  end if;
  if v_operation.status='completed' then raise exception 'Completed operation history is immutable' using errcode='55000'; end if;
  update public.rental_operation_assignments
  set is_active=false,removed_at=now(),removed_by=auth.uid()
  where id=p_assignment_id and is_active;
  if found then
    insert into public.rental_operation_assignment_events(
      business_id,operation_id,actor_id,technician_id,action,assignment_role,assignment_source,request_id,metadata
    ) values (
      v_operation.business_id,v_operation.id,auth.uid(),v_assignment.technician_id,'removed',
      v_assignment.assignment_role,v_assignment.assignment_source,p_request_id,
      jsonb_build_object('assignmentId',p_assignment_id,'previousActive',true)
    );
  end if;
  return jsonb_build_object('assignmentId',p_assignment_id,'replayed',false);
end;
$$;
revoke all on function public.remove_rental_operation_assignment_v1(uuid,uuid) from public,anon;
grant execute on function public.remove_rental_operation_assignment_v1(uuid,uuid) to authenticated;

commit;
