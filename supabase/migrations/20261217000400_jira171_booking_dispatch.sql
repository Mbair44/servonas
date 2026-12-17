begin;
-- Every reactivation establishes a new boundary, including after emergency stop.
create function public.booking_notification_activation_boundary()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 if new.enabled and not old.enabled then new.activated_at:=clock_timestamp(); end if;
 return new;
end;$$;
revoke all on function public.booking_notification_activation_boundary() from public,anon,authenticated;
create trigger booking_notification_activation_boundary before update on public.booking_notification_control
 for each row execute function public.booking_notification_activation_boundary();

-- Assisted zero-total reservations can be confirmed inside the creation RPC.
-- Capture the actor and confirmation in that same transaction for new requests.
create function public.create_assisted_booking_with_confirmation_origin(
 p_business_id uuid,p_request_key uuid,p_items jsonb,p_details jsonb,p_bundle_id uuid,
 p_line_allocations jsonb,p_bundle_snapshot jsonb,p_selection_snapshot jsonb,
 p_package_price_cents integer,p_creation_mode text,p_mobile_quote jsonb,p_actor uuid)
returns table(booking_id uuid,booking_number bigint)
language plpgsql security definer set search_path=public,pg_temp as $$
declare existed boolean; created record;
begin
 if p_actor is null then raise exception 'Actor required' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_business_id::text||p_request_key::text,0));
 select exists(select 1 from bookings b where b.business_id=p_business_id and b.assisted_request_key=p_request_key) into existed;
 select * into created from create_assisted_unpaid_booking_v1(p_business_id,p_request_key,p_items,p_details,
  p_bundle_id,p_line_allocations,p_bundle_snapshot,p_selection_snapshot,p_package_price_cents,p_creation_mode,p_mobile_quote);
 if not existed and created.booking_id is not null and exists(
   select 1 from bookings b,booking_notification_control c where b.business_id=p_business_id and b.id=created.booking_id
    and b.created_at>=c.installed_at) then
  insert into booking_confirmation_origins(business_id,booking_id,source,actor_user_id)
   values(p_business_id,created.booking_id,'manual',p_actor) on conflict do nothing;
  perform record_booking_confirmation_event(p_business_id,created.booking_id,null);
 end if;
 return query select created.booking_id::uuid,created.booking_number::bigint;
end;$$;
revoke all on function public.create_assisted_booking_with_confirmation_origin(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.create_assisted_booking_with_confirmation_origin(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,text,jsonb,uuid) to service_role;

-- Per-workspace controls. The New Bookings value is used only when no employee
-- preference exists. Employee preferences remain authoritative for employees.
create table public.booking_notification_settings (
 business_id uuid not null references public.businesses(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 receive_new_booking_notifications boolean,
 manager_enabled boolean not null default false,
 privacy_mode boolean not null default false,
 primary key(business_id,user_id)
);
alter table public.booking_notification_settings enable row level security;
revoke all on public.booking_notification_settings from public,anon,authenticated;
grant select,insert,update,delete on public.booking_notification_settings to service_role;

-- Resolve tenant authority from current database records only. A missing,
-- disabled or pending account has no role. Ownership can exist without an
-- employee or membership row, while a null owner never grants authority.
create function public.booking_notification_workspace_role(p_business uuid,p_user uuid)
returns text language sql stable security definer set search_path=public,pg_temp as $$
 select case when b.owner_user_id=p_user then 'owner' else m.role end
 from businesses b
 join auth.users u on u.id=p_user and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 left join business_members m on m.business_id=b.id and m.user_id=p_user
 where b.id=p_business and not b.is_deleted
 and (b.owner_user_id=p_user or m.role in ('owner','admin','manager','staff'))
 and not exists(select 1 from employees e where e.business_id=b.id and e.auth_user_id=p_user and not e.is_active)
$$;
revoke all on function public.booking_notification_workspace_role(uuid,uuid) from public,anon,authenticated;
grant execute on function public.booking_notification_workspace_role(uuid,uuid) to service_role;

create function public.set_booking_notification_settings(p_business uuid,p_user uuid,p_receive boolean,p_privacy boolean,p_manager boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare actor_role text; target_role text; v_employee_id uuid;
begin
 if auth.uid() is null or p_user is null then
  raise exception 'Permission denied' using errcode='42501';
 end if;
 actor_role:=public.booking_notification_workspace_role(p_business,auth.uid());
 target_role:=public.booking_notification_workspace_role(p_business,p_user);
 -- IS NOT TRUE rejects both false and SQL NULL.
 if (actor_role in ('owner','admin','manager') and target_role is not null
     and (auth.uid()=p_user or actor_role in ('owner','admin'))) is not true then
  raise exception 'Permission denied' using errcode='42501';
 end if;
 -- Administrative eligibility is independent of personal preferences.
 if p_manager is not null and
    (actor_role in ('owner','admin') and target_role='manager') is not true then
  raise exception 'Permission denied' using errcode='42501';
 end if;
 select id into v_employee_id from employees where business_id=p_business and auth_user_id=p_user and is_active limit 1;
 insert into booking_notification_settings(business_id,user_id,receive_new_booking_notifications,privacy_mode,manager_enabled)
 values(p_business,p_user,case when v_employee_id is null then p_receive else null end,coalesce(p_privacy,false),coalesce(p_manager,false))
 on conflict(business_id,user_id) do update set
 receive_new_booking_notifications=case when v_employee_id is null then coalesce(p_receive,booking_notification_settings.receive_new_booking_notifications) else booking_notification_settings.receive_new_booking_notifications end,
 privacy_mode=coalesce(p_privacy,booking_notification_settings.privacy_mode),
 manager_enabled=coalesce(p_manager,booking_notification_settings.manager_enabled);
 if v_employee_id is not null and p_receive is not null then
  insert into employee_mobile_notification_preferences(business_id,employee_id,receive_new_booking_notifications,updated_by)
  values(p_business,v_employee_id,p_receive,auth.uid())
  on conflict(business_id,employee_id) do update set receive_new_booking_notifications=excluded.receive_new_booking_notifications,updated_at=now(),updated_by=auth.uid();
 end if;
end;$$;
revoke all on function public.set_booking_notification_settings(uuid,uuid,boolean,boolean,boolean) from public,anon;
grant execute on function public.set_booking_notification_settings(uuid,uuid,boolean,boolean,boolean) to authenticated;

create function public.get_booking_notification_settings(p_business uuid,p_user uuid)
returns table(receive_new_booking_notifications boolean,manager_enabled boolean,privacy_mode boolean)
language plpgsql security definer set search_path=public,pg_temp as $$
declare actor_role text; target_role text;
begin
 if auth.uid() is null or p_user is null then raise exception 'Permission denied' using errcode='42501'; end if;
 actor_role:=public.booking_notification_workspace_role(p_business,auth.uid());
 target_role:=public.booking_notification_workspace_role(p_business,p_user);
 if (actor_role in ('owner','admin','manager') and target_role is not null
     and (auth.uid()=p_user or actor_role in ('owner','admin'))) is not true then
  raise exception 'Permission denied' using errcode='42501';
 end if;
 return query select coalesce(ep.receive_new_booking_notifications,s.receive_new_booking_notifications,true),
  coalesce(s.manager_enabled,false),coalesce(s.privacy_mode,false)
 from (select 1) seed
 left join booking_notification_settings s on s.business_id=p_business and s.user_id=p_user
 left join employees e on e.business_id=p_business and e.auth_user_id=p_user and e.is_active
 left join employee_mobile_notification_preferences ep on ep.business_id=p_business and ep.employee_id=e.id;
end;$$;
revoke all on function public.get_booking_notification_settings(uuid,uuid) from public,anon;
grant execute on function public.get_booking_notification_settings(uuid,uuid) to authenticated;

-- Match workspace ownership and membership rules. Invitations have no membership
-- until accepted. Platform access and assigned collection rights are never used.
create function public.booking_recipient_policy(p_event uuid,p_user uuid)
returns table(eligible boolean,financial boolean,privacy boolean)
language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce((b.owner_user_id=p_user or m.role in ('owner','admin') or (m.role='manager' and coalesce(s.manager_enabled,false)))
   and coalesce(ep.receive_new_booking_notifications,s.receive_new_booking_notifications,true)
   and not (e.source='manual' and e.actor_user_id=p_user)
   and not exists(select 1 from employees inactive where inactive.business_id=b.id and inactive.auth_user_id=p_user and not inactive.is_active),false),
   coalesce(b.owner_user_id=p_user or m.role in ('owner','admin'),false),coalesce(s.privacy_mode,false)
 from booking_confirmation_events e join businesses b on b.id=e.business_id and not b.is_deleted
 join auth.users u on u.id=p_user and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 left join business_members m on m.business_id=b.id and m.user_id=p_user
 left join booking_notification_settings s on s.business_id=b.id and s.user_id=p_user
 left join employees emp on emp.business_id=b.id and emp.auth_user_id=p_user and emp.is_active
 left join employee_mobile_notification_preferences ep on ep.business_id=b.id and ep.employee_id=emp.id
 where e.id=p_event
$$;

create unique index booking_confirmation_events_tenant_key on public.booking_confirmation_events(business_id,id);
create table public.booking_push_deliveries (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 event_id uuid not null references public.booking_confirmation_events(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 installation_id text not null,
 registration_id uuid not null references public.mobile_device_registrations(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','processing','submitting','accepted','retryable','terminal','uncertain','confirmed')),
 attempts integer not null default 0 check(attempts>=0),
 receipt_attempts integer not null default 0 check(receipt_attempts>=0),
 lease_owner text, lease_expires_at timestamptz, submission_token uuid,
 registration_updated_at timestamptz, ticket_id text, outcome text,
 next_attempt_at timestamptz not null default now(), created_at timestamptz not null default now(),
 unique(event_id,installation_id),
 foreign key(business_id,event_id) references public.booking_confirmation_events(business_id,id) on delete cascade,
 foreign key(business_id,registration_id) references public.mobile_device_registrations(business_id,id) on delete cascade
);
create index booking_push_due on public.booking_push_deliveries(next_attempt_at,id)
 where status in ('pending','retryable','processing','accepted','submitting');
alter table public.booking_push_deliveries enable row level security;
revoke all on public.booking_push_deliveries from public,anon,authenticated;
grant select,insert,update,delete on public.booking_push_deliveries to service_role;

create function public.expand_booking_push(p_limit integer)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare ev record; n integer:=0;
begin
 if p_limit not between 1 and 100 then raise exception 'Invalid limit'; end if;
 if not exists(select 1 from booking_notification_control where enabled and activated_at is not null) then return 0; end if;
 for ev in select e.id,e.business_id from booking_confirmation_events e,booking_notification_control c
 where c.enabled and e.state='pending' and e.confirmed_at>=c.activated_at
 order by e.confirmed_at,e.id limit p_limit for update of e skip locked loop
  insert into booking_push_deliveries(business_id,event_id,user_id,installation_id,registration_id)
  select ev.business_id,ev.id,d.user_id,d.installation_id,d.id
  from mobile_device_registrations d
  cross join lateral booking_recipient_policy(ev.id,d.user_id) p
  where d.business_id=ev.business_id and d.is_active and d.installation_id is not null
   and not exists(select 1 from mobile_device_registrations newer where newer.business_id=d.business_id
     and newer.installation_id=d.installation_id and newer.is_active
     and (newer.updated_at,newer.id)>(d.updated_at,d.id))
   and d.expo_push_token ~ '^(Expo|Exponent)PushToken\[[^]]+\]$' and p.eligible
  on conflict(event_id,installation_id) do nothing;
  update booking_confirmation_events set state='complete',processed_at=now() where id=ev.id;
  n:=n+1;
 end loop;
 return n;
end;$$;

create function public.claim_booking_push(p_limit integer,p_owner text,p_receipts boolean default false)
returns setof public.booking_push_deliveries language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_limit not between 1 and 100 then raise exception 'Invalid limit'; end if;
 -- A submission may have reached Expo. Never reclaim it for sending.
 update booking_push_deliveries set status='uncertain',outcome='submission_lease_expired',lease_owner=null,lease_expires_at=null
 where status='submitting' and lease_expires_at<=now();
 if not p_receipts and not exists(select 1 from booking_notification_control where enabled and activated_at is not null) then return; end if;
 return query with picked as (
  select d.id from booking_push_deliveries d join booking_confirmation_events e on e.id=d.event_id
  cross join booking_notification_control c
  where e.state='complete' and (p_receipts or (c.enabled and e.confirmed_at>=c.activated_at))
   and d.next_attempt_at<=now()
   and ((p_receipts and d.status='accepted') or
    (not p_receipts and (d.status in ('pending','retryable') or (d.status='processing' and d.lease_expires_at<=now()))))
   and (d.lease_expires_at is null or d.lease_expires_at<=now())
  order by d.next_attempt_at,d.id limit p_limit for update of d skip locked
 ) update booking_push_deliveries d set
  status=case when p_receipts then 'accepted' else 'processing' end,
  lease_owner=p_owner,lease_expires_at=now()+interval '2 minutes',
  receipt_attempts=d.receipt_attempts+case when p_receipts then 1 else 0 end
 from picked where d.id=picked.id returning d.*;
end;$$;

-- Recheck control, tenant, current registration and current permissions in the
-- same transaction that marks the external submission as started.
create function public.begin_booking_push(p_id uuid,p_owner text,p_token uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare d booking_push_deliveries; r mobile_device_registrations; e booking_confirmation_events; p record;
begin
 select * into d from booking_push_deliveries where id=p_id and status='processing' and lease_owner=p_owner and lease_expires_at>now() for update;
 if not found then return null; end if;
 select * into e from booking_confirmation_events where id=d.event_id and business_id=d.business_id and state='complete';
 select * into r from mobile_device_registrations where business_id=d.business_id
  and user_id=d.user_id and installation_id=d.installation_id and is_active
  and not exists(select 1 from mobile_device_registrations newer
   where newer.business_id=d.business_id and newer.installation_id=d.installation_id and newer.is_active
    and (newer.updated_at,newer.id)>(mobile_device_registrations.updated_at,mobile_device_registrations.id));
 select * into p from booking_recipient_policy(d.event_id,d.user_id);
 if e.id is null or r.id is null or not coalesce(p.eligible,false)
 or not exists(select 1 from booking_notification_control where enabled and activated_at<=e.confirmed_at)
 or r.expo_push_token !~ '^(Expo|Exponent)PushToken\[[^]]+\]$' then
  update booking_push_deliveries set status='terminal',outcome='authorization_or_registration_unavailable',lease_owner=null,lease_expires_at=null where id=d.id;
  return null;
 end if;
 update booking_push_deliveries set status='submitting',submission_token=p_token,
  registration_id=r.id,registration_updated_at=r.updated_at,lease_expires_at=now()+interval '2 minutes' where id=d.id;
 return jsonb_build_object('token',r.expo_push_token,'snapshot',e.snapshot,'financial',p.financial,'privacy',p.privacy,
  'businessId',e.business_id,'bookingId',e.booking_id,'serviceJobId',e.service_job_id,'registrationId',r.id,'registrationUpdatedAt',r.updated_at);
end;$$;

create function public.finish_booking_push(p_id uuid,p_owner text,p_token uuid,p_status text,p_outcome text,p_ticket text,p_next timestamptz)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_status not in ('accepted','retryable','terminal','uncertain') then raise exception 'Invalid status'; end if;
 update booking_push_deliveries set status=case when p_status='retryable' and attempts>=4 then 'terminal' else p_status end,
 attempts=attempts+1,outcome=p_outcome,ticket_id=p_ticket,next_attempt_at=coalesce(p_next,now()),
 lease_owner=null,lease_expires_at=null
 where id=p_id and status='submitting' and lease_owner=p_owner and submission_token=p_token;
 return found;
end;$$;

create function public.finish_booking_receipt(p_id uuid,p_owner text,p_status text,p_reason text,p_next timestamptz)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare d booking_push_deliveries;
begin
 if p_status not in ('confirmed','terminal','accepted') then raise exception 'Invalid status'; end if;
 select * into d from booking_push_deliveries where id=p_id and status='accepted' and lease_owner=p_owner for update;
 if not found then return false; end if;
 if p_reason='invalid_device' then
  update mobile_device_registrations set is_active=false,deactivated_at=now(),updated_at=now()
  where id=d.registration_id and business_id=d.business_id and user_id=d.user_id
   and installation_id=d.installation_id and updated_at=d.registration_updated_at;
 end if;
 update booking_push_deliveries set status=case when p_status='accepted' and receipt_attempts>=6 then 'uncertain' else p_status end,
 outcome=p_reason,next_attempt_at=coalesce(p_next,now()),lease_owner=null,lease_expires_at=null where id=d.id;
 return true;
end;$$;

revoke all on function public.booking_recipient_policy(uuid,uuid),public.expand_booking_push(integer),
 public.claim_booking_push(integer,text,boolean),public.begin_booking_push(uuid,text,uuid),
 public.finish_booking_push(uuid,text,uuid,text,text,text,timestamptz),public.finish_booking_receipt(uuid,text,text,text,timestamptz)
 from public,anon,authenticated;
grant execute on function public.booking_recipient_policy(uuid,uuid),public.expand_booking_push(integer),
 public.claim_booking_push(integer,text,boolean),public.begin_booking_push(uuid,text,uuid),
 public.finish_booking_push(uuid,text,uuid,text,text,text,timestamptz),public.finish_booking_receipt(uuid,text,text,text,timestamptz)
 to service_role;
commit;
