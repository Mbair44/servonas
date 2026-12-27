-- Optional application bridge. Install only after review of worker-drain.sql.
-- No public or authenticated-user access. This does not register workers.
begin;
create function public.release_drain_claim(p_worker text,p_claim uuid) returns boolean
language plpgsql security definer set search_path=pg_catalog,release_drain as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 return release_drain.claim(p_worker,p_claim);
end $$;
create function public.release_drain_finish(p_claim uuid,p_state text) returns boolean
language plpgsql security definer set search_path=pg_catalog,release_drain as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 return release_drain.finish(p_claim,p_state);
end $$;
revoke all on function public.release_drain_claim(text,uuid),public.release_drain_finish(uuid,text) from public,anon,authenticated;
grant execute on function public.release_drain_claim(text,uuid),public.release_drain_finish(uuid,text) to service_role;
commit;

-- Register known cron routes. Remain paused until an approved release procedure resumes them.
insert into release_drain.workers(worker) values
 ('ad-spend-backfill'),
 ('booking-authorized-collection'),
 ('customer-imports'),
 ('customer-message-media'),
 ('customer-message-media-cleanup'),
 ('dispatch'),
 ('financial'),
 ('google-ads-spend'),
 ('google-reviews'),
 ('messages'),
 ('meta-ads-spend'),
 ('mobile-inbound-push'),
 ('mobile-inbound-push-receipts'),
 ('platform-fee-reconciliation'),
 ('recruiting-emails'),
 ('rental-image-cleanup'),
 ('smart-upsells'),
 ('stripe-tax-lifecycle');
