\set ON_ERROR_STOP on
begin;
insert into release_drain.workers(worker) values ('collection'),('webhook');
do $$
declare g bigint;
begin
 if release_drain.claim('collection','00000000-0000-0000-0000-000000000001') then raise exception 'initial pause bypassed'; end if;
 g:=release_drain.pause();
 perform release_drain.ack('collection',g); perform release_drain.ack('webhook',g);
 if not release_drain.drained() or not release_drain.resume() then raise exception 'initial drain failed'; end if;
 if not release_drain.claim('collection','00000000-0000-0000-0000-000000000001') then raise exception 'claim failed'; end if;
 if release_drain.claim('collection','00000000-0000-0000-0000-000000000001') then raise exception 'duplicate claim'; end if;
 g:=release_drain.pause();
 if release_drain.ack('collection',g-1) then raise exception 'stale ack'; end if;
 perform release_drain.ack('collection',g); perform release_drain.ack('webhook',g);
 if release_drain.drained() or release_drain.resume() then raise exception 'active claim ignored'; end if;
 if release_drain.claim('webhook','00000000-0000-0000-0000-000000000002') then raise exception 'paused claim'; end if;
 perform release_drain.finish('00000000-0000-0000-0000-000000000001','unknown');
 if release_drain.drained() or release_drain.resume() then raise exception 'unknown outcome ignored'; end if;
 if not release_drain.resolve_unknown('00000000-0000-0000-0000-000000000001','synthetic-provider-review') then raise exception 'review failed'; end if;
 if not release_drain.drained() or not release_drain.resume() then raise exception 'review did not unblock'; end if;
 if not exists(select 1 from release_drain.review where evidence_ref='synthetic-provider-review') then raise exception 'review audit missing'; end if;
end $$;
rollback;
