\set ON_ERROR_STOP on
begin;
insert into release_drain.workers(worker) values ('rpc-fixture');
select set_config('request.jwt.claim.role','authenticated',true);
do $$ begin
 if has_function_privilege('authenticated','public.release_drain_claim(text,uuid)','execute')
 then raise exception 'Authenticated execute exposed'; end if;
 begin
  perform public.release_drain_claim('rpc-fixture','00000000-0000-0000-0000-000000000088');
  raise exception 'Role check bypassed';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.role','service_role',true);
do $$
declare g bigint;
begin
 g:=release_drain.pause();perform release_drain.ack(w.worker,g) from release_drain.workers w;
 if not release_drain.resume() then raise exception 'Resume failed'; end if;
 if not public.release_drain_claim('rpc-fixture','00000000-0000-0000-0000-000000000088') then raise exception 'RPC claim failed'; end if;
 if public.release_drain_claim('rpc-fixture','00000000-0000-0000-0000-000000000088') then raise exception 'Duplicate RPC claim'; end if;
 if not public.release_drain_finish('00000000-0000-0000-0000-000000000088','settled') then raise exception 'RPC finish failed'; end if;
end $$;
rollback;
