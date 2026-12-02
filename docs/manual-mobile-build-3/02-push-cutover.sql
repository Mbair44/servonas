BEGIN;
-- A physical installation may receive a replacement Expo token.  Keep one
-- active registration per installation without collapsing a user's other
-- phones/tablets.  Older clients omit this optional identifier and retain the
-- original registration behavior.
alter table public.mobile_device_registrations add column if not exists installation_id text;
create unique index if not exists mobile_device_registrations_installation_unique
 on public.mobile_device_registrations(business_id,user_id,installation_id)
 where installation_id is not null and is_active;

alter table public.inbound_message_push_outbox add column if not exists submission_started_at timestamptz;
alter table public.inbound_message_push_outbox add column if not exists submission_token uuid;

create or replace function public.register_mobile_device(p_business_id uuid,p_expo_push_token text,p_installation_id text)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid; v_installation_id text:=nullif(btrim(p_installation_id),'');
begin
 if auth.uid() is null or not public.is_business_member(p_business_id) then raise exception 'Permission denied' using errcode='42501'; end if;
 if exists(select 1 from public.mobile_device_registrations where expo_push_token=p_expo_push_token and user_id<>auth.uid()) then raise exception 'Device token belongs to another account' using errcode='42501'; end if;
 if v_installation_id is not null then
  update public.mobile_device_registrations set is_active=false,deactivated_at=now(),updated_at=now()
   where business_id=p_business_id and user_id=auth.uid() and installation_id=v_installation_id and expo_push_token<>p_expo_push_token and is_active;
 end if;
 insert into public.mobile_device_registrations(business_id,user_id,expo_push_token,installation_id,is_active,updated_at,deactivated_at)
 values(p_business_id,auth.uid(),p_expo_push_token,v_installation_id,true,now(),null)
 on conflict(business_id,user_id,expo_push_token) do update set installation_id=coalesce(excluded.installation_id,mobile_device_registrations.installation_id),is_active=true,updated_at=now(),deactivated_at=null
 returning id into v_id;
 return v_id;
end;$$;
revoke all on function public.register_mobile_device(uuid,text,text) from public, anon, authenticated;
grant execute on function public.register_mobile_device(uuid,text,text) to authenticated;

-- A submission is recorded before calling Expo.  If the process dies after
-- that point, the row is made uncertain rather than resent: Expo has no
-- idempotency key, so a retry could duplicate a notification already accepted.
create or replace function public.begin_inbound_message_push_submission(p_id uuid,p_lease_owner text,p_submission_token uuid)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update public.inbound_message_push_outbox
 set submission_started_at=now(),submission_token=p_submission_token,updated_at=now()
 where id=p_id and status='processing' and lease_owner=p_lease_owner and lease_expires_at>now() and submission_started_at is null;
 return found;
end;$$;
revoke all on function public.begin_inbound_message_push_submission(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.begin_inbound_message_push_submission(uuid,text,uuid) to service_role;

create or replace function public.complete_inbound_message_push_submission(p_id uuid,p_lease_owner text,p_submission_token uuid,p_status text,p_extra jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_status not in ('delivered','retryable_failure','terminal_failure','uncertain') then raise exception 'Invalid completion status' using errcode='22023'; end if;
 update public.inbound_message_push_outbox
 set status=p_status,lease_owner=null,lease_expires_at=null,updated_at=now(),
     retry_count=coalesce((p_extra->>'retry_count')::integer,retry_count),
     next_attempt_at=coalesce((p_extra->>'next_attempt_at')::timestamptz,next_attempt_at),
     delivered_at=case when p_status='delivered' then now() else delivered_at end,
     provider_outcome=coalesce(p_extra->'provider_outcome',provider_outcome)
 where id=p_id and status='processing' and lease_owner=p_lease_owner and submission_token=p_submission_token;
 return found;
end;$$;
revoke all on function public.complete_inbound_message_push_submission(uuid,text,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.complete_inbound_message_push_submission(uuid,text,uuid,text,jsonb) to service_role;

create or replace function public.quarantine_expired_inbound_message_push_submissions()
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare v_count integer;
begin
 update public.inbound_message_push_outbox
 set status='uncertain',lease_owner=null,lease_expires_at=null,updated_at=now(),provider_outcome=jsonb_build_object('reason','expired_submission_outcome_uncertain')
 where status='processing' and submission_started_at is not null and lease_expires_at<now();
 get diagnostics v_count=row_count; return v_count;
end;$$;
revoke all on function public.quarantine_expired_inbound_message_push_submissions() from public, anon, authenticated;
grant execute on function public.quarantine_expired_inbound_message_push_submissions() to service_role;

create or replace function public.claim_inbound_message_push_outbox(p_limit integer,p_lease_owner text)
returns setof public.inbound_message_push_outbox language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_limit<1 or p_limit>100 or length(trim(p_lease_owner))<8 then raise exception 'Invalid claim request' using errcode='22023'; end if;
 return query with candidates as (
  select id from public.inbound_message_push_outbox
  where (status in ('pending','retryable_failure') and next_attempt_at<=now())
     or (status='processing' and submission_started_at is null and lease_expires_at<now())
  order by next_attempt_at,created_at for update skip locked limit p_limit
 ) update public.inbound_message_push_outbox o
 set status='processing',lease_owner=p_lease_owner,lease_expires_at=now()+interval '10 minutes',submission_started_at=null,submission_token=null,updated_at=now()
 from candidates where o.id=candidates.id returning o.*;
end;$$;
REVOKE ALL ON FUNCTION public.claim_inbound_message_push_outbox(integer,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_inbound_message_push_outbox(integer,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
