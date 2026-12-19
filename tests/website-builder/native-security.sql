-- Additional checks on the disposable Phase 3A database after native-assertions.sql.
insert into auth.users values ('00000000-0000-4000-8000-000000000012'),('00000000-0000-4000-8000-000000000013');
update fixture_members set role='owner' where user_id='00000000-0000-4000-8000-000000000011';
insert into fixture_members values
 ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000012','admin'),
 ('00000000-0000-4000-8000-000000000020','00000000-0000-4000-8000-000000000013','manager');
insert into inventory_items values ('00000000-0000-4000-8000-000000000050','00000000-0000-4000-8000-000000000021',true);
insert into website_visual_assets(id,business_id,storage_key,alt_text) values
 ('00000000-0000-4000-8000-000000000051','00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000021/photo.webp','Photo');
create function public.fixture_document(t text) returns jsonb language sql immutable as $$
 select jsonb_build_object('schemaVersion',1,'template',t,'templateVersion',1,
 'tokens',jsonb_build_object('primary','#123456','secondary','#234567','background','#FFFFFF','font','sans'),
 'header',jsonb_build_object('logoAssetId',null,'layout','inline'),
 'seo',jsonb_build_object('title','Site','description',''),'navigation','[]'::jsonb,
 'pages',jsonb_build_array(jsonb_build_object('id','00000000-0000-4000-8000-000000000001','kind','home','slug','',
 'title','Home','description','','inNavigation',true,'sections',jsonb_build_array(jsonb_build_object(
 'id','00000000-0000-4000-8000-000000000002','type','inventory','visible',true,'layout','cards','responsive','stack',
 'mediaIds','[]'::jsonb,'inventoryIds','[]'::jsonb,'heading','Inventory','body','','links','[]'::jsonb,'blocks','[]'::jsonb,'faqs','[]'::jsonb)))))
$$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',false);
do $$
begin
 begin
  perform website_visual_opt_in('00000000-0000-4000-8000-000000000021',fixture_document('wb_modern'));
  raise exception 'Admin opt-in accepted';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',false);
do $$
begin
 begin
  perform website_visual_opt_in('00000000-0000-4000-8000-000000000021',fixture_document('wb_signature'));
  raise exception 'Starter premium accepted';
 exception when insufficient_privilege then null; end;
 perform website_visual_opt_in('00000000-0000-4000-8000-000000000021',fixture_document('wb_modern'));
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000012',false);
do $$
declare r uuid;
begin
 r:=website_visual_publish('00000000-0000-4000-8000-000000000021',1);
 perform set_config('phase3a.other_revision',r::text,false);
 perform website_visual_rollback('00000000-0000-4000-8000-000000000021',r);
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000013',false);
do $$
begin
 begin
  perform website_visual_publish('00000000-0000-4000-8000-000000000020',2);
  raise exception 'Manager publication accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform website_visual_rollback('00000000-0000-4000-8000-000000000020',gen_random_uuid());
  raise exception 'Manager rollback accepted';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000010',false);
do $$
declare b uuid:='00000000-0000-4000-8000-000000000020'; d jsonb:=fixture_document('wb_signature');
begin
 if (select count(*) from website_visual_sites)<>1 then raise exception 'RLS leak'; end if;
 begin
  perform website_visual_rollback(b,current_setting('phase3a.other_revision')::uuid);
  raise exception 'Cross-tenant revision accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform website_visual_save(b,2,jsonb_set(d,'{pages,0,sections,0,mediaIds}','["00000000-0000-4000-8000-000000000051"]'));
  raise exception 'Cross-tenant asset accepted';
 exception when foreign_key_violation then null; end;
 begin
  perform website_visual_save(b,2,jsonb_set(d,'{pages,0,sections,0,inventoryIds}','["00000000-0000-4000-8000-000000000050"]'));
  raise exception 'Cross-tenant inventory accepted';
 exception when invalid_parameter_value then null; end;
 begin
  update website_visual_sites set renderer='builder' where business_id=b;
  raise exception 'Direct pointer update accepted';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
declare d jsonb:=fixture_document('wb_modern'); p jsonb;
begin
 p:=jsonb_set(d#>'{pages,0}','{kind}','"custom"');
 p:=jsonb_set(p,'{slug}','"booking"');
 if website_visual_valid_document(jsonb_set(d,'{pages}',jsonb_build_array(d#>'{pages,0}',p)))
 then raise exception 'Reserved slug accepted'; end if;
 p:=jsonb_set(p,'{slug}','"about"');
 if website_visual_valid_document(jsonb_set(d,'{pages}',jsonb_build_array(d#>'{pages,0}',p,
  jsonb_set(p,'{id}','"00000000-0000-4000-8000-000000000003"'))))
 then raise exception 'Duplicate slug accepted'; end if;
 if website_visual_valid_document(jsonb_set(d,'{navigation}','[{"label":"bad","destination":{"kind":"external","url":"javascript:alert(1)"}}]'))
 or website_visual_valid_document(jsonb_set(d,'{pages,0,sections,0,body}','"<script>bad</script>"'))
 or website_visual_valid_document(jsonb_set(d,'{schemaVersion}','2'))
 then raise exception 'Unsafe document accepted'; end if;
end $$;
do $$
begin
 begin
  update website_visual_revisions set document='{}' where business_id='00000000-0000-4000-8000-000000000020';
  raise exception 'Revision mutation accepted';
 exception when insufficient_privilege then null; end;
 begin
  update website_visual_sites set published_revision_id=current_setting('phase3a.other_revision')::uuid
   where business_id='00000000-0000-4000-8000-000000000020';
  raise exception 'Cross-tenant pointer accepted';
 exception when foreign_key_violation then null; end;
end $$;
update business_entitlements set entitlement_key='starter' where business_id='00000000-0000-4000-8000-000000000020';
set role authenticated;
do $$
declare b uuid:='00000000-0000-4000-8000-000000000020'; r uuid;
begin
 select published_revision_id into r from website_visual_sites where business_id=b;
 if r is null or (select document->>'template' from website_visual_revisions where id=r)<>'wb_signature'
 then raise exception 'Downgrade lost published premium'; end if;
 begin
  perform website_visual_publish(b,2);
  raise exception 'Downgraded publication accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform website_visual_rollback(b,r);
  raise exception 'Downgraded rollback accepted';
 exception when insufficient_privilege then null; end;
 if (select renderer from website_visual_sites where business_id=b)<>'legacy' then raise exception 'Renderer switched'; end if;
end $$;
reset role;

do $$
begin
 if not exists(select 1 from website_builder_drafts where marker='protected claim')
 or not exists(select 1 from business_website_settings where template_key='traditional' and status='published' and content='Copper State Bounce fixture')
 then raise exception 'Legacy content changed'; end if;
 update business_entitlements set entitlement_key='scale' where business_id='00000000-0000-4000-8000-000000000021';
 if not website_visual_template_allowed('00000000-0000-4000-8000-000000000021','wb_classic')
 or not website_visual_template_allowed('00000000-0000-4000-8000-000000000021','wb_showcase')
 or not website_visual_template_allowed('00000000-0000-4000-8000-000000000021','wb_signature')
 then raise exception 'Scale template access failed'; end if;
 update business_entitlements set entitlement_key='starter' where business_id='00000000-0000-4000-8000-000000000021';
end $$;
