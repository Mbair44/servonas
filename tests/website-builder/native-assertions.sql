-- Run only after fixture.sql and the foundation migration in a fresh local cluster.
insert into auth.users values ('00000000-0000-4000-8000-000000000010'),('00000000-0000-4000-8000-000000000011');
insert into businesses values ('00000000-0000-4000-8000-000000000020'),('00000000-0000-4000-8000-000000000021');
insert into fixture_members values
 ('00000000-0000-4000-8000-000000000020','00000000-0000-4000-8000-000000000010','owner'),
 ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000011','admin');
insert into business_entitlements(business_id,entitlement_key,status,starts_at) values
 ('00000000-0000-4000-8000-000000000020','growth','active','2020-01-01'),
 ('00000000-0000-4000-8000-000000000021','starter','active','2020-01-01');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',false);
do $$
declare b uuid:='00000000-0000-4000-8000-000000000020';
 other uuid:='00000000-0000-4000-8000-000000000021';
 d jsonb:='{"schemaVersion":1,"template":"wb_signature","templateVersion":1,"tokens":{"primary":"#123456","secondary":"#234567","background":"#FFFFFF","font":"sans"},"header":{"logoAssetId":null,"layout":"inline"},"seo":{"title":"Site","description":""},"navigation":[],"pages":[{"id":"00000000-0000-4000-8000-000000000001","kind":"home","slug":"","title":"Home","description":"","inNavigation":true,"sections":[]}]}';
 r uuid;
begin
 perform public.website_visual_opt_in(b,d);
 r:=public.website_visual_publish(b,1);
 if r is null then raise exception 'Missing revision'; end if;
 if (select renderer from public.website_visual_sites where business_id=b)<>'legacy' then raise exception 'Renderer changed'; end if;
 begin
  perform public.website_visual_publish(other,1);
  raise exception 'Cross-tenant publication accepted';
 exception when insufficient_privilege then null; end;
 perform public.website_visual_save(b,1,d);
 begin
  perform public.website_visual_save(b,1,d);
  raise exception 'Stale draft accepted';
 exception when serialization_failure then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$
begin
 begin
  perform public.website_visual_rollback('00000000-0000-4000-8000-000000000020','00000000-0000-4000-8000-000000000001');
  raise exception 'Cross-tenant rollback accepted';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
