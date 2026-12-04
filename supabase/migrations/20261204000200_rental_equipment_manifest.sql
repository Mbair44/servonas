begin;

-- Capture the physical resource label at allocation time. Older reservations
-- retain a null label when no accepted historical name is available.
alter table public.booking_inventory_reservations add column resource_name_snapshot text;
create function public.snapshot_booking_resource_name()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 select name into new.resource_name_snapshot
 from public.inventory_items
 where business_id=new.business_id and id=new.resource_inventory_item_id;
 return new;
end;
$$;
revoke all on function public.snapshot_booking_resource_name() from public,anon,authenticated;
create trigger snapshot_booking_resource_name before insert on public.booking_inventory_reservations
 for each row execute function public.snapshot_booking_resource_name();

-- Only authorized server job actions can write checklist observations.
-- Equipment quantity here is a version check against the rendered manifest.
create table public.rental_manifest_progress (
 business_id uuid not null,
 job_id uuid not null,
 booking_id uuid not null,
 equipment_key text not null check (length(equipment_key) between 1 and 120),
 equipment_quantity bigint not null check (equipment_quantity>0),
 phase text not null check (phase in ('loading','pickup')),
 quantity bigint not null check (quantity between 0 and equipment_quantity),
 damaged bigint not null default 0 check (damaged between 0 and quantity),
 notes text not null default '' check (length(notes)<=1000),
 updated_by uuid not null,
 updated_at timestamptz not null default now(),
 primary key(business_id,job_id,booking_id,phase,equipment_key),
 foreign key (business_id,booking_id) references public.bookings(business_id,id) on delete cascade,
 foreign key (business_id,job_id) references public.jobs(business_id,id) on delete cascade,
 check (phase='pickup' or (damaged=0 and notes=''))
);
alter table public.rental_manifest_progress enable row level security;
revoke all on public.rental_manifest_progress from public,anon,authenticated;
grant select,insert,update on public.rental_manifest_progress to service_role;
create function public.check_rental_manifest_progress_job()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not exists (
  select 1 from public.bookings b join public.jobs j on j.business_id=b.business_id and j.id=b.job_id
  where b.business_id=new.business_id and b.id=new.booking_id and j.id=new.job_id
   and b.status in ('confirmed','paid','completed') and not j.is_deleted and j.status<>'canceled'
 ) then raise exception 'Rental booking is not available for this checklist' using errcode='42501'; end if;
 return new;
end;
$$;
revoke all on function public.check_rental_manifest_progress_job() from public,anon,authenticated;
create trigger check_rental_manifest_progress_job before insert or update on public.rental_manifest_progress
 for each row execute function public.check_rental_manifest_progress_job();
notify pgrst,'reload schema';
commit;
