begin;
create table public.rental_incident_owner_deliveries(
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id),
 notification_id uuid not null references public.business_notifications(id),
 channel text not null check(channel in ('email','push')),
 status text not null default 'pending' check(status in ('pending','sending','accepted','uncertain','unavailable')),
 attempts integer not null default 0, next_attempt_at timestamptz not null default now(),
 lease_token uuid, lease_until timestamptz, provider_reference text, outcome text,
 updated_at timestamptz not null default now(),
 unique(notification_id,channel)
);
alter table public.rental_incident_owner_deliveries enable row level security;
revoke all on public.rental_incident_owner_deliveries from anon,authenticated;
grant all on public.rental_incident_owner_deliveries to service_role;
create function public.enqueue_rental_incident_owner_delivery() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if new.type='paid_booking_recovery_required' then
  insert into public.rental_incident_owner_deliveries(business_id,notification_id,channel)
   values(new.business_id,new.id,'email'),(new.business_id,new.id,'push') on conflict do nothing;
 end if;
 return new;
end $$;
create trigger enqueue_rental_incident_owner_delivery after insert or update of type on public.business_notifications
 for each row execute function public.enqueue_rental_incident_owner_delivery();
create function public.claim_rental_incident_owner_deliveries(p_limit integer)
returns setof public.rental_incident_owner_deliveries language plpgsql security definer set search_path=public as $$
begin
 -- A crashed submission may have reached the provider. Keep it visible for review.
 update public.rental_incident_owner_deliveries set status='uncertain',outcome='submission_lease_expired',
  lease_token=null,lease_until=null,updated_at=now()
 where status='sending' and lease_until<now();
 return query with candidates as (
  select d.id from public.rental_incident_owner_deliveries d join public.business_notifications n
   on n.id=d.notification_id and n.business_id=d.business_id
  where d.status='pending' and d.next_attempt_at<=now() and n.status<>'resolved'
  order by d.next_attempt_at for update of d skip locked limit greatest(1,least(p_limit,25))
 ) update public.rental_incident_owner_deliveries d set status='sending',attempts=d.attempts+1,
  lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes',updated_at=now()
 from candidates c where d.id=c.id returning d.*;
end $$;
revoke all on function public.enqueue_rental_incident_owner_delivery() from public,anon,authenticated;
revoke all on function public.claim_rental_incident_owner_deliveries(integer) from public,anon,authenticated;
grant execute on function public.claim_rental_incident_owner_deliveries(integer) to service_role;
commit;
