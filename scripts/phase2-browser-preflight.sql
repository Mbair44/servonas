\set ON_ERROR_STOP on
-- Called only through the loopback connection to the generated CI stack.
begin;
do $$
begin
 if current_database()<>'postgres' or current_user<>'postgres' or pg_is_in_recovery() then
  raise exception 'Unexpected disposable database identity';
 end if;
 if (select count(*) from public.secure_foundation_rollout_control where id=true and paused=true)<>1 then
  raise exception 'Expected a freshly migrated, paused rollout control';
 end if;
 update public.secure_foundation_rollout_control set paused=false where id=true;
 if (select count(*) from public.secure_foundation_rollout_control where id=true and paused=false)<>1 then
  raise exception 'Disposable rollout control did not unpause';
 end if;
end $$;
commit;
\echo 'PASS: disposable postgres database and unpaused browser rollout verified'
