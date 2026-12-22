-- Additive mobile assignment guard. Existing web RPC signatures are unchanged.
begin;
create table public.mobile_assignment_requests (
  business_id uuid not null,
  actor_id uuid not null,
  request_id uuid not null,
  payload jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (business_id,actor_id,request_id)
);
alter table public.mobile_assignment_requests enable row level security;
revoke all on public.mobile_assignment_requests from public,anon,authenticated;

create function public.set_mobile_technician_assignment_v1(
  p_business_id uuid,p_job_id uuid,p_target text,p_technician_id uuid,
  p_expected_primary_id uuid,p_request_id uuid
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_actor uuid:=auth.uid(); v_job public.jobs%rowtype;
  v_op public.rental_operations%rowtype; v_current uuid; v_assignment uuid;
  v_payload jsonb; v_saved public.mobile_assignment_requests%rowtype;
  v_ids uuid[]; v_result jsonb; v_entitlement record;
begin
  if v_actor is null or p_request_id is null or p_target is null
    or p_target not in ('job','delivery','pickup')
    or not public.has_business_role(p_business_id,array['owner','admin','manager'])
    or not exists(select 1 from public.businesses where id=p_business_id and not is_deleted)
    or exists(select 1 from public.employees where business_id=p_business_id and auth_user_id=v_actor
      and (is_active is not true or employment_status in ('inactive','terminated') or termination_date is not null)) then
    raise exception 'Assignment denied' using errcode='42501';
  end if;
  -- Match the mobile and web job_management entitlement gate. Select the same
  -- current record as getCurrentEntitlement, then evaluate its effective dates.
  select entitlement_key,status,starts_at,ends_at,grace_period_ends_at into v_entitlement
    from public.business_entitlements where business_id=p_business_id
    order by (status in ('scheduled','active','grace_period')) desc,starts_at desc,created_at desc limit 1;
  if not found or v_entitlement.entitlement_key not in ('pilot','starter','growth','scale')
    or v_entitlement.status not in ('scheduled','active','grace_period')
    or v_entitlement.starts_at is null or v_entitlement.starts_at>now()
    or (v_entitlement.ends_at is not null and v_entitlement.ends_at<=now()
      and (v_entitlement.grace_period_ends_at is null or v_entitlement.grace_period_ends_at<=now())) then
    raise exception 'Job management unavailable' using errcode='42501';
  end if;
  select * into v_job from public.jobs where id=p_job_id and business_id=p_business_id and not is_deleted for update;
  if not found then raise exception 'Job unavailable' using errcode='42501'; end if;
  v_payload:=jsonb_build_object('job',p_job_id,'target',p_target,'technician',p_technician_id,'expected',p_expected_primary_id);
  -- The unique key serializes simultaneous requests even across different jobs.
  insert into public.mobile_assignment_requests(business_id,actor_id,request_id,payload,result)
    values(p_business_id,v_actor,p_request_id,v_payload,'{}'::jsonb) on conflict do nothing;
  if not found then
    select * into strict v_saved from public.mobile_assignment_requests
      where business_id=p_business_id and actor_id=v_actor and request_id=p_request_id;
    if v_saved.payload is distinct from v_payload then
      raise exception 'Request ID reused with different assignment' using errcode='23505';
    end if;
    return v_saved.result||jsonb_build_object('replayed',true);
  end if;
  if v_job.status in ('completed','canceled','cancelled','declined','expired','refunded') then
    raise exception 'Job is closed' using errcode='55000';
  end if;
  if p_technician_id is not null and (
    not public.is_assignable_technician_v1(p_business_id,p_technician_id)
    or exists(select 1 from public.technician_profiles where business_id=p_business_id
      and id=p_technician_id and technician_status='off_duty')
  ) then
    raise exception 'Technician cannot be assigned' using errcode='42501';
  end if;
  if p_target='job' then
    -- Lock operations in a deterministic order before checking inherited work.
    perform id from public.rental_operations where business_id=p_business_id and job_id=p_job_id order by id for update;
    if exists(select 1 from public.rental_operations where business_id=p_business_id and job_id=p_job_id and status in ('completed','canceled')) then
      raise exception 'Operation is closed' using errcode='55000';
    end if;
    select technician_id into v_current from public.job_assignments
      where business_id=p_business_id and job_id=p_job_id and is_active and assignment_role='primary';
  else
    select * into v_op from public.rental_operations
      where business_id=p_business_id and job_id=p_job_id and operation_type=p_target for update;
    if not found or v_op.status in ('completed','canceled') then raise exception 'Operation unavailable' using errcode='55000'; end if;
    select id,technician_id into v_assignment,v_current from public.rental_operation_assignments
      where business_id=p_business_id and operation_id=v_op.id and is_active and assignment_role='primary';
  end if;
  -- Enforce the same configured overlap policy for direct RPC callers.
  -- Job windows include arrival bounds. Explicit operation overrides are not
  -- inherited from a job assignment. Cross-job concurrent writers can still
  -- race, as in the canonical web workflow.
  if p_technician_id is not null and v_current is distinct from p_technician_id
    and coalesce((select enforce_technician_schedule_conflicts from public.business_routing_policies
      where business_id=p_business_id),true) then
    if exists(
      with candidate as (
        select least(v_job.starts_at,v_job.arrival_window_start) as starts_at,
          greatest(v_job.ends_at,v_job.arrival_window_end) as ends_at
        where p_target='job' and v_job.starts_at is not null and v_job.ends_at is not null
        union all
        select o.starts_at,o.ends_at from public.rental_operations o
        where o.business_id=p_business_id and o.job_id=p_job_id
          and ((p_target<>'job' and o.id=v_op.id) or
            (p_target='job' and not exists(select 1 from public.rental_operation_assignments a
              where a.business_id=p_business_id and a.operation_id=o.id and a.is_active
                and a.assignment_role='primary' and a.assignment_source='explicit')))
      )
      select 1 from candidate c where c.starts_at is not null and c.ends_at>c.starts_at
        and (
          exists(select 1 from public.job_assignments a join public.jobs j
            on j.id=a.job_id and j.business_id=a.business_id
            where a.business_id=p_business_id and a.technician_id=p_technician_id and a.is_active
              and j.id<>p_job_id and not j.is_deleted and j.status not in ('canceled','declined')
              and j.starts_at is not null and j.ends_at is not null
              and least(j.starts_at,j.arrival_window_start)<c.ends_at
              and greatest(j.ends_at,j.arrival_window_end)>c.starts_at)
          or exists(select 1 from public.rental_operation_assignments a join public.rental_operations o
            on o.id=a.operation_id and o.business_id=a.business_id
            where a.business_id=p_business_id and a.technician_id=p_technician_id and a.is_active
              and o.status not in ('completed','canceled')
              and ((p_target='job' and o.job_id is distinct from p_job_id) or (p_target<>'job' and o.id<>v_op.id))
              and o.starts_at<c.ends_at and o.ends_at>c.starts_at)
        )
    ) then
      raise exception 'Technician has an overlapping assignment' using errcode='23P01';
    end if;
  end if;
  if v_current is distinct from p_expected_primary_id then
    raise exception 'Assignment changed; refresh and review' using errcode='40001';
  end if;
  if v_current is distinct from p_technician_id then
    if p_target='job' then
      if exists(select 1 from public.job_assignments where business_id=p_business_id and job_id=p_job_id and is_active and assignment_role='observer') then
        raise exception 'Review observer assignments in the web app first' using errcode='55000';
      end if;
      if p_technician_id is null and exists(select 1 from public.job_assignments where business_id=p_business_id and job_id=p_job_id and is_active and assignment_role='helper') then
        raise exception 'Remove job helpers before unassigning primary' using errcode='55000';
      end if;
      select array_prepend(p_technician_id,coalesce(array_agg(technician_id order by assigned_at,id) filter (where technician_id<>p_technician_id),array[]::uuid[]))
        into v_ids from public.job_assignments where business_id=p_business_id and job_id=p_job_id and is_active and assignment_role='helper';
      if p_technician_id is null then v_ids:=array[]::uuid[]; end if;
      perform public.set_job_technicians_with_rental_sync_v1(p_job_id,v_ids,p_request_id);
      -- Match the existing job notification service's two stub records atomically.
      if p_technician_id is not null then
        insert into public.job_communication_events(job_id,channel,template_key,status)
          values(p_job_id,'email','technician_assigned','stubbed'),(p_job_id,'sms','technician_assigned','stubbed');
      end if;
    elsif p_technician_id is not null then
      perform public.set_rental_operation_assignment_v1(v_op.id,p_technician_id,'primary',p_request_id);
    elsif v_assignment is not null then
      perform public.remove_rental_operation_assignment_v1(v_assignment,p_request_id);
    end if;
  end if;
  v_result:=jsonb_build_object('replayed',false,'changed',v_current is distinct from p_technician_id);
  update public.mobile_assignment_requests set result=v_result
    where business_id=p_business_id and actor_id=v_actor and request_id=p_request_id;
  return v_result;
end $$;
revoke all on function public.set_mobile_technician_assignment_v1(uuid,uuid,text,uuid,uuid,uuid) from public,anon;
grant execute on function public.set_mobile_technician_assignment_v1(uuid,uuid,text,uuid,uuid,uuid) to authenticated;
commit;
