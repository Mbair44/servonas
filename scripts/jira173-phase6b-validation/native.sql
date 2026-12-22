\set ON_ERROR_STOP on
-- Disposable PostgreSQL database only. Fixture and migrations are loaded by the runner.
create function public.test_id(n integer) returns uuid language sql immutable as $$
 select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
insert into businesses values(test_id(20),'Office',test_id(1),false),(test_id(21),'Other',test_id(8),false);
insert into business_members values
 (test_id(20),test_id(1),'owner'),(test_id(20),test_id(2),'admin'),
 (test_id(20),test_id(3),'manager'),(test_id(20),test_id(4),'staff'),
 (test_id(20),test_id(5),'staff'),(test_id(20),test_id(6),'manager'),
 (test_id(21),test_id(8),'owner');
insert into businesses values(test_id(22),'Owned without membership',test_id(9),false);
insert into employees values(test_id(36),test_id(20),test_id(6),false);
insert into customers(id,business_id,first_name,phone) values
 (test_id(60),test_id(20),'One','+16025550123'),(test_id(62),test_id(21),'Other','+16025550125');
insert into customer_messages(id,business_id,customer_id,counterparty_phone_e164,direction,body,status,source_type)
 values(test_id(80),test_id(20),test_id(60),'+16025550123','inbound','one','received','inbound_sms'),
 (test_id(82),test_id(21),test_id(62),'+16025550125','inbound','other','received','inbound_sms');
insert into customer_message_attachments(business_id,message_id,storage_path,processing_status)
 values(test_id(20),test_id(80),test_id(20)::text||'/ready.jpg','ready'),
 (test_id(20),test_id(80),test_id(20)::text||'/draft.jpg','pending');
insert into storage.objects(bucket_id,name) values
 ('customer-message-media',test_id(20)::text||'/ready.jpg'),
 ('customer-message-media',test_id(20)::text||'/draft.jpg'),
 ('customer-message-media',test_id(21)::text||'/other.jpg');
grant execute on function test_id(integer) to authenticated;
set role authenticated;
do $$
declare n integer; allowed boolean; cnt integer;
begin
 for n in 1..8 loop
  perform set_config('request.jwt.claims',json_build_object('sub',test_id(n))::text,false);
  allowed := n in (1,2,3);
  if can_access_customer_messaging(test_id(20)) is distinct from allowed then raise exception 'role % predicate',n; end if;
  select count(*) into cnt from customer_messages where business_id=test_id(20);
  if cnt <> (case when allowed then 1 else 0 end) then raise exception 'role % messages',n; end if;
  select count(*) into cnt from storage.objects where bucket_id='customer-message-media';
  if cnt <> (case when allowed then 1 else 0 end) then raise exception 'role % storage',n; end if;
  select count(*) into cnt from mobile_search_customer_conversations(test_id(20));
  if cnt <> (case when allowed then 1 else 0 end) then raise exception 'role % search',n; end if;
  if has_table_privilege(current_user,'customer_messages','INSERT') or
     has_table_privilege(current_user,'customer_messages','UPDATE') or
     has_table_privilege(current_user,'customer_messages','DELETE') or
     has_table_privilege(current_user,'customer_message_attachments','INSERT') or
     has_table_privilege(current_user,'customer_message_attachments','UPDATE') or
     has_table_privilege(current_user,'customer_message_attachments','DELETE') then raise exception 'direct mutation grant'; end if;
 end loop;
 perform set_config('request.jwt.claims',json_build_object('sub',test_id(9))::text,false);
 if not can_access_customer_messaging(test_id(22)) then raise exception 'canonical owner denied'; end if;
end$$;
reset role;
delete from business_members where business_id=test_id(20) and user_id=test_id(3);
set role authenticated;
select set_config('request.jwt.claims',json_build_object('sub',test_id(3))::text,false);
do $$begin
 if can_access_customer_messaging(test_id(20)) then raise exception 'revoked membership'; end if;
end$$;
reset role;
set role anon;
do $$declare n integer; begin
 select count(*) into n from storage.objects where bucket_id='customer-message-media';
 if n<>0 then raise exception 'anonymous storage read'; end if;
 begin
  insert into storage.objects(bucket_id,name) values('customer-message-media','unauthorized');
  raise exception 'anonymous storage insert allowed';
 exception when insufficient_privilege then null; end;
end$$;
reset role;
\echo Native PostgreSQL authorization checks passed
