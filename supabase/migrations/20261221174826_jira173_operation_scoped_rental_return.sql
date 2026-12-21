-- Permit only the active pickup assignee to use the existing custody functions.
-- Existing job and office authorization and all receipt validation remain unchanged.
begin;
create or replace function public.rental_return_context(p_business uuid,p_job uuid) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare b public.bookings%rowtype; m jsonb;
begin
 if auth.uid() is null or not public.is_business_member(p_business) or not (public.has_business_role(p_business,array['owner','admin','manager'])
    or (public.is_active_assigned_job_technician(p_business,p_job) and not exists (
      select 1 from public.rental_operations assigned_operation
      join public.rental_operation_assignments assignment
        on assignment.business_id=assigned_operation.business_id and assignment.operation_id=assigned_operation.id
      where assigned_operation.business_id=p_business and assigned_operation.job_id=p_job
        and assigned_operation.status<>'canceled'
    ))
    or exists (
      select 1 from public.rental_operations o
      join public.bookings assigned_booking on assigned_booking.business_id=o.business_id and assigned_booking.id=o.booking_id and assigned_booking.job_id=o.job_id
      where o.business_id=p_business and o.job_id=p_job and o.operation_type='pickup'
        and o.status<>'canceled' and public.is_active_assigned_rental_operation(p_business,o.id)
    )) then
  raise exception 'Job access denied' using errcode='42501'; end if;
 select * into b from public.bookings where business_id=p_business and job_id=p_job;
 if not found then return null; end if;
 if not exists(select 1 from public.jobs where id=p_job and business_id=p_business and not is_deleted) then
  raise exception 'Job access denied' using errcode='42501'; end if;
 m:=public.rental_return_manifest(p_business,b.id);
 return jsonb_build_object('bookingId',b.id,'manifest',m,'fingerprint',md5(m::text),
  'returned',exists(select 1 from public.rental_return_receipts where business_id=p_business and booking_id=b.id and outcome='returned'),
  'hasException',exists(select 1 from public.rental_return_receipts where business_id=p_business and booking_id=b.id and outcome='exception'));
end $$;

create or replace function public.record_rental_return(p_business uuid,p_job uuid,p_request uuid,
 p_fingerprint text,p_outcome text,p_items jsonb default null,p_resolution_note text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare b public.bookings%rowtype; e uuid; m jsonb; prior public.rental_return_receipts%rowtype;
 line jsonb; report jsonb; total bigint; returned bigint; damaged bigint; missing bigint; has_problem boolean:=false;
begin
 if auth.uid() is null or not public.is_business_member(p_business) or not (public.has_business_role(p_business,array['owner','admin','manager'])
    or (public.is_active_assigned_job_technician(p_business,p_job) and not exists (
      select 1 from public.rental_operations assigned_operation
      join public.rental_operation_assignments assignment
        on assignment.business_id=assigned_operation.business_id and assignment.operation_id=assigned_operation.id
      where assigned_operation.business_id=p_business and assigned_operation.job_id=p_job
        and assigned_operation.status<>'canceled'
    ))
    or exists (
      select 1 from public.rental_operations o
      join public.bookings assigned_booking on assigned_booking.business_id=o.business_id and assigned_booking.id=o.booking_id and assigned_booking.job_id=o.job_id
      where o.business_id=p_business and o.job_id=p_job and o.operation_type='pickup'
        and o.status<>'canceled' and public.is_active_assigned_rental_operation(p_business,o.id)
    )) then
  raise exception 'Job access denied' using errcode='42501'; end if;
 select id into e from public.employees where business_id=p_business and auth_user_id=auth.uid() and is_active;
 -- The canonical operation grant resolves the active employee through the technician profile.
 if e is null then
  select employee.id into e
  from public.rental_operations operation
  join public.rental_operation_assignments assignment on assignment.business_id=operation.business_id and assignment.operation_id=operation.id
  join public.technician_profiles technician on technician.business_id=assignment.business_id and technician.id=assignment.technician_id
  join public.employees employee on employee.business_id=technician.business_id and employee.id=technician.employee_id
  where operation.business_id=p_business and operation.job_id=p_job and operation.operation_type='pickup'
   and operation.status<>'canceled' and public.is_active_assigned_rental_operation(p_business,operation.id)
   and assignment.is_active and technician.member_user_id=auth.uid() and employee.is_active
   and (employee.auth_user_id is null or employee.auth_user_id=auth.uid())
  limit 1;
 end if;
 if e is null then raise exception 'Active employee required' using errcode='42501'; end if;
 if not exists(select 1 from public.jobs where id=p_job and business_id=p_business and not is_deleted) then
  raise exception 'Job access denied' using errcode='42501'; end if;
 select * into b from public.bookings where business_id=p_business and job_id=p_job for update;
 if not found or b.status not in ('paid','confirmed','completed') then
  raise exception 'Booking not eligible for return' using errcode='23514'; end if;
 if length(coalesce(p_resolution_note,''))>1000 then raise exception 'Resolution note is too long' using errcode='22023'; end if;
 if p_request is null or p_outcome not in ('returned','exception') or p_outcome is null then
  raise exception 'Invalid return request' using errcode='22023'; end if;
 select * into prior from public.rental_return_receipts where business_id=p_business and request_id=p_request;
 if found then
  if prior.booking_id<>b.id or prior.actor_user_id<>auth.uid() or prior.outcome<>p_outcome
     or prior.item_report is distinct from p_items or prior.resolution_note is distinct from p_resolution_note
     or md5(prior.manifest::text) is distinct from p_fingerprint then
   raise exception 'Request key reused with different data' using errcode='23505'; end if;
  return jsonb_build_object('receiptId',prior.id,'outcome',prior.outcome,'replayed',true);
 end if;
 if exists(select 1 from public.rental_return_receipts where booking_id=b.id and outcome='returned') then
  raise exception 'Return already confirmed' using errcode='23505'; end if;
 m:=public.rental_return_manifest(p_business,b.id);
 if jsonb_array_length(m)=0 or md5(m::text) is distinct from p_fingerprint then
  raise exception 'Equipment manifest changed or unavailable' using errcode='23514'; end if;
 if p_outcome='returned' then
  if p_items is not null then raise exception 'Bulk confirmation takes no item quantities' using errcode='22023'; end if;
  if exists(select 1 from public.rental_return_receipts where booking_id=b.id and outcome='exception') and
    (not public.has_business_role(p_business,array['owner','admin','manager']) or nullif(trim(p_resolution_note),'') is null) then
   raise exception 'Office resolution and note required' using errcode='42501'; end if;
 else
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)<>jsonb_array_length(m) then
   raise exception 'Report every equipment line' using errcode='22023'; end if;
  for line in select * from jsonb_array_elements(m) loop
   if (select count(*) from jsonb_array_elements(p_items) x where x->>'key'=line->>'key')<>1 then
    raise exception 'Invalid equipment keys' using errcode='22023'; end if;
   select x into report from jsonb_array_elements(p_items) x where x->>'key'=line->>'key';
   if jsonb_typeof(report->'returned') is distinct from 'number' or
      jsonb_typeof(report->'damaged') is distinct from 'number' or jsonb_typeof(report->'missing') is distinct from 'number'
      or (report->>'returned') !~ '^[0-9]+$' or (report->>'damaged') !~ '^[0-9]+$' or (report->>'missing') !~ '^[0-9]+$' then
    raise exception 'Invalid quantities' using errcode='22023'; end if;
   total:=(line->>'quantity')::bigint; returned:=(report->>'returned')::bigint;
   damaged:=(report->>'damaged')::bigint; missing:=(report->>'missing')::bigint;
   if returned+damaged+missing<>total then raise exception 'Quantities must match manifest' using errcode='22023'; end if;
   has_problem:=has_problem or damaged>0 or missing>0;
  end loop;
  if not has_problem then raise exception 'No exception reported' using errcode='22023'; end if;
 end if;
 insert into public.rental_return_receipts(business_id,booking_id,job_id,employee_id,actor_user_id,request_id,outcome,manifest,item_report,resolution_note)
 values(p_business,b.id,p_job,e,auth.uid(),p_request,p_outcome,m,p_items,p_resolution_note) returning * into prior;
 return jsonb_build_object('receiptId',prior.id,'outcome',prior.outcome,'replayed',false);
end $$;

revoke all on function public.rental_return_context(uuid,uuid) from public,anon;
grant execute on function public.rental_return_context(uuid,uuid) to authenticated;
revoke all on function public.record_rental_return(uuid,uuid,uuid,text,text,jsonb,text) from public,anon;
grant execute on function public.record_rental_return(uuid,uuid,uuid,text,text,jsonb,text) to authenticated;
notify pgrst,'reload schema';
commit;
