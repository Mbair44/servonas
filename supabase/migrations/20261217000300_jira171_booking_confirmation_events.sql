begin;

-- The source record is written only by the trusted creation path while the
-- reservation is pending. Existing bookings are never scanned or backfilled.
create unique index if not exists jira171_bookings_tenant_key on public.bookings(business_id,id);
create unique index if not exists jira171_jobs_tenant_key on public.jobs(business_id,id);

create table public.booking_confirmation_origins (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id),
 booking_id uuid,
 service_job_id uuid,
 source text not null check(source in ('customer','manual')),
 actor_user_id uuid,
 created_at timestamptz not null default clock_timestamp(),
 check ((booking_id is not null)::integer + (service_job_id is not null)::integer = 1),
 check ((source='manual' and actor_user_id is not null) or (source='customer' and actor_user_id is null)),
 foreign key(business_id,booking_id) references public.bookings(business_id,id) on delete cascade,
 foreign key(business_id,service_job_id) references public.jobs(business_id,id) on delete cascade,
 unique(business_id,id)
);
create unique index booking_confirmation_origin_booking_key on public.booking_confirmation_origins(business_id,booking_id) where booking_id is not null;
create unique index booking_confirmation_origin_job_key on public.booking_confirmation_origins(business_id,service_job_id) where service_job_id is not null;

-- Disabled by default. Events captured while disabled are permanently suppressed.
create table public.booking_notification_control (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 installed_at timestamptz not null default clock_timestamp(),
 activated_at timestamptz,
 check (not enabled or activated_at is not null)
);
insert into public.booking_notification_control(singleton,enabled) values(true,false);

create table public.booking_confirmation_events (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id),
 origin_id uuid not null unique,
 event_type text not null default 'booking_confirmed' check(event_type='booking_confirmed'),
 booking_id uuid,
 service_job_id uuid,
 source text not null check(source in ('customer','manual')),
 actor_user_id uuid,
 confirmed_at timestamptz not null default clock_timestamp(),
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 state text not null check(state in ('suppressed','pending','processing','complete','failed')),
 created_at timestamptz not null default clock_timestamp(),
 processed_at timestamptz,
 check ((booking_id is not null)::integer + (service_job_id is not null)::integer = 1),
 foreign key(business_id,origin_id) references public.booking_confirmation_origins(business_id,id) on delete cascade,
 foreign key(business_id,booking_id) references public.bookings(business_id,id) on delete cascade,
 foreign key(business_id,service_job_id) references public.jobs(business_id,id) on delete cascade
);
create unique index booking_confirmation_event_booking_key on public.booking_confirmation_events(business_id,booking_id,event_type) where booking_id is not null;
create unique index booking_confirmation_event_job_key on public.booking_confirmation_events(business_id,service_job_id,event_type) where service_job_id is not null;
create index booking_confirmation_events_pending on public.booking_confirmation_events(created_at,id) where state='pending';

alter table public.booking_confirmation_origins enable row level security;
alter table public.booking_notification_control enable row level security;
alter table public.booking_confirmation_events enable row level security;
revoke all on public.booking_confirmation_origins,public.booking_notification_control,public.booking_confirmation_events from public,anon,authenticated;
grant select,insert,update,delete on public.booking_confirmation_origins,public.booking_notification_control,public.booking_confirmation_events to service_role;

-- Registration is creation-only. Replays preserve the first actor and source.
create function public.register_booking_confirmation_origin(p_business uuid,p_booking uuid,p_source text,p_actor uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_source not in ('customer','manual') or (p_source='manual') is distinct from (p_actor is not null) then
  raise exception 'Invalid booking origin' using errcode='22023';
 end if;
 perform 1 from public.bookings where business_id=p_business and id=p_booking and status='pending_payment' for update;
 if not found then
  if exists(select 1 from public.booking_confirmation_origins where business_id=p_business and booking_id=p_booking and source=p_source and actor_user_id is not distinct from p_actor) then return; end if;
  raise exception 'Pending booking not found' using errcode='P0002';
 end if;
 -- A reservation made before installation remains outside this feature, even
 -- when its checkout is retried after deployment.
 if exists(select 1 from public.bookings where business_id=p_business and id=p_booking
   and created_at < (select installed_at from public.booking_notification_control where singleton)) then return; end if;
 insert into public.booking_confirmation_origins(business_id,booking_id,source,actor_user_id)
 values(p_business,p_booking,p_source,p_actor) on conflict do nothing;
 if not exists(select 1 from public.booking_confirmation_origins where business_id=p_business and booking_id=p_booking and source=p_source and actor_user_id is not distinct from p_actor) then
  raise exception 'Booking origin mismatch' using errcode='23505';
 end if;
end;$$;

-- Internal helper. Only explicit confirmation workflows call this function.
-- It never creates an event for an unregistered or unconfirmed entity.
create function public.record_booking_confirmation_event(p_business uuid,p_booking uuid,p_job uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare o public.booking_confirmation_origins; snap jsonb; active boolean;
begin
 if (p_booking is not null)::integer+(p_job is not null)::integer<>1 then
  raise exception 'One canonical entity is required' using errcode='22023';
 end if;
 select * into o from public.booking_confirmation_origins
 where business_id=p_business and ((p_booking is not null and booking_id=p_booking) or (p_job is not null and service_job_id=p_job));
 if not found then return; end if;
 if p_booking is not null then
  select jsonb_build_object('bookingReference',b.booking_number,'customerName',nullif(trim(concat_ws(' ',c.first_name,c.last_name)),''),
   'businessName',biz.name,'timeZone',biz.timezone,'eventDate',(select min(i.rental_date) from public.booking_items i where i.booking_id=b.id),
   'items',coalesce((select jsonb_agg(jsonb_build_object('name',coalesce(i.item_name_snapshot,inv.name),'quantity',i.quantity) order by i.id)
    from public.booking_items i join public.inventory_items inv on inv.id=i.inventory_item_id and inv.business_id=b.business_id where i.booking_id=b.id),'[]'::jsonb),
   'package', (select s.bundle_snapshot from public.booking_bundle_selections s where s.business_id=b.business_id and s.booking_id=b.id limit 1),
   'totalCents',b.total_cents,'currency','USD')
  into snap from public.bookings b join public.businesses biz on biz.id=b.business_id
  left join public.customers c on c.id=b.customer_id and c.business_id=b.business_id
  where b.business_id=p_business and b.id=p_booking and b.status='confirmed';
 else
  select jsonb_build_object('businessName',biz.name,'timeZone',biz.timezone,'customerName',nullif(trim(concat_ws(' ',c.first_name,c.last_name)),''),
   'serviceName',j.title,'startsAt',j.starts_at,'totalCents',round(j.total_amount*100),
   'currency','USD') into snap from public.jobs j join public.businesses biz on biz.id=j.business_id
   left join public.customers c on c.id=j.customer_id and c.business_id=j.business_id
   where j.business_id=p_business and j.id=p_job and j.status='confirmed' and not j.is_deleted;
 end if;
 if snap is null then return; end if;
 select enabled and activated_at<=clock_timestamp() into active from public.booking_notification_control where singleton;
 insert into public.booking_confirmation_events(business_id,origin_id,booking_id,service_job_id,source,actor_user_id,snapshot,state)
 values(p_business,o.id,p_booking,p_job,o.source,o.actor_user_id,snap,case when coalesce(active,false) then 'pending' else 'suppressed' end)
 on conflict do nothing;
end;$$;

-- Legacy checkout previously committed the booking and item updates separately.
-- The trusted caller has already validated payment, quote and inventory.
create function public.confirm_legacy_rental_booking(p_business uuid,p_booking uuid,p_patch jsonb)
returns table(id uuid,business_id uuid,customer_id uuid,job_id uuid)
language plpgsql security definer set search_path=public,pg_temp as $$
declare b public.bookings; patch public.bookings;
begin
 select * into strict b from public.bookings where bookings.business_id=p_business and bookings.id=p_booking for update;
 if b.status='pending_payment' then
  patch:=jsonb_populate_record(null::public.bookings,p_patch);
  update public.bookings x set status='confirmed',
   deposit_cents=coalesce(patch.deposit_cents,x.deposit_cents),amount_paid_cents=coalesce(patch.amount_paid_cents,x.amount_paid_cents),
   balance_due_cents=coalesce(patch.balance_due_cents,x.balance_due_cents),
   stripe_checkout_session_id=coalesce(patch.stripe_checkout_session_id,x.stripe_checkout_session_id),
   stripe_payment_intent_id=coalesce(patch.stripe_payment_intent_id,x.stripe_payment_intent_id),
   discount_cents=coalesce(patch.discount_cents,x.discount_cents),discount_id=case when p_patch ? 'discount_id' then patch.discount_id else x.discount_id end,
   discount_code=case when p_patch ? 'discount_code' then patch.discount_code else x.discount_code end,discount_name=case when p_patch ? 'discount_name' then patch.discount_name else x.discount_name end,
   stripe_promotion_code_id=case when p_patch ? 'stripe_promotion_code_id' then patch.stripe_promotion_code_id else x.stripe_promotion_code_id end,
   stripe_coupon_id=case when p_patch ? 'stripe_coupon_id' then patch.stripe_coupon_id else x.stripe_coupon_id end,paid_at=coalesce(patch.paid_at,x.paid_at)
   where x.business_id=p_business and x.id=p_booking;
  update public.booking_items set status='confirmed' where booking_id=p_booking and status='pending_payment';
  perform public.record_booking_confirmation_event(p_business,p_booking,null);
 elsif b.status not in ('confirmed','paid','completed') then
  raise exception 'Booking cannot be confirmed' using errcode='55000';
 elsif p_patch ? 'stripe_checkout_session_id' and b.stripe_checkout_session_id is distinct from p_patch->>'stripe_checkout_session_id' then
  raise exception 'Checkout session mismatch' using errcode='22023';
 end if;
 -- Repair the item write if a legacy confirmation was interrupted before
 -- this migration. Existing bookings have no origin and produce no event.
 if b.status='confirmed' then
  update public.booking_items set status='confirmed' where booking_id=p_booking and status='pending_payment';
 end if;
 return query select x.id,x.business_id,x.customer_id,x.job_id from public.bookings x where x.business_id=p_business and x.id=p_booking;
end;$$;

-- The existing finalizer retains its payment and inventory checks. Its result
-- and the event commit together, including on a replay.
create function public.finalize_mixed_checkout_with_confirmation_event(p_business uuid,p_booking uuid,p_fingerprint text,p_evidence jsonb)
returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare outcome text;
begin
 outcome:=public.finalize_mixed_checkout(p_business,p_booking,p_fingerprint,p_evidence);
 if outcome='finalized' then perform public.record_booking_confirmation_event(p_business,p_booking,null); end if;
 return outcome;
end;$$;

-- Service jobs are separate from rental bookings. Insert only the fields
-- produced by prepareJob; defaults and the actor remain server controlled.
create function public.create_service_job_with_confirmation_origin(p_business uuid,p_actor uuid,p_request uuid,p_payload jsonb)
returns table(job_id uuid,duplicate boolean)
language plpgsql security definer set search_path=public,pg_temp as $$
declare j uuid; entry public.jobs; previous_actor text;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_business::text||p_request::text,171));
 select id into j from public.jobs where business_id=p_business and request_key=p_request;
 if found then return query select j,true; return; end if;
 entry:=jsonb_populate_record(null::public.jobs,p_payload);
 -- Preserve the authenticated actor in existing job history triggers.
 previous_actor:=current_setting('request.jwt.claim.sub',true);
 perform set_config('request.jwt.claim.sub',p_actor::text,true);
 insert into public.jobs(business_id,created_by,updated_by,request_key,customer_id,service_location_id,service_id,title,description,
  internal_notes,customer_notes,status,priority,schedule_commitment,starts_at,ends_at,arrival_window_start,arrival_window_end,
  estimated_duration_minutes,service_address,subtotal,tax_amount,discount_amount,discount_snapshot,payment_status,booking_source,
  is_return_visit,return_visit_for_job_id,return_visit_reason)
 values(p_business,p_actor,p_actor,p_request,entry.customer_id,entry.service_location_id,entry.service_id,entry.title,entry.description,
  entry.internal_notes,entry.customer_notes,entry.status,entry.priority,entry.schedule_commitment,entry.starts_at,entry.ends_at,
  entry.arrival_window_start,entry.arrival_window_end,entry.estimated_duration_minutes,entry.service_address,entry.subtotal,entry.tax_amount,
  entry.discount_amount,entry.discount_snapshot,entry.payment_status,entry.booking_source,entry.is_return_visit,entry.return_visit_for_job_id,entry.return_visit_reason)
 returning id into j;
 perform set_config('request.jwt.claim.sub',coalesce(previous_actor,''),true);
 insert into public.booking_confirmation_origins(business_id,service_job_id,source,actor_user_id) values(p_business,j,'manual',p_actor);
 if entry.status='confirmed' then perform public.record_booking_confirmation_event(p_business,null,j); end if;
 return query select j,false;
end;$$;

-- Public service submissions have a reserved, unique submission ID. Preserve
-- the website's auto-confirm policy and register customer origin atomically.
create function public.create_public_service_job_with_confirmation_origin(
 p_business uuid,p_submission uuid,p_payload jsonb)
returns table(job_id uuid,duplicate boolean)
language plpgsql security definer set search_path=public,pg_temp as $$
declare j uuid; entry public.jobs;
begin
 entry:=jsonb_populate_record(null::public.jobs,p_payload);
 if entry.status not in ('pending','confirmed') or entry.status is null then
  raise exception 'Invalid public booking status' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_business::text||p_submission::text,172));
 select id into j from public.jobs where business_id=p_business and request_key=p_submission;
 if found then
  if not exists(select 1 from public.booking_confirmation_origins
    where business_id=p_business and service_job_id=j and source='customer') then
   raise exception 'Public booking request mismatch' using errcode='23505';
  end if;
  return query select j,true; return;
 end if;
 insert into public.jobs(business_id,request_key,customer_id,service_location_id,service_id,title,status,
  starts_at,ends_at,service_address,description,subtotal,tax_amount,booking_source)
 values(p_business,p_submission,entry.customer_id,entry.service_location_id,entry.service_id,entry.title,entry.status,
  entry.starts_at,entry.ends_at,entry.service_address,entry.description,entry.subtotal,entry.tax_amount,'website')
 returning id into j;
 insert into public.booking_confirmation_origins(business_id,service_job_id,source,actor_user_id)
 values(p_business,j,'customer',null);
 if entry.status='confirmed' then perform public.record_booking_confirmation_event(p_business,null,j); end if;
 return query select j,false;
end;$$;

create function public.confirm_registered_service_job(p_business uuid,p_job uuid,p_actor uuid,p_expected text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare previous_actor text;
begin
 previous_actor:=current_setting('request.jwt.claim.sub',true);
 perform set_config('request.jwt.claim.sub',p_actor::text,true);
 update public.jobs set status='confirmed',updated_by=p_actor
 where business_id=p_business and id=p_job and not is_deleted and status=p_expected;
 if not found then
  perform set_config('request.jwt.claim.sub',coalesce(previous_actor,''),true);
  return false;
 end if;
 perform set_config('request.jwt.claim.sub',coalesce(previous_actor,''),true);
 perform public.record_booking_confirmation_event(p_business,null,p_job);
 return true;
end;$$;

revoke all on function public.register_booking_confirmation_origin(uuid,uuid,text,uuid),
 public.record_booking_confirmation_event(uuid,uuid,uuid),public.confirm_legacy_rental_booking(uuid,uuid,jsonb),
 public.finalize_mixed_checkout_with_confirmation_event(uuid,uuid,text,jsonb),
 public.create_service_job_with_confirmation_origin(uuid,uuid,uuid,jsonb),
 public.create_public_service_job_with_confirmation_origin(uuid,uuid,jsonb),
 public.confirm_registered_service_job(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.register_booking_confirmation_origin(uuid,uuid,text,uuid),
 public.record_booking_confirmation_event(uuid,uuid,uuid),public.confirm_legacy_rental_booking(uuid,uuid,jsonb),
 public.finalize_mixed_checkout_with_confirmation_event(uuid,uuid,text,jsonb),
 public.create_service_job_with_confirmation_origin(uuid,uuid,uuid,jsonb),
 public.create_public_service_job_with_confirmation_origin(uuid,uuid,jsonb),
 public.confirm_registered_service_job(uuid,uuid,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
