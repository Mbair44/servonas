-- New minimal registrations only. No backfill or external integrations.
begin;
create table public.business_defaults_review (
 business_id uuid primary key references public.businesses(id) on delete cascade,
 initialized_at timestamptz not null default now(),
 draft jsonb, draft_version bigint not null default 1 check(draft_version>0),
 reviewed_at timestamptz, skipped_at timestamptz,
 deposit_confirmed_at timestamptz, deposit_confirmed_by uuid references auth.users(id)
);
alter table public.business_defaults_review enable row level security;
revoke all on public.business_defaults_review from public,anon,authenticated;
grant select on public.business_defaults_review to authenticated;
create policy defaults_member_read on public.business_defaults_review for select to authenticated
 using(public.is_business_member(business_id));

-- Fingerprint canonical settings to avoid overwriting edits made in other screens.
create function public.business_defaults_fingerprint(p_business uuid) returns text
language sql stable security definer set search_path='' as $$
 select md5(jsonb_build_object(
  'timezone',(select timezone from public.businesses where id=p_business),
  'country',(select country from public.businesses where id=p_business),
  'booking',(select to_jsonb(s) from public.booking_settings s where business_id=p_business),
  'hours',(select coalesce(jsonb_agg(to_jsonb(h) order by weekday,start_time,id),'[]'::jsonb) from public.booking_availability h where business_id=p_business)
 )::text)
$$;
revoke all on function public.business_defaults_fingerprint(uuid) from public,anon,authenticated,service_role;

-- Wrap the existing idempotent provisioner under its same per-user lock.
alter function public.complete_minimal_registration(text,bigint) rename to complete_minimal_registration_previous;
revoke all on function public.complete_minimal_registration_previous(text,bigint) from public,anon,authenticated,service_role;
create function public.complete_minimal_registration(p_name text,p_expected bigint) returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); b uuid; new_business boolean;
begin
 if u is null then raise exception 'Authentication required' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,2402));
 new_business:=not exists(select 1 from public.business_members where user_id=u)
  and not exists(select 1 from public.businesses where owner_user_id=u and is_deleted=false);
 b:=public.complete_minimal_registration_previous(p_name,p_expected);
 if new_business then
  -- Keep booking disabled and financial collection unconfigured. UTC is a neutral
  -- fallback until the owner confirms a local timezone in the review screen.
  update public.businesses set timezone='UTC' where id=b;
  insert into public.booking_settings(business_id,public_slug,timezone,enabled,rental_deposit_percent,
   standard_rental_hours,allow_multi_day_rentals,additional_day_pricing_type)
  select id,slug,'UTC',false,0,24,false,'full_price' from public.businesses where id=b;
  insert into public.booking_availability(business_id,weekday,start_time,end_time,active)
   select b,d,'08:00'::time,'20:00'::time,true from generate_series(0,6) d;
  insert into public.business_inbound_sms_settings(business_id,enabled,auto_reply_enabled) values(b,false,false);
  insert into public.business_notification_preferences(business_id,google_reviews_enabled,marketing_enabled,payments_enabled)
   values(b,false,false,false);
  insert into public.business_defaults_review(business_id) values(b);
 end if;
 return b;
end $$;
revoke all on function public.complete_minimal_registration(text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.complete_minimal_registration(text,bigint) to authenticated;

create function public.review_business_defaults(p_business uuid,p_fingerprint text,p_timezone text,
 p_days smallint[],p_opens time,p_closes time,p_deposit numeric,p_confirm_deposit boolean,p_skip boolean,p_draft_version bigint)
returns void language plpgsql security definer set search_path='' as $$
declare current_hash text;
begin
 if auth.uid() is null or not exists(select 1 from public.business_members where business_id=p_business
  and user_id=auth.uid() and role in ('owner','admin')) then
  raise exception 'Workspace access denied' using errcode='42501'; end if;
 perform 1 from public.business_defaults_review where business_id=p_business and draft_version=p_draft_version for update;
 if not found then raise exception 'Defaults changed or unavailable' using errcode='40001'; end if;
 -- Lock the settings rows before comparing and writing.
 perform 1 from public.businesses where id=p_business for update;
 perform 1 from public.booking_settings where business_id=p_business for update;
 perform 1 from public.booking_availability where business_id=p_business for update;
 current_hash:=public.business_defaults_fingerprint(p_business);
 if p_fingerprint is distinct from current_hash then raise exception 'Settings changed' using errcode='40001'; end if;
 if p_skip is true then update public.business_defaults_review set skipped_at=now(),draft_version=draft_version+1 where business_id=p_business;return;end if;
 if p_timezone is null or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_timezone)
  or p_days is null or cardinality(p_days) not between 1 and 7 or array_position(p_days,null) is not null
  or not p_days <@ array[0,1,2,3,4,5,6]::smallint[] or cardinality(p_days)<>(select count(distinct d) from unnest(p_days) d)
  or p_opens is null or p_closes is null or p_opens>=p_closes or p_confirm_deposit is null
  or (p_confirm_deposit and (p_deposit is null or p_deposit not between 0 and 100 or scale(p_deposit)>2)) then
  raise exception 'Invalid settings' using errcode='22023'; end if;
 update public.businesses set timezone=p_timezone where id=p_business;
 update public.booking_settings set timezone=p_timezone,updated_at=now(),updated_by=auth.uid(),
  rental_deposit_percent=case when p_confirm_deposit then p_deposit else rental_deposit_percent end where business_id=p_business;
 delete from public.booking_availability where business_id=p_business;
 insert into public.booking_availability(business_id,weekday,start_time,end_time,active)
  select p_business,d,p_opens,p_closes,true from unnest(p_days) d;
 update public.business_defaults_review set reviewed_at=now(),skipped_at=null,draft=null,draft_version=draft_version+1,
  deposit_confirmed_at=case when p_confirm_deposit then now() else deposit_confirmed_at end,
  deposit_confirmed_by=case when p_confirm_deposit then auth.uid() else deposit_confirmed_by end where business_id=p_business;
end $$;
revoke all on function public.review_business_defaults(uuid,text,text,smallint[],time,time,numeric,boolean,boolean,bigint) from public,anon,authenticated,service_role;
grant execute on function public.review_business_defaults(uuid,text,text,smallint[],time,time,numeric,boolean,boolean,bigint) to authenticated;
-- Drafts contain suggestions only. Saving a draft never changes live settings or consent.
create function public.save_business_defaults_draft(p_business uuid,p_version bigint,p_draft jsonb) returns bigint
language plpgsql security definer set search_path='' as $$
declare v bigint;
begin
 if auth.uid() is null or not exists(select 1 from public.business_members where business_id=p_business
  and user_id=auth.uid() and role in ('owner','admin')) then raise exception 'Access denied' using errcode='42501'; end if;
 if jsonb_typeof(p_draft) is distinct from 'object' or octet_length(p_draft::text)>1024
  or not (p_draft ?& array['timezone','days','opens','closes','deposit'])
  or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_draft->>'timezone')
  or jsonb_typeof(p_draft->'days') is distinct from 'array'
  or jsonb_typeof(p_draft->'deposit') is distinct from 'number'
  or coalesce(p_draft->>'opens','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  or coalesce(p_draft->>'closes','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  or p_draft->>'opens'>=p_draft->>'closes'
  or jsonb_array_length(p_draft->'days') not between 1 and 7
  or exists(select 1 from jsonb_array_elements_text(p_draft->'days') d where d !~ '^[0-6]$')
  or (select count(distinct d) from jsonb_array_elements_text(p_draft->'days') d)<>jsonb_array_length(p_draft->'days')
  or (p_draft->>'deposit')::numeric not between 0 and 100
  then raise exception 'Invalid draft' using errcode='22023'; end if;
 update public.business_defaults_review set draft=p_draft-'confirm',draft_version=draft_version+1
  where business_id=p_business and draft_version=p_version returning draft_version into v;
 if not found then raise exception 'Draft changed' using errcode='40001'; end if;
 return v;
end $$;
revoke all on function public.save_business_defaults_draft(uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_business_defaults_draft(uuid,bigint,jsonb) to authenticated;
-- Read through an authorization check; the fingerprint carries no secret data.
create function public.get_business_defaults_review(p_business uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.business_members where business_id=p_business
  and user_id=auth.uid() and role in ('owner','admin')) then raise exception 'Workspace access denied' using errcode='42501'; end if;
 if not exists(select 1 from public.business_defaults_review where business_id=p_business) then return null; end if;
 select jsonb_build_object('timezone',b.timezone,'country',b.country,'deposit',s.rental_deposit_percent,
  'fingerprint',public.business_defaults_fingerprint(p_business),
  'days',(select coalesce(jsonb_agg(weekday order by weekday),'[]'::jsonb) from public.booking_availability where business_id=p_business and active),
  'opens',(select min(start_time)::text from public.booking_availability where business_id=p_business and active),
  'closes',(select max(end_time)::text from public.booking_availability where business_id=p_business and active),
  'uniform',(select count(distinct (start_time,end_time))<=1 from public.booking_availability where business_id=p_business and active),
  'reviewed',r.reviewed_at,'skipped',r.skipped_at,'draft',r.draft,'draft_version',r.draft_version) into result
 from public.businesses b join public.booking_settings s on s.business_id=b.id
 join public.business_defaults_review r on r.business_id=b.id where b.id=p_business;
 return result;
end $$;
revoke all on function public.get_business_defaults_review(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_business_defaults_review(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
