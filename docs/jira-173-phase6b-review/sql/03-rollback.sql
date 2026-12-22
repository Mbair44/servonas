-- Emergency rollback proposal. Restores broad technician/member access. Requires separate owner approval.
-- Run only after checking current policies and dependencies. Defaults to ROLLBACK.
begin;
drop policy if exists "customer messaging role guard" on public.customer_messages;
drop policy if exists "customer attachment role guard" on public.customer_message_attachments;
drop policy if exists "customer media anonymous guard" on storage.objects;
drop policy if exists "customer media role guard" on storage.objects;
drop policy if exists "customer media insert guard" on storage.objects;
drop policy if exists "customer media update guard" on storage.objects;
drop policy if exists "customer media delete guard" on storage.objects;
-- Restore the observed baseline table grants for emergency rollback only.
grant all on public.customer_messages,public.customer_message_attachments to anon,authenticated;
drop policy if exists "members read customer messages" on public.customer_messages;
create policy "members read customer messages" on public.customer_messages for select to authenticated
 using(public.is_business_member(business_id) or public.is_active_business_technician(business_id));
drop policy if exists "managers manage customer messages" on public.customer_messages;
create policy "managers manage customer messages" on public.customer_messages for all to authenticated
 using(public.has_business_role(business_id,array['owner','admin','manager'])) with check(public.has_business_role(business_id,array['owner','admin','manager']));
drop policy if exists "members read customer message attachments" on public.customer_message_attachments;
create policy "members read customer message attachments" on public.customer_message_attachments for select to authenticated
 using(public.is_business_member(business_id) or public.is_active_business_technician(business_id));
drop policy if exists "managers manage customer message attachments" on public.customer_message_attachments;
create policy "managers manage customer message attachments" on public.customer_message_attachments for all to authenticated
 using(public.has_business_role(business_id,array['owner','admin','manager'])) with check(public.has_business_role(business_id,array['owner','admin','manager']));
drop policy if exists "members read customer message media" on storage.objects;
create policy "members read customer message media" on storage.objects for select to authenticated
 using(bucket_id='customer-message-media' and (public.is_business_member(((storage.foldername(name))[1])::uuid) or public.is_active_business_technician(((storage.foldername(name))[1])::uuid)));
create or replace function public.mobile_list_customer_conversations(
 p_business_id uuid,p_before_at timestamptz default null,p_before_id uuid default null,p_limit integer default 25
) returns table(conversation_key text,display_name text,phone_number text,latest_preview text,latest_at timestamptz,latest_id uuid,latest_direction text,unread_count bigint)
language sql stable security definer set search_path=public as $$
 with scoped as (
  select m.*,coalesce(m.received_at,m.sent_at,m.created_at) as occurred_at,
   case when m.customer_id is not null then 'customer:'||m.customer_id::text else 'phone:'||m.counterparty_phone_e164 end as conversation_key
  from public.customer_messages m where m.business_id=p_business_id
 ), grouped as (
  select conversation_key,max(occurred_at) latest_at,count(*) filter(where direction='inbound' and read_at is null) unread_count
  from scoped group by conversation_key
 ), latest as (
  select distinct on (s.conversation_key) s.conversation_key,s.id,s.counterparty_phone_e164,s.body,s.direction,s.occurred_at,s.customer_id
  from scoped s order by s.conversation_key,s.occurred_at desc,s.id desc
 )
 select l.conversation_key,coalesce(c.company_name,nullif(concat_ws(' ',c.first_name,c.last_name),''),l.counterparty_phone_e164),l.counterparty_phone_e164,l.body,g.latest_at,l.id,l.direction,g.unread_count
 from grouped g join latest l on l.conversation_key=g.conversation_key left join public.customers c on c.id=l.customer_id and c.business_id=p_business_id
 where (public.has_business_role(p_business_id,array['owner','admin','manager']) or public.is_active_business_technician(p_business_id))
  and (p_before_at is null or (g.latest_at,l.id)<(p_before_at,p_before_id))
 order by g.latest_at desc,l.id desc limit least(greatest(p_limit,1),51)
$$;

drop function if exists public.mobile_customer_conversation_messages(uuid,text,timestamptz,uuid,integer);
drop function if exists public.mobile_customer_unread_count(uuid);
drop function if exists public.mobile_search_customer_conversations(uuid,text,boolean,timestamptz,uuid,integer);
drop function if exists public.mobile_customer_message_groups(uuid);
drop function if exists public.can_access_customer_messaging(uuid);
notify pgrst,'reload schema';
rollback;
