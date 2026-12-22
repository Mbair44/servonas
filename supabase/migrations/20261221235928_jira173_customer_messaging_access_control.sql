-- Local review candidate. Production execution requires separate approval.
begin;
create or replace function public.can_access_customer_messaging(p_business_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select auth.uid() is not null
 and exists(select 1 from public.businesses b where b.id=p_business_id and not b.is_deleted
   and (b.owner_user_id=auth.uid() or public.has_business_role(p_business_id,array['owner','admin','manager'])))
 and not exists(select 1 from public.employees e where e.business_id=p_business_id
   and e.auth_user_id=auth.uid() and not e.is_active);
$$;
revoke all on function public.can_access_customer_messaging(uuid) from public,anon;
grant execute on function public.can_access_customer_messaging(uuid) to authenticated,service_role;

drop policy if exists "members read customer messages" on public.customer_messages;
create policy "members read customer messages" on public.customer_messages for select to authenticated
 using(public.can_access_customer_messaging(business_id));
drop policy if exists "managers manage customer messages" on public.customer_messages;
-- All mutations go through the canonical server-side sender/read-state service.
revoke all on public.customer_messages from anon,authenticated;
grant select on public.customer_messages to authenticated;
drop policy if exists "members read customer message attachments" on public.customer_message_attachments;
create policy "members read customer message attachments" on public.customer_message_attachments for select to authenticated
 using(public.can_access_customer_messaging(business_id));
drop policy if exists "managers manage customer message attachments" on public.customer_message_attachments;
revoke all on public.customer_message_attachments from anon,authenticated;
grant select on public.customer_message_attachments to authenticated;

-- Restrictive guards also constrain any other permissive policies on these objects.
create policy "customer messaging role guard" on public.customer_messages as restrictive for select to authenticated
 using(public.can_access_customer_messaging(business_id));
create policy "customer attachment role guard" on public.customer_message_attachments as restrictive for select to authenticated
 using(public.can_access_customer_messaging(business_id));
drop policy if exists "members read customer message media" on storage.objects;
create policy "members read customer message media" on storage.objects for select to authenticated
 using(case when bucket_id='customer-message-media' and (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 then public.can_access_customer_messaging(((storage.foldername(name))[1])::uuid) else false end);
-- Direct Storage writes cannot create or replace attachments. The server issues
-- non-upsert, path-bound signed uploads after checking authorization.
-- Existing anonymous policies may permit other buckets. Exclude this bucket explicitly.
create policy "customer media anonymous guard" on storage.objects as restrictive for all to anon
 using(bucket_id <> 'customer-message-media') with check(bucket_id <> 'customer-message-media');
create policy "customer media role guard" on storage.objects as restrictive for select to authenticated
 using(case when bucket_id <> 'customer-message-media' then true
 when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 then public.can_access_customer_messaging(((storage.foldername(name))[1])::uuid)
  and exists(select 1 from public.customer_message_attachments a
    where a.business_id=((storage.foldername(name))[1])::uuid and a.storage_path=name and a.processing_status='ready')
 else false end);
create policy "customer media insert guard" on storage.objects as restrictive for insert to authenticated
 with check(bucket_id <> 'customer-message-media');
create policy "customer media update guard" on storage.objects as restrictive for update to authenticated
 using(bucket_id <> 'customer-message-media') with check(bucket_id <> 'customer-message-media');
create policy "customer media delete guard" on storage.objects as restrictive for delete to authenticated
 using(bucket_id <> 'customer-message-media');

-- Match the canonical conversation model for inbound messages without a customer ID.
create or replace function public.mobile_customer_message_groups(p_business_id uuid)
returns table(message_id uuid,conversation_key text)
language sql stable security invoker set search_path=public as $$
 with scoped as (
  select id,customer_id,regexp_replace(counterparty_phone_e164,'[^0-9]','','g') digits
  from public.customer_messages where business_id=p_business_id
   and public.can_access_customer_messaging(p_business_id)
 ), normalized as (
  select id,customer_id,case when length(digits)=10 then '+1'||digits else '+'||digits end phone from scoped
 ), owners as (
  select phone,min(customer_id::text)::uuid customer_id from normalized
  where customer_id is not null group by phone having count(distinct customer_id)=1
 )
 select n.id,case when coalesce(n.customer_id,o.customer_id) is not null
  then 'customer:'||coalesce(n.customer_id,o.customer_id)::text else 'phone:'||n.phone end
 from normalized n left join owners o on o.phone=n.phone;
$$;
revoke all on function public.mobile_customer_message_groups(uuid) from public,anon;
grant execute on function public.mobile_customer_message_groups(uuid) to authenticated;

create or replace function public.mobile_customer_conversation_messages(
 p_business_id uuid,p_key text,p_before_at timestamptz default null,p_before_id uuid default null,p_limit integer default 51
) returns setof public.customer_messages language sql stable security invoker set search_path=public as $$
 select m.* from public.customer_messages m
 join public.mobile_customer_message_groups(p_business_id) g on g.message_id=m.id
 where m.business_id=p_business_id and g.conversation_key=p_key
 and (p_before_at is null or (m.created_at,m.id)<(p_before_at,p_before_id))
 order by m.created_at desc,m.id desc limit least(greatest(p_limit,1),101);
$$;
revoke all on function public.mobile_customer_conversation_messages(uuid,text,timestamptz,uuid,integer) from public,anon;
grant execute on function public.mobile_customer_conversation_messages(uuid,text,timestamptz,uuid,integer) to authenticated;

-- Search and unread filtering apply before pagination. The count is independent of filters.
create or replace function public.mobile_search_customer_conversations(
 p_business_id uuid,p_query text default '',p_unread boolean default false,
 p_before_at timestamptz default null,p_before_id uuid default null,p_limit integer default 26
) returns table(conversation_key text,display_name text,phone_number text,latest_preview text,
 latest_at timestamptz,latest_id uuid,latest_direction text,unread_count bigint)
language sql stable security invoker set search_path=public as $$
 with scoped as (
  select m.*,coalesce(m.sent_at,m.received_at,m.created_at) occurred_at,g.conversation_key k
  from public.customer_messages m join public.mobile_customer_message_groups(p_business_id) g on g.message_id=m.id
  where m.business_id=p_business_id
 ), grouped as (
  select k,count(*) filter(where direction='inbound' and read_at is null) unread
  from scoped group by k
 ), latest as (
  select distinct on(k) * from scoped order by k,occurred_at desc,id desc
 )
 select l.k,coalesce(nullif(c.company_name,''),nullif(concat_ws(' ',c.first_name,c.last_name),''),l.counterparty_phone_e164),
 l.counterparty_phone_e164,l.body,l.occurred_at,l.id,l.direction,g.unread
 from latest l join grouped g on g.k=l.k
 left join public.customers c on c.id=case when l.k like 'customer:%' then substring(l.k from 10)::uuid else null end and c.business_id=p_business_id
 where (not p_unread or g.unread>0)
 and (coalesce(p_query,'')='' or position(lower(p_query) in lower(
  coalesce(c.company_name,'')||' '||coalesce(c.first_name,'')||' '||coalesce(c.last_name,'')||' '||l.counterparty_phone_e164))>0
  or (length(regexp_replace(p_query,'[^0-9]','','g'))>=3 and
   position(regexp_replace(p_query,'[^0-9]','','g') in regexp_replace(l.counterparty_phone_e164,'[^0-9]','','g'))>0))
 and (p_before_at is null or (l.occurred_at,l.id)<(p_before_at,p_before_id))
 order by l.occurred_at desc,l.id desc limit least(greatest(p_limit,1),51);
$$;
revoke all on function public.mobile_search_customer_conversations(uuid,text,boolean,timestamptz,uuid,integer) from public,anon;
grant execute on function public.mobile_search_customer_conversations(uuid,text,boolean,timestamptz,uuid,integer) to authenticated;

create or replace function public.mobile_customer_unread_count(p_business_id uuid)
returns bigint language sql stable security invoker set search_path=public as $$
 select count(distinct g.conversation_key) from public.customer_messages m
 join public.mobile_customer_message_groups(p_business_id) g on g.message_id=m.id
 where m.business_id=p_business_id and m.direction='inbound' and m.read_at is null;
$$;
revoke all on function public.mobile_customer_unread_count(uuid) from public,anon;
grant execute on function public.mobile_customer_unread_count(uuid) to authenticated;
-- Retain the distributed client's existing list RPC signature.
create or replace function public.mobile_list_customer_conversations(
 p_business_id uuid,p_before_at timestamptz default null,p_before_id uuid default null,p_limit integer default 25
) returns table(conversation_key text,display_name text,phone_number text,latest_preview text,latest_at timestamptz,latest_id uuid,latest_direction text,unread_count bigint)
language sql stable security definer set search_path=public as $$
 select * from public.mobile_search_customer_conversations(p_business_id,'',false,p_before_at,p_before_id,least(greatest(p_limit,1),51));
$$;
revoke all on function public.mobile_list_customer_conversations(uuid,timestamptz,uuid,integer) from public,anon;
grant execute on function public.mobile_list_customer_conversations(uuid,timestamptz,uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
