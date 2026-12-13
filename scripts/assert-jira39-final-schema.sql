do $assert$
declare
  v_table_name text;
  v_column_name text;
  policy_name text;
  trigger_name text;
  v_identity text;
  rel oid;
  fn oid;
  definition text;
  expected_predicate text := 'public.has_business_role(business_id,array[''owner'',''admin'',''manager''])';
begin
  foreach v_table_name in array array[
    'booking_amendment_financial_snapshots',
    'booking_amendment_refund_intents',
    'booking_amendment_fulfillment_revisions',
    'booking_amendment_financial_adjustments'
  ] loop
    rel := to_regclass('public.' || v_table_name);
    if rel is null then raise exception 'Required Jira #39 table missing: %', v_table_name; end if;
    if not (select relrowsecurity from pg_class where oid=rel) then
      raise exception 'RLS is disabled for %', v_table_name;
    end if;
  end loop;

  foreach v_column_name in array array[
    'business_id','amendment_id','revision_id','booking_id','financial_fingerprint',
    'original_setup_snapshot','proposed_setup_snapshot','original_financial_snapshot',
    'proposed_financial_snapshot','tax_snapshot'
  ] loop
    if not exists(select 1 from information_schema.columns c where c.table_schema='public' and c.table_name='booking_amendment_financial_snapshots' and c.column_name=v_column_name) then
      raise exception 'Required financial evidence column missing: %', v_column_name;
    end if;
  end loop;
  foreach v_column_name in array array['business_id','amendment_id','revision_id','booking_id','payment_id','allocation_cents','provider','provider_idempotency_key','status'] loop
    if not exists(select 1 from information_schema.columns c where c.table_schema='public' and c.table_name='booking_amendment_refund_intents' and c.column_name=v_column_name) then
      raise exception 'Required refund evidence column missing: %', v_column_name;
    end if;
  end loop;
  foreach v_column_name in array array['business_id','amendment_id','revision_id','booking_id','fulfillment_snapshot','status'] loop
    if not exists(select 1 from information_schema.columns c where c.table_schema='public' and c.table_name='booking_amendment_fulfillment_revisions' and c.column_name=v_column_name) then
      raise exception 'Required fulfillment evidence column missing: %', v_column_name;
    end if;
  end loop;
  foreach v_column_name in array array['business_id','amendment_id','revision_id','booking_id','additional_amount_due_cents','collected_overpayment_cents','adjustment_snapshot'] loop
    if not exists(select 1 from information_schema.columns c where c.table_schema='public' and c.table_name='booking_amendment_financial_adjustments' and c.column_name=v_column_name) then
      raise exception 'Required financial adjustment column missing: %', v_column_name;
    end if;
  end loop;

  foreach v_table_name in array array['booking_amendment_financial_snapshots','booking_amendment_refund_intents','booking_amendment_fulfillment_revisions','booking_amendment_financial_adjustments'] loop
    rel := to_regclass('public.' || v_table_name);
    if not exists(select 1 from pg_constraint where conrelid=rel and contype='f'
      and pg_get_constraintdef(oid) like 'FOREIGN KEY (business_id, amendment_id, revision_id, booking_id) REFERENCES %booking_amendment_revisions(business_id, amendment_id, id, booking_id)%') then
      raise exception 'Required tenant scoped revision/booking FK missing on %', v_table_name;
    end if;
  end loop;
  if not exists(select 1 from pg_constraint where conrelid='public.booking_amendment_financial_snapshots'::regclass and contype='c' and pg_get_constraintdef(oid) like '%financial_fingerprint%64%') then
    raise exception 'Financial fingerprint format constraint missing';
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.booking_amendment_refund_intents'::regclass and contype='u' and pg_get_constraintdef(oid) like '%provider_idempotency_key%') then
    raise exception 'Refund idempotency uniqueness constraint missing';
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.booking_amendment_financial_adjustments'::regclass and contype='c' and pg_get_constraintdef(oid) like '%additional_amount_due_cents%') then
    raise exception 'Nonnegative financial due constraint missing';
  end if;

  foreach policy_name in array array[
    'amendment financial evidence staff read',
    'amendment refund evidence staff read',
    'amendment fulfillment evidence staff read',
    'amendment adjustments staff read'
  ] loop
    select p.polrelid, pg_get_expr(p.polqual,p.polrelid) into rel, definition
    from pg_policy p where p.polname=policy_name and p.polrelid in (
      'public.booking_amendment_financial_snapshots'::regclass,
      'public.booking_amendment_refund_intents'::regclass,
      'public.booking_amendment_fulfillment_revisions'::regclass,
      'public.booking_amendment_financial_adjustments'::regclass
    );
    if rel is null or definition is null
       or regexp_replace(replace(replace(lower(definition),'public.',''),'::text',''),'[[:space:]()]','','g')
          <> regexp_replace(replace(lower(expected_predicate),'public.',''),'[[:space:]()]','','g') then
      raise exception 'Expected tenant staff read policy missing or predicate changed: % (%).', policy_name, definition;
    end if;
    if not exists(select 1 from pg_policy p where p.polrelid=rel and p.polname=policy_name and p.polcmd='r' and p.polroles=array[(select oid from pg_roles where rolname='authenticated')]) then
      raise exception 'Policy % has unexpected command or role', policy_name;
    end if;
  end loop;
  foreach v_table_name in array array['booking_amendment_financial_snapshots','booking_amendment_refund_intents','booking_amendment_fulfillment_revisions','booking_amendment_financial_adjustments'] loop
    if (select count(*) from pg_policy where polrelid=to_regclass('public.'||v_table_name))<>1 then
      raise exception 'Unexpected additional authorization policy on %', v_table_name;
    end if;
    rel:=to_regclass('public.'||v_table_name);
    if has_table_privilege('authenticated',rel,'INSERT') or has_table_privilege('authenticated',rel,'UPDATE') or has_table_privilege('authenticated',rel,'DELETE')
       or has_table_privilege('service_role',rel,'INSERT') or has_table_privilege('service_role',rel,'UPDATE') or has_table_privilege('service_role',rel,'DELETE') then
      raise exception 'Evidence table has unintended direct write grants: %', v_table_name;
    end if;
  end loop;

  foreach v_identity in array array[
    'public.create_assisted_bundle_booking_v1(uuid,uuid,jsonb,jsonb,uuid,jsonb,jsonb,jsonb,integer,integer,integer,integer)',
    'public.create_ticket39_setup_amendment_proposal(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text)',
    'public.persist_booking_amendment_financial_snapshot(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text)',
    'public.create_booking_amendment_refund_intent(uuid,uuid,uuid,uuid,uuid,bigint,text,text)',
    'public.persist_booking_amendment_fulfillment_revision(uuid,uuid,uuid,uuid,jsonb)',
    'public.validate_booking_amendment_inventory()',
    'public.commit_booking_amendment_setup_derived(uuid,uuid,uuid,uuid)',
    'public.claim_booking_amendment_refund_intent(uuid,uuid)',
    'public.claim_completed_job_payment_operation(uuid,uuid,uuid,text,text,uuid,uuid,bigint,text)',
    'public.lock_booking_financial_operations(uuid,uuid)',
    'public.commit_booking_amendment_setup(uuid,uuid,uuid,uuid,bigint,bigint,bigint,bigint,bigint,jsonb,text,jsonb,jsonb,bigint,bigint,bigint,bigint,bigint,bigint,bigint,text,text,uuid)'
  ] loop
    fn := to_regprocedure(v_identity);
    if fn is null then raise exception 'Required Jira #39 function missing: %', v_identity; end if;
    if has_function_privilege('anon',fn,'EXECUTE') or has_function_privilege('authenticated',fn,'EXECUTE') or not has_function_privilege('service_role',fn,'EXECUTE') then
      raise exception 'Unexpected financial function execution grants: %', v_identity;
    end if;
  end loop;

  if not exists(select 1 from pg_constraint where conrelid='public.booking_amendments'::regclass and conname='booking_amendments_requested_items_check' and pg_get_constraintdef(oid) like '%setup_change%') then
    raise exception 'Setup-only proposal identity constraint missing';
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.booking_amendments'::regclass and conname='booking_amendments_status_check' and pg_get_constraintdef(oid) like '%proposal_only%') then
    raise exception 'Non-payment setup proposal state missing';
  end if;
  if has_function_privilege('anon','public.create_ticket39_setup_amendment_proposal(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text)','EXECUTE')
     or has_function_privilege('authenticated','public.create_ticket39_setup_amendment_proposal(uuid,uuid,uuid,text,text,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text)','EXECUTE') then
    raise exception 'Setup proposal RPC is exposed outside the trusted backend';
  end if;

  for trigger_name, v_table_name in select * from (values
    ('booking_amendment_inventory_revalidation','booking_amendment_financial_adjustments'),
    ('ticket39_apply_committed_fulfillment','booking_amendment_fulfillment_revisions'),
    ('ticket39_apply_inventory_delta','booking_amendment_financial_adjustments')
  ) expected(name,relation) loop
    if not exists(select 1 from pg_trigger where tgname=trigger_name and tgrelid=to_regclass('public.'||v_table_name) and not tgisinternal) then
      raise exception 'Required Jira #39 trigger missing: %.%', v_table_name, trigger_name;
    end if;
  end loop;

  if to_regclass('public.rental_operations') is null or to_regclass('public.rental_operation_assignments') is null or to_regclass('public.rental_operation_events') is null
     or to_regprocedure('public.transition_assigned_rental_operation_v1(uuid,text,uuid)') is null
     or to_regprocedure('public.reconcile_rental_parent_after_operation_v1(uuid)') is null then
    raise exception 'Jira #126 rental operation schema compatibility is incomplete';
  end if;
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='rental_operations' and column_name='business_id')
     or not exists(select 1 from pg_constraint where conrelid='public.rental_operations'::regclass and contype='f' and pg_get_constraintdef(oid) like '%(business_id, booking_id)%') then
    raise exception 'Jira #126 tenant scoped rental operation schema compatibility changed';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname in (
        'create_booking_amendment_revision','record_booking_amendment_acceptance_evidence',
        'commit_booking_amendment_setup_derived','commit_booking_amendment_setup')
      and p.prosecdef and exists(select 1 from unnest(coalesce(p.proconfig,array[]::text[])) as setting(value)
        where replace(setting.value,' ','')='search_path=public,extensions'))<>4 then
    raise exception 'Amendment digest function search paths are incompatible with pgcrypto';
  end if;
end
$assert$;
