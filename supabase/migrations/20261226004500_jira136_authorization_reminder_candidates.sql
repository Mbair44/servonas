-- Local candidate. No schedule is selected or activated by this migration.
begin;
create table public.booking_authorization_reminder_settings (
 business_id uuid primary key references public.businesses(id),
 rules text[] not null default '{}',
 approved_at timestamptz,
 approved_by uuid references auth.users(id),
 enabled boolean not null default false,
 check (rules <@ array['after_24_hours','day_before_delivery','day_of_delivery','after_rental']::text[]),
 check (not enabled or (approved_at is not null and approved_by is not null and cardinality(rules)>0))
);
create table public.booking_authorization_reminder_events (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id),
 booking_id uuid not null references public.bookings(id),
 authorization_id uuid not null references public.booking_payment_authorizations(id),
 rule text not null check(rule in ('after_24_hours','day_before_delivery','day_of_delivery','after_rental')),
 state text not null default 'pending' check(state in ('pending','suppressed','claimed','sent','uncertain')),
 created_at timestamptz not null default clock_timestamp(),
 unique(authorization_id,rule)
);
alter table public.booking_authorization_reminder_settings enable row level security;
alter table public.booking_authorization_reminder_events enable row level security;
revoke all on public.booking_authorization_reminder_settings,public.booking_authorization_reminder_events from public,anon,authenticated;
grant select,insert,update on public.booking_authorization_reminder_settings,public.booking_authorization_reminder_events to service_role;

-- Saving a draft always clears approval. Enabling an approved schedule is a
-- separate owner decision and has no application endpoint in this candidate.
create function public.save_booking_authorization_reminder_draft(p_business uuid,p_rules text[])
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.can_administer_financial_permissions(p_business) or not exists(
  select 1 from business_members where business_id=p_business and user_id=auth.uid() and role='owner')
 then raise exception 'Owner access required' using errcode='42501'; end if;
 if p_rules is null or not p_rules <@ array['after_24_hours','day_before_delivery','day_of_delivery','after_rental']::text[]
 then raise exception 'Invalid reminder rules' using errcode='22023'; end if;
 insert into booking_authorization_reminder_settings(business_id,rules) values(p_business,p_rules)
 on conflict(business_id) do update set rules=excluded.rules,enabled=false,approved_at=null,approved_by=null;
 update booking_authorization_reminder_events set state='suppressed' where business_id=p_business and state='pending';
end $$;
revoke all on function public.save_booking_authorization_reminder_draft(uuid,text[]) from public,anon;
grant execute on function public.save_booking_authorization_reminder_draft(uuid,text[]) to authenticated;

create function public.suppress_stale_booking_authorization_reminders()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_table_name='booking_payment_authorizations' then
  if new.status<>'requested' then
   update booking_authorization_reminder_events set state='suppressed'
   where business_id=new.business_id and authorization_id=new.id and state='pending';
  end if;
 else
  update booking_authorization_reminder_events e set state='suppressed'
   where e.business_id=new.business_id and e.booking_id=new.id and e.state='pending'
    and (new.status not in ('confirmed','paid','completed') or coalesce(new.balance_due_cents,0)<=0
     or new.payment_reconciliation_status<>'clear' or not exists(
      select 1 from booking_payment_authorizations a where a.id=e.authorization_id
       and a.business_id=new.business_id and a.status='requested' and a.booking_revision=new.updated_at
       and a.amount_cents=new.balance_due_cents));
 end if;
 return new;
end $$;
revoke all on function public.suppress_stale_booking_authorization_reminders() from public,anon,authenticated;
create trigger suppress_authorization_reminders_on_request_change after update of status on public.booking_payment_authorizations
 for each row execute function public.suppress_stale_booking_authorization_reminders();
create trigger suppress_authorization_reminders_on_booking_change after update of status,balance_due_cents,updated_at,payment_reconciliation_status on public.bookings
 for each row execute function public.suppress_stale_booking_authorization_reminders();

-- Scheduler entry point only. Delivery must recheck current consent and state,
-- issue a fresh secure link, and quarantine uncertain provider outcomes.
create function public.enqueue_booking_authorization_reminders(p_business uuid)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare cfg booking_authorization_reminder_settings; a record; rule_name text; local_today date; n integer:=0; inserted integer;
begin
 if auth.role()<>'service_role' then raise exception 'Service access required' using errcode='42501'; end if;
 update booking_authorization_reminder_events e set state='suppressed'
  where e.business_id=p_business and e.state='pending' and not exists(
   select 1 from booking_payment_authorizations req join bookings b on b.business_id=req.business_id and b.id=req.booking_id
   join booking_authorization_reminder_settings s on s.business_id=b.business_id and s.enabled and s.approved_at is not null
   where req.id=e.authorization_id and req.business_id=p_business and req.status='requested' and req.expires_at>now()
    and b.status in ('confirmed','paid','completed') and b.balance_due_cents>0 and b.payment_reconciliation_status='clear'
    and b.updated_at=req.booking_revision and b.balance_due_cents=req.amount_cents and b.final_payment_authorized_at is null
    and e.rule=any(s.rules));
 select * into cfg from booking_authorization_reminder_settings where business_id=p_business and enabled
  and approved_at is not null and approved_by is not null;
 if not found then return 0; end if;
 for a in select x.id,x.booking_id,x.created_at,b.rental_starts_at,b.rental_ends_at,b.status,
   coalesce(s.timezone,'UTC') as tz
  from booking_payment_authorizations x join bookings b on b.business_id=x.business_id and b.id=x.booking_id
  left join booking_settings s on s.business_id=b.business_id
  where x.business_id=p_business and x.status='requested' and x.expires_at>now()
   and b.status in ('confirmed','paid','completed') and b.balance_due_cents>0
   and b.payment_reconciliation_status='clear' and b.updated_at=x.booking_revision
   and b.balance_due_cents=x.amount_cents and b.final_payment_authorized_at is null
   and exists(select 1 from pg_timezone_names z where z.name=coalesce(s.timezone,'UTC'))
 loop
  local_today:=(now() at time zone a.tz)::date;
  foreach rule_name in array cfg.rules loop
   if (rule_name='after_24_hours' and now()>=a.created_at+interval '24 hours' and a.status<>'completed')
    or (rule_name='day_before_delivery' and a.rental_starts_at is not null and local_today=(a.rental_starts_at at time zone a.tz)::date-1 and a.status<>'completed')
    or (rule_name='day_of_delivery' and a.rental_starts_at is not null and local_today=(a.rental_starts_at at time zone a.tz)::date and a.status<>'completed')
    or (rule_name='after_rental' and a.status='completed' and a.rental_ends_at<=now())
   then
    insert into booking_authorization_reminder_events(business_id,booking_id,authorization_id,rule)
     values(p_business,a.booking_id,a.id,rule_name) on conflict(authorization_id,rule) do nothing;
    get diagnostics inserted=row_count; n:=n+inserted;
   end if;
  end loop;
 end loop;
 return n;
end $$;
revoke all on function public.enqueue_booking_authorization_reminders(uuid) from public,anon,authenticated;
grant execute on function public.enqueue_booking_authorization_reminders(uuid) to service_role;
commit;
