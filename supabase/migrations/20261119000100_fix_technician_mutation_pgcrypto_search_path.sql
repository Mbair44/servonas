-- PR 7A compatibility repair.
-- Supabase commonly installs pgcrypto in the `extensions` schema. The v2
-- mutation functions are SECURITY DEFINER and intentionally use a pinned
-- search path, so include that trusted schema for digest/gen_random_uuid.
-- This is forward-only and preserves the existing authorization and replay
-- semantics; it does not touch jobs, notes, billing, or notifications.
begin;

create or replace function public.transition_assigned_job_status_v2(p_job_id uuid,p_status text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,extensions as $$
declare v_job public.jobs%rowtype; v_fingerprint text; v_existing public.job_mutation_requests%rowtype; v_allowed boolean; v_outcome jsonb;
begin
 if auth.uid() is null or p_request_id is null then raise exception 'Authentication and request ID are required' using errcode='insufficient_privilege'; end if;
 select * into v_job from public.jobs where id=p_job_id and is_deleted=false for update;
 if v_job.id is null or not public.is_active_primary_job_technician(v_job.business_id,v_job.id) then raise exception 'Assigned primary job not found' using errcode='insufficient_privilege'; end if;
 v_fingerprint:=encode(digest(jsonb_build_object('status',p_status)::text,'sha256'),'hex');
 select * into v_existing from public.job_mutation_requests where actor_user_id=auth.uid() and business_id=v_job.business_id and job_id=v_job.id and operation='technician_status_transition' and request_id=p_request_id for update;
 if found then
   if v_existing.request_fingerprint<>v_fingerprint then raise exception 'Request ID was reused with different input' using errcode='unique_violation'; end if;
   return v_existing.outcome;
 end if;
 v_allowed:=case v_job.status when 'dispatched' then p_status='en_route' when 'en_route' then p_status='arrived' when 'arrived' then p_status='in_progress' when 'in_progress' then p_status='completed' else false end;
 if not v_allowed then raise exception 'Invalid job status transition: % to %',v_job.status,p_status using errcode='check_violation'; end if;
 perform set_config('servonas.assignment_sync','on',true);
 update public.jobs set status=p_status,actual_arrival_at=case when p_status='arrived' then now() else actual_arrival_at end,work_started_at=case when p_status='in_progress' then now() else work_started_at end,work_completed_at=case when p_status='completed' then now() else work_completed_at end,updated_by=auth.uid() where id=v_job.id and business_id=v_job.business_id;
 update public.technician_profiles set technician_status=case when p_status='en_route' then 'en_route' when p_status in ('arrived','in_progress') then 'on_site' when p_status='completed' then 'available' else technician_status end where id=v_job.assigned_technician_id and business_id=v_job.business_id and technician_status<>'off_duty';
 perform set_config('servonas.assignment_sync','off',true);
 v_outcome:=jsonb_build_object('status',p_status,'job_id',v_job.id,'replayed',false);
 insert into public.job_mutation_requests(business_id,job_id,actor_user_id,operation,request_id,request_fingerprint,outcome) values(v_job.business_id,v_job.id,auth.uid(),'technician_status_transition',p_request_id,v_fingerprint,v_outcome);
 return v_outcome;
end $$;

create or replace function public.append_assigned_job_note_v2(p_job_id uuid,p_note text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public,extensions as $$
declare v_job public.jobs%rowtype; v_fingerprint text; v_existing public.job_mutation_requests%rowtype; v_note_id uuid; v_name text; v_outcome jsonb;
begin
 if auth.uid() is null or p_request_id is null then raise exception 'Authentication and request ID are required' using errcode='insufficient_privilege'; end if;
 if length(trim(coalesce(p_note,'')))<1 or length(p_note)>4000 then raise exception 'Note must contain between 1 and 4000 characters' using errcode='check_violation'; end if;
 select * into v_job from public.jobs where id=p_job_id and is_deleted=false for update;
 if v_job.id is null or not public.is_active_assigned_job_technician(v_job.business_id,v_job.id) then raise exception 'Assigned job not found' using errcode='insufficient_privilege'; end if;
 v_fingerprint:=encode(digest(jsonb_build_object('body',trim(p_note))::text,'sha256'),'hex');
 select * into v_existing from public.job_mutation_requests where actor_user_id=auth.uid() and business_id=v_job.business_id and job_id=v_job.id and operation='technician_note' and request_id=p_request_id for update;
 if found then if v_existing.request_fingerprint<>v_fingerprint then raise exception 'Request ID was reused with different input' using errcode='unique_violation'; end if; return v_existing.outcome; end if;
 v_name:=public.timeline_actor_name(auth.uid());
 insert into public.job_notes(business_id,job_id,body,note_type,author_id,author_name) values(v_job.business_id,v_job.id,trim(p_note),'technician',auth.uid(),v_name) returning id into v_note_id;
 update public.jobs set internal_notes=concat_ws(E'\n\n',nullif(internal_notes,''),'['||v_name||'] '||trim(p_note)),updated_by=auth.uid() where id=v_job.id and business_id=v_job.business_id;
 v_outcome:=jsonb_build_object('note_id',v_note_id,'job_id',v_job.id,'replayed',false);
 insert into public.job_mutation_requests(business_id,job_id,actor_user_id,operation,request_id,request_fingerprint,outcome) values(v_job.business_id,v_job.id,auth.uid(),'technician_note',p_request_id,v_fingerprint,v_outcome);
 return v_outcome;
end $$;

-- The two-argument legacy wrappers remain authorization-safe. Include the
-- extensions schema because they generate their server-side request UUIDs.
create or replace function public.transition_assigned_job_status(p_job_id uuid,p_status text)
returns text language plpgsql security definer set search_path=public,extensions as $$
declare v jsonb;
begin v:=public.transition_assigned_job_status_v2(p_job_id,p_status,gen_random_uuid()); return v->>'status'; end $$;

create or replace function public.append_assigned_job_note(p_job_id uuid,p_note text)
returns void language plpgsql security definer set search_path=public,extensions as $$
begin perform public.append_assigned_job_note_v2(p_job_id,p_note,gen_random_uuid()); end $$;

revoke all on function public.transition_assigned_job_status_v2(uuid,text,uuid),public.append_assigned_job_note_v2(uuid,text,uuid) from public;
grant execute on function public.transition_assigned_job_status_v2(uuid,text,uuid),public.append_assigned_job_note_v2(uuid,text,uuid) to authenticated;
revoke all on function public.transition_assigned_job_status(uuid,text),public.append_assigned_job_note(uuid,text) from public;
grant execute on function public.transition_assigned_job_status(uuid,text),public.append_assigned_job_note(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
