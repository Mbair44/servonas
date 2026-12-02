begin;

-- Serialize released-key retries with fresh claims using the existing profile
-- row lock. A released claim must compete for capacity in the current cycle.
do $migration$
declare
  definition text := pg_get_functiondef('public.claim_manual_booking_allowance(uuid,text,uuid)'::regprocedure);
  existing_branch text := 'if found then return query select true,v_existing.id,greatest(0,10-(select count(*) from public.manual_booking_usage_ledger where business_id=p_business_id and cycle_starts_at=v_cycle and state in(''reserved'',''consumed'')),0),''idempotent''; return; end if;';
  insert_marker text := 'insert into public.manual_booking_usage_ledger(business_id,cycle_starts_at,request_key,actor_user_id,origin,state)';
begin
  if strpos(definition, existing_branch)=0 or strpos(definition, insert_marker)=0 then
    raise exception 'Unexpected manual booking allowance function definition.';
  end if;
  definition := replace(definition, existing_branch, $body$
    if found and v_existing.state in ('reserved','consumed') then
      select count(*)::integer into v_used from public.manual_booking_usage_ledger
        where business_id=p_business_id and cycle_starts_at=v_cycle and state in ('reserved','consumed');
      return query select true,v_existing.id,greatest(0,10-v_used),'idempotent';
      return;
    end if;$body$);
  definition := replace(definition, insert_marker, $body$
    if v_existing.id is not null then
      update public.manual_booking_usage_ledger
        set state='reserved',cycle_starts_at=v_cycle,finalized_at=null
        where id=v_existing.id;
      return query select true,v_existing.id,9-v_used,'reserved';
      return;
    end if;
    $body$ || insert_marker);
  execute definition;
end $migration$;

notify pgrst,'reload schema';
commit;
