begin;

-- A customer-facing offer is separate from a confirmed job. Only possession of
-- the unguessable link permits the customer to accept or decline it.
create table public.booking_appointment_offers (
 business_id uuid not null references public.businesses(id),
 job_id uuid primary key,
 token_hash text not null unique check(token_hash ~ '^[0-9a-f]{64}$'),
 channel text not null check(channel in ('missed_call_recovery','assistant')),
 starts_at timestamptz not null,
 ends_at timestamptz not null check(ends_at>starts_at),
 expires_at timestamptz not null default (now()+interval '48 hours'),
 accepted_at timestamptz,
 declined_at timestamptz,
 created_at timestamptz not null default now(),
 foreign key(business_id,job_id) references public.jobs(business_id,id) on delete cascade,
 check(accepted_at is null or declined_at is null)
);
alter table public.booking_appointment_offers enable row level security;
revoke all on public.booking_appointment_offers from public,anon,authenticated;
grant select,insert,update,delete on public.booking_appointment_offers to service_role;

create function public.create_booking_appointment_offer(
 p_business uuid,p_request uuid,p_source text,p_actor uuid,p_channel text,p_payload jsonb,p_hash text)
returns table(job_id uuid,job_number bigint,offer_state text)
language plpgsql security definer set search_path=public,pg_temp as $$
declare j uuid; duplicate boolean; entry public.jobs; offer public.booking_appointment_offers; origin public.booking_confirmation_origins;
begin
 if p_channel is null or p_source is null or p_channel not in ('missed_call_recovery','assistant') or
    p_source not in ('customer','manual') or
    (p_source='manual') is distinct from (p_actor is not null) then
  raise exception 'Invalid appointment offer' using errcode='22023';
 end if;
 entry:=jsonb_populate_record(null::public.jobs,p_payload);
 if entry.starts_at is null or entry.ends_at is null or entry.ends_at<=entry.starts_at or entry.customer_id is null then
  raise exception 'Invalid appointment window' using errcode='22023';
 end if;
 if p_source='customer' then
  select x.job_id,x.duplicate into j,duplicate from public.create_public_service_job_with_confirmation_origin(
   p_business,p_request,p_payload||'{"status":"pending"}'::jsonb) x;
 else
  select x.job_id,x.duplicate into j,duplicate from public.create_service_job_with_confirmation_origin(
   p_business,p_actor,p_request,
   '{"subtotal":0,"tax_amount":0,"discount_amount":0,"is_return_visit":false}'::jsonb||p_payload||'{"status":"pending"}'::jsonb) x;
 end if;
 select * into origin from public.booking_confirmation_origins o where o.business_id=p_business and o.service_job_id=j;
 if not found or origin.source<>p_source or origin.actor_user_id is distinct from p_actor then
  raise exception 'Appointment origin mismatch' using errcode='23505';
 end if;
 if duplicate then
  select * into offer from public.booking_appointment_offers o where o.business_id=p_business and o.job_id=j;
  if not found or offer.channel<>p_channel or offer.token_hash<>p_hash or
   not exists(select 1 from public.jobs x where x.business_id=p_business and x.id=j
     and x.customer_id=entry.customer_id and x.starts_at=entry.starts_at and x.ends_at=entry.ends_at) then
   raise exception 'Appointment request mismatch' using errcode='23505';
  end if;
 else
  update public.jobs set booking_source=p_channel where business_id=p_business and id=j;
  if nullif(p_payload->>'technician_id','') is not null then
   perform public.set_job_primary_technician(j,(p_payload->>'technician_id')::uuid);
  end if;
  insert into public.booking_appointment_offers(business_id,job_id,token_hash,channel,starts_at,ends_at)
   values(p_business,j,p_hash,p_channel,entry.starts_at,entry.ends_at) returning * into offer;
 end if;
 return query select j,x.job_number::bigint,case when offer.declined_at is not null then 'declined'
  when offer.expires_at<=now() then 'expired' when offer.accepted_at is not null then 'accepted' else 'proposed' end
 from public.jobs x where x.business_id=p_business and x.id=j;
end;$$;

-- Required deposits on linked invoices and pending payment bookings block
-- confirmation. Ordinary unpaid service jobs can use the existing invoice-later
-- policy when no deposit is required.
create function public.booking_appointment_payment_pending(p_business uuid,p_job uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from public.invoices i where i.business_id=p_business and i.job_id=p_job
  and not i.is_deleted and i.status not in ('void','refunded') and coalesce(i.deposit_required_cents,0)>coalesce(i.amount_paid_cents,0))
 or exists(select 1 from public.bookings b where b.business_id=p_business and b.job_id=p_job
  and b.status='pending_payment')
$$;

-- Recheck the actual window at acceptance, including business hours,
-- blackouts, notice and competing jobs. Serialize offers for a business.
create function public.booking_appointment_window_available(p_business uuid,p_job uuid,p_start timestamptz,p_end timestamptz)
returns boolean language plpgsql stable security definer set search_path=public,pg_temp as $$
declare s public.booking_settings; local_start timestamp; local_end timestamp;
begin
 select * into s from public.booking_settings where business_id=p_business;
 if not found or p_start<=now() or p_end<=p_start or
   p_start<now()+make_interval(hours=>s.minimum_notice_hours) or
   p_start>now()+make_interval(days=>s.maximum_days_ahead) then return false; end if;
 local_start:=p_start at time zone s.timezone; local_end:=p_end at time zone s.timezone;
 if local_start::date<>local_end::date then return false; end if;
 if not exists(select 1 from public.booking_availability a where a.business_id=p_business and a.active
   and a.weekday=extract(dow from local_start)::integer and a.start_time<=local_start::time and a.end_time>=local_end::time)
  or exists(select 1 from public.booking_blackouts b where b.business_id=p_business and b.starts_at<p_end and b.ends_at>p_start)
  or exists(select 1 from public.jobs j where j.business_id=p_business and j.id<>p_job and not j.is_deleted
   and j.status not in ('canceled','declined','draft')
   and not exists(select 1 from public.booking_appointment_offers o where o.job_id=j.id and o.accepted_at is null)
   and j.starts_at<p_end+make_interval(mins=>coalesce(s.buffer_minutes,0))
   and j.ends_at>p_start-make_interval(mins=>coalesce(s.buffer_minutes,0)))
  or (s.daily_appointment_limit is not null and (select count(*) from public.jobs j
   where j.business_id=p_business and j.id<>p_job and not j.is_deleted
    and j.status not in ('canceled','declined','draft')
    and not exists(select 1 from public.booking_appointment_offers o where o.job_id=j.id and o.accepted_at is null)
    and (j.starts_at at time zone s.timezone)::date=local_start::date)>=s.daily_appointment_limit)
 then return false; end if;
 return true;
end;$$;

-- Existing office confirmation remains available after acceptance and required
-- payment. Other job workflows retain their previous behavior.
create or replace function public.confirm_registered_service_job(p_business uuid,p_job uuid,p_actor uuid,p_expected text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare previous_actor text; offer public.booking_appointment_offers;
begin
 select * into offer from public.booking_appointment_offers where business_id=p_business and job_id=p_job for update;
 if found then
  perform pg_advisory_xact_lock(hashtextextended(p_business::text,173));
  if offer.accepted_at is null or offer.declined_at is not null or
    not exists(select 1 from public.jobs j where j.business_id=p_business and j.id=p_job
      and j.starts_at=offer.starts_at and j.ends_at=offer.ends_at) or
    public.booking_appointment_payment_pending(p_business,p_job) or
    not public.booking_appointment_window_available(p_business,p_job,offer.starts_at,offer.ends_at) then
   raise exception 'Appointment acceptance or payment is outstanding' using errcode='55000';
  end if;
 end if;
 previous_actor:=current_setting('request.jwt.claim.sub',true);
 perform set_config('request.jwt.claim.sub',coalesce(p_actor::text,''),true);
 update public.jobs set status='confirmed',updated_by=p_actor
 where business_id=p_business and id=p_job and not is_deleted and status=p_expected;
 if not found then
  perform set_config('request.jwt.claim.sub',coalesce(previous_actor,''),true); return false;
 end if;
 if offer.channel='missed_call_recovery' then
  update public.missed_call_recovery_leads set lead_status='booked',conversation_status='booked',updated_at=now()
   where business_id=p_business and job_id=p_job;
 end if;
 perform set_config('request.jwt.claim.sub',coalesce(previous_actor,''),true);
 perform public.record_booking_confirmation_event(p_business,null,p_job);
 return true;
end;$$;

create function public.get_booking_appointment_offer(p_hash text)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object('title',j.title,'businessName',b.name,'timeZone',s.timezone,
  'businessId',o.business_id,'jobId',o.job_id,'technicianId',j.assigned_technician_id,
  'startsAt',o.starts_at,'endsAt',o.ends_at,'state',case when j.status='confirmed' then 'confirmed'
   when o.declined_at is not null then 'declined' when o.expires_at<=now() then 'expired'
   when j.status<>'pending' then 'unavailable' when o.accepted_at is not null then 'accepted' else 'proposed' end)
 from public.booking_appointment_offers o join public.jobs j on j.id=o.job_id and j.business_id=o.business_id
 join public.businesses b on b.id=o.business_id left join public.booking_settings s on s.business_id=o.business_id
 where o.token_hash=p_hash and not j.is_deleted
$$;

create function public.get_booking_appointment_schedule(p_business uuid,p_job uuid)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object('businessId',o.business_id,'jobId',o.job_id,'technicianId',j.assigned_technician_id,
  'timeZone',s.timezone,'startsAt',o.starts_at,'endsAt',o.ends_at)
 from public.booking_appointment_offers o join public.jobs j on j.business_id=o.business_id and j.id=o.job_id
 left join public.booking_settings s on s.business_id=o.business_id
 where o.business_id=p_business and o.job_id=p_job
$$;

create function public.resolve_booking_appointment_offer(p_hash text,p_accept boolean)
returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare o public.booking_appointment_offers; j public.jobs; auto_confirm boolean; actor uuid;
begin
 select * into o from public.booking_appointment_offers where token_hash=p_hash for update;
 if not found then return 'unavailable'; end if;
 select * into j from public.jobs where business_id=o.business_id and id=o.job_id and not is_deleted for update;
 if not found then return 'unavailable'; end if;
 if j.status='confirmed' and o.accepted_at is not null then return 'confirmed'; end if;
 if o.declined_at is not null then return 'declined'; end if;
 if o.expires_at<=now() or j.status<>'pending' or j.starts_at<>o.starts_at or j.ends_at<>o.ends_at then return 'unavailable'; end if;
 if not p_accept then
  if o.accepted_at is not null then return 'unavailable'; end if;
  update public.booking_appointment_offers set declined_at=now() where job_id=o.job_id;
  update public.jobs set status='declined' where business_id=o.business_id and id=o.job_id;
  return 'declined';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(o.business_id::text,173));
 if not public.booking_appointment_window_available(o.business_id,o.job_id,o.starts_at,o.ends_at) then return 'unavailable'; end if;
 update public.booking_appointment_offers set accepted_at=coalesce(accepted_at,now()) where job_id=o.job_id;
 if public.booking_appointment_payment_pending(o.business_id,o.job_id) then return 'awaiting_payment'; end if;
 select s.auto_confirm into auto_confirm from public.booking_settings s where s.business_id=o.business_id;
 if not coalesce(auto_confirm,false) then return 'awaiting_approval'; end if;
 if o.channel='missed_call_recovery' and not exists(select 1 from public.business_missed_call_settings
   where business_id=o.business_id and enabled and booking_enabled) then return 'awaiting_approval'; end if;
 select actor_user_id into actor from public.booking_confirmation_origins where business_id=o.business_id and service_job_id=o.job_id;
 if not public.confirm_registered_service_job(o.business_id,o.job_id,actor,'pending') then return 'unavailable'; end if;
 return 'confirmed';
end;$$;

revoke all on function public.create_booking_appointment_offer(uuid,uuid,text,uuid,text,jsonb,text),
 public.booking_appointment_payment_pending(uuid,uuid),public.booking_appointment_window_available(uuid,uuid,timestamptz,timestamptz),
 public.get_booking_appointment_offer(text),public.get_booking_appointment_schedule(uuid,uuid),public.resolve_booking_appointment_offer(text,boolean) from public,anon,authenticated;
grant execute on function public.create_booking_appointment_offer(uuid,uuid,text,uuid,text,jsonb,text),
 public.booking_appointment_payment_pending(uuid,uuid),public.booking_appointment_window_available(uuid,uuid,timestamptz,timestamptz),
 public.get_booking_appointment_offer(text),public.get_booking_appointment_schedule(uuid,uuid),public.resolve_booking_appointment_offer(text,boolean) to service_role;
notify pgrst,'reload schema';
commit;
