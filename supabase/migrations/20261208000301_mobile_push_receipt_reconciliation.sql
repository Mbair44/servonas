-- Additive receipt reconciliation proposal. Apply only after the production
-- migration ledger has been reconciled; this migration does not replay sends.
alter table public.inbound_message_push_outbox add column if not exists receipt_status text not null default 'pending' check(receipt_status in ('pending','confirmed','permanent_failure','uncertain'));
alter table public.inbound_message_push_outbox add column if not exists receipt_attempt_count integer not null default 0 check(receipt_attempt_count>=0);
alter table public.inbound_message_push_outbox add column if not exists receipt_next_attempt_at timestamptz;
alter table public.inbound_message_push_outbox add column if not exists receipt_lease_owner text;
alter table public.inbound_message_push_outbox add column if not exists receipt_lease_expires_at timestamptz;
alter table public.inbound_message_push_outbox add column if not exists receipt_checked_at timestamptz;
create index if not exists inbound_message_push_receipt_claim_idx on public.inbound_message_push_outbox(receipt_status,receipt_next_attempt_at,receipt_lease_expires_at) where status='delivered' and receipt_status in ('pending','uncertain');
create or replace function public.claim_inbound_message_push_receipts(p_limit integer,p_lease_owner text)
returns setof public.inbound_message_push_outbox language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if p_limit<1 or p_limit>100 or length(trim(p_lease_owner))<8 then raise exception 'Invalid receipt claim request' using errcode='22023'; end if;
 return query with candidates as (
  select id from public.inbound_message_push_outbox
  where status='delivered' and provider_outcome->>'ticket_id' is not null and receipt_status in ('pending','uncertain') and receipt_attempt_count<6
    and (receipt_next_attempt_at is null or receipt_next_attempt_at<=now())
    and (receipt_lease_expires_at is null or receipt_lease_expires_at<now())
  order by coalesce(receipt_next_attempt_at,delivered_at,created_at),created_at for update skip locked limit p_limit
 ) update public.inbound_message_push_outbox o
 set receipt_attempt_count=receipt_attempt_count+1,receipt_lease_owner=p_lease_owner,receipt_lease_expires_at=now()+interval '5 minutes',updated_at=now()
 from candidates where o.id=candidates.id returning o.*;
end;$$;
revoke all on function public.claim_inbound_message_push_receipts(integer,text) from public;
grant execute on function public.claim_inbound_message_push_receipts(integer,text) to service_role;
create or replace function public.complete_inbound_message_push_receipt(p_id uuid,p_lease_owner text,p_receipt_status text,p_provider_outcome jsonb,p_next_attempt_at timestamptz default null,p_deactivate_invalid_device boolean default false,p_expected_registration_updated_at timestamptz default null)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare v_business_id uuid; v_device_registration_id uuid;
begin
 if p_receipt_status not in ('confirmed','permanent_failure','uncertain') then raise exception 'Invalid receipt status' using errcode='22023'; end if;
 update public.inbound_message_push_outbox set receipt_status=p_receipt_status,receipt_next_attempt_at=p_next_attempt_at,receipt_lease_owner=null,receipt_lease_expires_at=null,receipt_checked_at=now(),updated_at=now(),provider_outcome=provider_outcome||coalesce(p_provider_outcome,'{}'::jsonb)
 where id=p_id and status='delivered' and receipt_lease_owner=p_lease_owner and receipt_lease_expires_at>now()
 returning business_id,device_registration_id into v_business_id,v_device_registration_id;
 if not found then return false; end if;
 if p_deactivate_invalid_device then
  update public.mobile_device_registrations set is_active=false,deactivated_at=now(),updated_at=now()
  where id=v_device_registration_id and business_id=v_business_id and is_active and p_expected_registration_updated_at is not null and updated_at=p_expected_registration_updated_at;
 end if;
 return true;
end;$$;
revoke all on function public.complete_inbound_message_push_receipt(uuid,text,text,jsonb,timestamptz,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.complete_inbound_message_push_receipt(uuid,text,text,jsonb,timestamptz,boolean,timestamptz) to service_role;
