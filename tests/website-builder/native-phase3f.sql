-- Runs only after the Phase 3A native security and concurrency harness.
update business_entitlements set entitlement_key='growth'
 where business_id='00000000-0000-4000-8000-000000000020';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',false);
do $$
declare b uuid:='00000000-0000-4000-8000-000000000020'; r uuid; previous uuid; v bigint; d jsonb;
begin
 select published_revision_id into previous from website_visual_sites where business_id=b;
 select version,document into v,d from website_visual_drafts where business_id=b;
 r:=website_visual_publish_checked(b,v,previous);
 if r=previous then raise exception 'Revision was reused'; end if;
 begin
  perform website_visual_publish_checked(b,v,previous);
  raise exception 'Stale publication accepted';
 exception when serialization_failure then null; end;
 begin
  perform website_visual_set_renderer(b,'builder',true);
  raise exception 'Disabled rollout activated';
 exception when insufficient_privilege then null; end;
 perform set_config('phase3f.current',r::text,false);
 perform set_config('phase3f.previous',previous::text,false);
end $$;
reset role;
update website_visual_rollout set enabled=true;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013',false);
do $$ begin
 begin
  perform website_visual_set_renderer('00000000-0000-4000-8000-000000000020','builder',true);
  raise exception 'Manager activation accepted';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',false);
select website_visual_set_renderer('00000000-0000-4000-8000-000000000020','builder',true);
select website_visual_rollback_checked('00000000-0000-4000-8000-000000000020',
 current_setting('phase3f.previous')::uuid,current_setting('phase3f.current')::uuid);
select website_visual_set_renderer('00000000-0000-4000-8000-000000000020','legacy',true);
reset role;
do $$ begin
 if (select count(*) from website_visual_renderer_events)<>2 then raise exception 'Missing renderer audit'; end if;
 if (select renderer from website_visual_sites where business_id='00000000-0000-4000-8000-000000000020')<>'legacy'
 then raise exception 'Legacy rollback failed'; end if;
 if not exists(select 1 from business_website_settings where content='Copper State Bounce fixture')
 then raise exception 'Legacy content changed'; end if;
 if not exists(select 1 from website_builder_drafts where marker='protected claim') then raise exception 'Claim changed'; end if;
end $$;
