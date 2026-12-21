begin;

-- A reservation is committed before contacting Twilio. An unresolved reservation
-- must be investigated; it must never be sent again automatically.
create unique index if not exists business_twilio_accounts_business_sid_unique
 on public.business_twilio_accounts(business_id,twilio_subaccount_sid);
create table public.tenant_sms_send_receipts (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 account_sid text not null check(account_sid ~ '^AC[0-9A-Za-z]{32}$'),
 source_type text not null,
 source_id text not null,
 payload_hash text not null,
 recipient text not null,
 customer_id uuid references public.customers(id) on delete set null,
 body text not null check(length(body)<=1600),
 attachment_ids uuid[] not null default '{}',
 customer_facing boolean not null default true,
 message_sid text check(message_sid is null or message_sid ~ '^(SM|MM)[0-9A-Za-z]{32}$'),
 state text not null default 'reserved' check(state in ('reserved','accepted','rejected','pending','reconciled')),
 failure_stage text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(business_id,source_type,source_id),
 unique(account_sid,message_sid),
 foreign key(business_id,account_sid) references public.business_twilio_accounts(business_id,twilio_subaccount_sid)
);
alter table public.tenant_sms_send_receipts enable row level security;
revoke all on public.tenant_sms_send_receipts from anon,authenticated;
grant select,insert,update,delete on public.tenant_sms_send_receipts to service_role;
create index tenant_sms_receipts_pending_idx on public.tenant_sms_send_receipts(business_id,created_at)
 where state in ('reserved','accepted','pending');

-- Link attachments in the order sent. Their upload ordinals belong to separate
-- upload requests and can be identical. All history and attachment changes roll
-- back together if any attachment fails validation.
create function public.persist_tenant_sms_history(
 p_business_id uuid,p_sid text,p_customer_id uuid,p_recipient text,p_body text,
 p_status text,p_source_type text,p_sent_at timestamptz,p_attachments uuid[]
) returns uuid language plpgsql security invoker set search_path='' as $$
declare v_id uuid; v_count integer; v_attachment uuid; v_ordinal integer := 0;
begin
 if p_customer_id is not null and not exists(select 1 from public.customers where id=p_customer_id and business_id=p_business_id) then
  raise exception 'customer tenant mismatch';
 end if;
 insert into public.customer_messages(business_id,customer_id,counterparty_phone_e164,direction,provider,
  provider_message_id,body,status,source_type,sent_at,created_at,updated_at)
 values(p_business_id,p_customer_id,p_recipient,'outbound','twilio',p_sid,p_body,p_status,p_source_type,p_sent_at,p_sent_at,now())
 on conflict(provider,provider_message_id) do update set
  status=case
   when customer_messages.status='read' then customer_messages.status
   when customer_messages.status in ('delivered','failed','undelivered') and excluded.status<>'read' then customer_messages.status
   when customer_messages.status='sent' and excluded.status in ('accepted','queued','sending','scheduled') then customer_messages.status
   else excluded.status end,
  updated_at=now()
 where customer_messages.business_id=p_business_id and customer_messages.direction='outbound'
 returning id into v_id;
 if v_id is null then raise exception 'message tenant mismatch'; end if;
 if cardinality(p_attachments)>10 or cardinality(p_attachments)<>(select count(distinct x) from unnest(p_attachments) x) then
  raise exception 'invalid attachment list';
 end if;
 select count(*) into v_count from public.customer_message_attachments
 where business_id=p_business_id and id=any(p_attachments) and direction='outbound'
 and (message_id is null or message_id=v_id);
 if v_count<>cardinality(p_attachments) then raise exception 'attachment tenant or message mismatch'; end if;
 update public.customer_message_attachments set message_id=null
 where business_id=p_business_id and id=any(p_attachments) and message_id=v_id;
 foreach v_attachment in array p_attachments loop
  update public.customer_message_attachments set message_id=v_id,ordinal=v_ordinal,
   processing_status='ready',updated_at=now()
  where business_id=p_business_id and id=v_attachment;
  v_ordinal:=v_ordinal+1;
 end loop;
 return v_id;
end $$;
revoke all on function public.persist_tenant_sms_history(uuid,text,uuid,text,text,text,text,timestamptz,uuid[]) from public,anon,authenticated;
grant execute on function public.persist_tenant_sms_history(uuid,text,uuid,text,text,text,text,timestamptz,uuid[]) to service_role;
notify pgrst,'reload schema';
commit;
