begin;
insert into businesses values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into employees values
 ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021',true),
 ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000022',true);
insert into business_members values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','staff'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000022','manager');
insert into jobs(id,business_id) values ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000001');
insert into assignments values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000021');
insert into bookings values ('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','confirmed',now()-interval '2 days');
insert into inventory_items values ('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000001','Castle',1,true);
insert into rental_themed_banners values ('00000000-0000-0000-0000-000000000061','00000000-0000-0000-0000-000000000001',1);
insert into booking_inventory_reservations values ('00000000-0000-0000-0000-000000000071','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000051','Castle',1,now()-interval '2 days',now()-interval '1 day');
insert into booking_themed_banner_reservations values ('00000000-0000-0000-0000-000000000081','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000061','Banner',1,now()-interval '2 days',now()-interval '1 day');
-- An overdue active rental consumes stock even beyond its scheduled end.
do $$ begin
 begin perform public.assert_rental_resource_available_except('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000051',1,now()+interval '1 day',now()+interval '2 days',60,null);
 raise exception 'overdue inventory released'; exception when raise_exception then
 if sqlerrm='overdue inventory released' then raise; end if; end;
 if public.themed_banner_available_quantity('00000000-0000-0000-0000-000000000061',now()+interval '1 day',now()+interval '2 days')<>0 then raise exception 'overdue banner released'; end if;
end $$;
insert into bookings values ('00000000-0000-0000-0000-000000000099','00000000-0000-0000-0000-000000000001',null,'confirmed',now()+interval '1 day');
-- Direct ledger writes must also respect overdue custody.
do $$ begin
 begin
  insert into booking_inventory_reservations values ('00000000-0000-0000-0000-000000000072','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000099','00000000-0000-0000-0000-000000000051','Castle',1,now()+interval '1 day',now()+interval '2 days');
  raise exception 'direct oversell accepted';
 exception when raise_exception then if sqlerrm='direct oversell accepted' then raise; end if; end;
end $$;
update bookings set status='completed' where id='00000000-0000-0000-0000-000000000041';
do $$ begin
 if not exists(select 1 from rental_return_holds) then raise exception 'completion hold missing'; end if;
 if public.themed_banner_available_quantity('00000000-0000-0000-0000-000000000061',now()+interval '1 day',now()+interval '2 days')<>0 then raise exception 'completed banner released'; end if;
end $$;
set local role anon;
do $$ begin
 begin perform public.rental_return_context('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031'); raise exception 'anonymous allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000099',true);
do $$ begin
 begin perform public.rental_return_context('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031'); raise exception 'cross tenant allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000021',true);
do $$ declare c jsonb; r jsonb; items jsonb; begin
 c:=public.rental_return_context('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031');
 if jsonb_array_length(c->'manifest')<>2 then raise exception 'manifest incomplete'; end if;
 items:='[{"key":"inventory:00000000-0000-0000-0000-000000000051","returned":0,"damaged":1,"missing":0},{"key":"banner:00000000-0000-0000-0000-000000000061","returned":1,"damaged":0,"missing":0}]'::jsonb;
 -- Reject inconsistent partial counts and preserve custody for missing items.
 begin
  perform public.record_rental_return('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000095',c->>'fingerprint','exception',
   '[{"key":"inventory:00000000-0000-0000-0000-000000000051","returned":0,"damaged":0,"missing":2},{"key":"banner:00000000-0000-0000-0000-000000000061","returned":1,"damaged":0,"missing":0}]'::jsonb);
  raise exception 'invalid partial count accepted';
 exception when invalid_parameter_value then null; end;
 perform public.record_rental_return('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000096',c->>'fingerprint','exception',
  '[{"key":"inventory:00000000-0000-0000-0000-000000000051","returned":0,"damaged":0,"missing":1},{"key":"banner:00000000-0000-0000-0000-000000000061","returned":1,"damaged":0,"missing":0}]'::jsonb);
 r:=public.record_rental_return('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000091',c->>'fingerprint','exception',items);
 r:=public.record_rental_return('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000091',c->>'fingerprint','exception',items);
 if r->>'replayed'<>'true' then raise exception 'replay failed'; end if;
 begin perform public.record_rental_return('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000091','stale','exception',items); raise exception 'key conflict accepted'; exception when unique_violation then null; end;
 begin perform public.record_rental_return('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000092',c->>'fingerprint','returned'); raise exception 'technician bypassed exception'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
 if public.themed_banner_available_quantity('00000000-0000-0000-0000-000000000061',now()+interval '1 day',now()+interval '2 days')<>0 then raise exception 'exception released inventory'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000022',true);
do $$ declare c jsonb; begin
 c:=public.rental_return_context('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031');
 perform public.record_rental_return('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000093',c->>'fingerprint','returned',null,'Inspected and repaired');
 begin perform public.record_rental_return('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000094',c->>'fingerprint','returned'); raise exception 'duplicate return allowed'; exception when unique_violation then null; end;
end $$;
reset role;
do $$ begin
 perform public.assert_rental_resource_available_except('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000051',1,now()+interval '1 day',now()+interval '2 days',60,null);
 if public.themed_banner_available_quantity('00000000-0000-0000-0000-000000000061',now()+interval '1 day',now()+interval '2 days')<>1 then raise exception 'verified banner not released'; end if;
 begin update booking_inventory_reservations set quantity=2; raise exception 'evidence invalidated'; exception when check_violation then null; end;
end $$;
rollback;
select 'PASS: rental return custody' as result;
