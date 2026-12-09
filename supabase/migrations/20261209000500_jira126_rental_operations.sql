-- Jira #126: independently tracked rental delivery and pickup operations.
-- Operations are non-financial projections of one booking; the linked job and
-- booking remain the authoritative financial and reservation records.
begin;

alter table public.job_communication_events drop constraint if exists job_communication_events_template_key_check;
alter table public.job_communication_events add constraint job_communication_events_template_key_check check (template_key in ('booking_confirmation','booking_pending','booking_cancelled','reminder','review_request','manager_new_booking','job_booked','job_confirmed','technician_assigned','technician_en_route','pickup_en_route','job_rescheduled','job_cancelled','job_completed','scheduled_arrival_window','route_en_route','route_proximity_eta','payment_receipt','payment_request'));

create table if not exists public.rental_operations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete set null,
  operation_type text not null check (operation_type in ('delivery','pickup')),
  booking_number bigint,
  customer_name text,
  customer_phone text,
  service_address text,
  equipment_summary text,
  status text not null default 'scheduled' check (status in ('scheduled','dispatched','en_route','arrived','in_progress','completed','canceled')),
  starts_at timestamptz,
  ends_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  constraint rental_operations_booking_tenant_fk foreign key (business_id,booking_id) references public.bookings(business_id,id) on delete cascade,
  constraint rental_operations_job_tenant_fk foreign key (business_id,job_id) references public.jobs(business_id,id) on delete restrict,
  constraint rental_operations_time_check check (ends_at is null or starts_at is null or ends_at >= starts_at),
  constraint rental_operations_completed_check check ((status='completed') = (completed_at is not null))
);
create unique index if not exists rental_operations_booking_type_unique on public.rental_operations(booking_id,operation_type);
create unique index if not exists rental_operations_business_id_unique on public.rental_operations(business_id,id);
create index if not exists rental_operations_business_schedule_idx on public.rental_operations(business_id,starts_at,status);
create index if not exists rental_operations_booking_idx on public.rental_operations(business_id,booking_id);

create table if not exists public.rental_operation_assignments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  operation_id uuid not null references public.rental_operations(id) on delete cascade,
  technician_id uuid not null,
  assignment_role text not null default 'primary' check (assignment_role in ('primary','secondary')),
  assigned_at timestamptz not null default now(),
  assigned_by uuid references auth.users(id) on delete set null,
  removed_at timestamptz,
  removed_by uuid references auth.users(id) on delete set null,
  is_active boolean not null default true,
  constraint rental_operation_assignments_tenant_fk foreign key (business_id,operation_id) references public.rental_operations(business_id,id) on delete cascade,
  constraint rental_operation_assignments_technician_fk foreign key (business_id,technician_id) references public.technician_profiles(business_id,id) on delete cascade,
  constraint rental_operation_assignments_removal_check check ((is_active and removed_at is null) or (not is_active and removed_at is not null))
);
create unique index if not exists rental_operation_assignments_active_unique on public.rental_operation_assignments(operation_id,technician_id) where is_active;
create index if not exists rental_operation_assignments_actor_idx on public.rental_operation_assignments(business_id,technician_id,is_active);

create table if not exists public.rental_operation_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  operation_id uuid not null references public.rental_operations(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  actor_employee_id uuid references public.employees(id) on delete set null,
  actor_name text,
  operation_type text not null check (operation_type in ('delivery','pickup')),
  from_status text,
  to_status text not null,
  request_id uuid,
  request_fingerprint text,
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  constraint rental_operation_events_tenant_fk foreign key (business_id,operation_id) references public.rental_operations(business_id,id) on delete cascade
);
create unique index if not exists rental_operation_events_request_unique on public.rental_operation_events(operation_id,actor_id,request_id) where request_id is not null;
create index if not exists rental_operation_events_operation_idx on public.rental_operation_events(business_id,operation_id,occurred_at desc);

create or replace function public.ensure_rental_booking_operations()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.status in ('cancelled','canceled','refunded','expired') then
  update public.rental_operations set status='canceled',completed_at=null,updated_at=now()
   where booking_id=new.id and status not in ('completed','canceled');
 elsif new.job_id is not null and new.status in ('paid','confirmed') then
  insert into public.rental_operations(business_id,booking_id,job_id,operation_type,booking_number,customer_name,customer_phone,service_address,equipment_summary,status,starts_at,ends_at)
  select new.business_id,new.id,new.job_id,'delivery',new.booking_number,concat_ws(' ',c.first_name,c.last_name),c.phone,new.delivery_address||', '||new.delivery_city||', '||new.delivery_state||' '||new.delivery_zip,
    (select string_agg(coalesce(bi.quantity,1)::text||' × '||bi.item_name_snapshot,', ') from public.booking_items bi where bi.booking_id=new.id), 'scheduled',new.rental_starts_at,new.rental_starts_at + interval '2 hours'
  from public.customers c where c.id=new.customer_id
  on conflict(booking_id,operation_type) do update set job_id=excluded.job_id,starts_at=excluded.starts_at,ends_at=excluded.ends_at,updated_at=now();
  insert into public.rental_operations(business_id,booking_id,job_id,operation_type,booking_number,customer_name,customer_phone,service_address,equipment_summary,status,starts_at,ends_at)
  select new.business_id,new.id,new.job_id,'pickup',new.booking_number,concat_ws(' ',c.first_name,c.last_name),c.phone,new.delivery_address||', '||new.delivery_city||', '||new.delivery_state||' '||new.delivery_zip,
    (select string_agg(coalesce(bi.quantity,1)::text||' × '||bi.item_name_snapshot,', ') from public.booking_items bi where bi.booking_id=new.id), 'scheduled',new.rental_ends_at - interval '2 hours',new.rental_ends_at
  from public.customers c where c.id=new.customer_id
  on conflict(booking_id,operation_type) do update set job_id=excluded.job_id,starts_at=excluded.starts_at,ends_at=excluded.ends_at,updated_at=now();
 end if;
 return new;
end $$;
drop trigger if exists bookings_ensure_rental_operations on public.bookings;
create trigger bookings_ensure_rental_operations after insert or update of job_id,rental_starts_at,rental_ends_at,status on public.bookings
for each row execute function public.ensure_rental_booking_operations();
revoke all on function public.ensure_rental_booking_operations() from public,anon,authenticated;

-- Compatibility backfill: prepare only upcoming confirmed bookings. Historical
-- rows are not marked complete and canceled/completed bookings are untouched.
insert into public.rental_operations(business_id,booking_id,job_id,operation_type,booking_number,customer_name,customer_phone,service_address,equipment_summary,status,starts_at,ends_at)
select b.business_id,b.id,b.job_id,'delivery',b.booking_number,concat_ws(' ',c.first_name,c.last_name),c.phone,b.delivery_address||', '||b.delivery_city||', '||b.delivery_state||' '||b.delivery_zip,
  (select string_agg(coalesce(bi.quantity,1)::text||' × '||bi.item_name_snapshot,', ') from public.booking_items bi where bi.booking_id=b.id),'scheduled',b.rental_starts_at,b.rental_starts_at + interval '2 hours'
from public.bookings b join public.customers c on c.id=b.customer_id
where b.job_id is not null and b.status in ('paid','confirmed') and coalesce(b.rental_ends_at,b.rental_starts_at)>now()
on conflict(booking_id,operation_type) do nothing;
insert into public.rental_operations(business_id,booking_id,job_id,operation_type,booking_number,customer_name,customer_phone,service_address,equipment_summary,status,starts_at,ends_at)
select b.business_id,b.id,b.job_id,'pickup',b.booking_number,concat_ws(' ',c.first_name,c.last_name),c.phone,b.delivery_address||', '||b.delivery_city||', '||b.delivery_state||' '||b.delivery_zip,
  (select string_agg(coalesce(bi.quantity,1)::text||' × '||bi.item_name_snapshot,', ') from public.booking_items bi where bi.booking_id=b.id),'scheduled',b.rental_ends_at - interval '2 hours',b.rental_ends_at
from public.bookings b join public.customers c on c.id=b.customer_id
where b.job_id is not null and b.status in ('paid','confirmed') and b.rental_ends_at>now()
on conflict(booking_id,operation_type) do nothing;

alter table public.rental_operations enable row level security;
alter table public.rental_operation_assignments enable row level security;
alter table public.rental_operation_events enable row level security;

create or replace function public.is_active_assigned_rental_operation(p_business_id uuid,p_operation_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select exists(
   select 1 from public.rental_operation_assignments a
   join public.technician_profiles t on t.business_id=a.business_id and t.id=a.technician_id
   join public.employees e on e.business_id=t.business_id and e.id=t.employee_id
   join public.business_members m on m.business_id=a.business_id and m.user_id=auth.uid()
   where a.business_id=p_business_id and a.operation_id=p_operation_id and a.is_active
     and m.role in ('owner','admin','manager','staff')
     and t.member_user_id=auth.uid() and t.is_active and t.is_technician and t.can_be_assigned_jobs
     and e.is_active
 );
$$;
revoke all on function public.is_active_assigned_rental_operation(uuid,uuid) from public,anon;
grant execute on function public.is_active_assigned_rental_operation(uuid,uuid) to authenticated,service_role;

create policy "office and assigned employees view rental operations" on public.rental_operations for select to authenticated using (
  public.has_business_role(business_id,array['owner','admin','manager']) or public.is_active_assigned_rental_operation(business_id,id)
);
create policy "office and assigned employees view operation assignments" on public.rental_operation_assignments for select to authenticated using (
  public.has_business_role(business_id,array['owner','admin','manager']) or public.is_active_assigned_rental_operation(business_id,operation_id)
);
create policy "office manages operation assignments" on public.rental_operation_assignments for all to authenticated using (
  public.has_business_role(business_id,array['owner','admin','manager'])
) with check (
  public.has_business_role(business_id,array['owner','admin','manager'])
);
create policy "office and assigned employees view operation events" on public.rental_operation_events for select to authenticated using (
  public.has_business_role(business_id,array['owner','admin','manager']) or public.is_active_assigned_rental_operation(business_id,operation_id)
);

create or replace function public.transition_assigned_rental_operation_v1(p_operation_id uuid,p_status text,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_operation public.rental_operations%rowtype; v_employee uuid; v_existing public.rental_operation_events%rowtype; v_allowed boolean; v_fingerprint text;
begin
 if auth.uid() is null or p_request_id is null then raise exception 'Authentication and request ID are required' using errcode='insufficient_privilege'; end if;
 select o.* into v_operation from public.rental_operations o where o.id=p_operation_id for update;
 if v_operation.id is null or not public.is_active_assigned_rental_operation(v_operation.business_id,v_operation.id) then raise exception 'Assigned rental operation not found' using errcode='insufficient_privilege'; end if;
 v_fingerprint:=md5(jsonb_build_object('operationId',p_operation_id,'status',p_status)::text);
 select * into v_existing from public.rental_operation_events where operation_id=v_operation.id and actor_id=auth.uid() and request_id=p_request_id for update;
 if found then
  if v_existing.request_fingerprint is distinct from v_fingerprint then raise exception 'Request ID was already used for a different transition' using errcode='unique_violation'; end if;
  return jsonb_build_object('operationId',v_operation.id,'status',v_existing.to_status,'replayed',true);
 end if;
 v_allowed:=case v_operation.status when 'scheduled' then p_status in ('dispatched','en_route') when 'dispatched' then p_status='en_route' when 'en_route' then p_status='arrived' when 'arrived' then p_status='in_progress' when 'in_progress' then p_status='completed' else false end;
 if not v_allowed then raise exception 'Invalid rental operation transition: % to %',v_operation.status,p_status using errcode='check_violation'; end if;
 select e.id into v_employee from public.employees e join public.technician_profiles t on t.business_id=e.business_id and t.employee_id=e.id where t.member_user_id=auth.uid() and e.business_id=v_operation.business_id and e.is_active limit 1;
 update public.rental_operations set status=p_status,completed_at=case when p_status='completed' then now() else completed_at end,updated_at=now(),updated_by=auth.uid() where id=v_operation.id and status=v_operation.status;
 if not found then raise exception 'Rental operation changed before update' using errcode='check_violation'; end if;
 insert into public.rental_operation_events(business_id,booking_id,operation_id,actor_id,actor_employee_id,actor_name,operation_type,from_status,to_status,request_id,request_fingerprint) values(v_operation.business_id,v_operation.booking_id,v_operation.id,auth.uid(),v_employee,public.timeline_actor_name(auth.uid()),v_operation.operation_type,v_operation.status,p_status,p_request_id,v_fingerprint);
 return jsonb_build_object('operationId',v_operation.id,'status',p_status,'replayed',false);
end $$;
revoke all on function public.transition_assigned_rental_operation_v1(uuid,text,uuid) from public,anon;
grant execute on function public.transition_assigned_rental_operation_v1(uuid,text,uuid) to authenticated;

comment on table public.rental_operations is 'Non-financial delivery and pickup operations linked to one rental booking.';
comment on table public.rental_operation_assignments is 'Operation-scoped workforce assignments; delivery assignment never implies pickup access.';
commit;
