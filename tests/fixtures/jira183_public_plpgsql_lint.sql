-- Informational public-schema scan in the disposable Supabase database.
-- The candidate-specific lint remains the blocking gate.
set search_path=public,extensions,pg_catalog;
set statement_timeout='5min';
do $$
declare target record; issue record; checked integer:=0; errors integer:=0; warnings integer:=0; skipped integer:=0;
begin
 for target in
  select distinct p.oid::regprocedure as signature,coalesce(t.tgrelid,0)::regclass as relation
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  join pg_language l on l.oid=p.prolang
  left join pg_trigger t on t.tgfoid=p.oid and not t.tgisinternal
  where n.nspname='public' and l.lanname='plpgsql' and p.prokind='f'
   and (p.prorettype<>'trigger'::regtype or t.oid is not null)
 loop
  begin
   for issue in select * from plpgsql_check_function_tb(target.signature,target.relation)
   loop
    if issue.level='error' then
     errors:=errors+1;
     raise notice 'Public lint error: % relation % SQLSTATE %',target.signature,target.relation,issue.sqlstate;
    else warnings:=warnings+1; end if;
   end loop;
   checked:=checked+1;
  exception when others then
   skipped:=skipped+1;
   raise notice 'Public lint unavailable: % SQLSTATE %',target.signature,sqlstate;
  end;
 end loop;
 raise notice 'Public PL/pgSQL lint checked=% errors=% warnings=% skipped=%',checked,errors,warnings,skipped;
end $$;
