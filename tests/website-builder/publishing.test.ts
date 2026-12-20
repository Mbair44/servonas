import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {previewFixture} from "../../scripts/website-builder-preview/fixtures";
import {formatPublicationDate,retentionCandidates} from "../../lib/website-builder/publishing";
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
test("retention ranks preserve protected revisions and timezone formatting",()=>{
 const rows=Array.from({length:8},(_,i)=>({id:String(i)}));
 assert.deepEqual(retentionCandidates(rows,5,new Set(["6"])).map(r=>r.id),["5","7"]);
 assert.deepEqual(retentionCandidates(rows,0,new Set()),[]);
 assert.match(formatPublicationDate("2026-01-01T12:00:00Z","America/Phoenix"),/5:00/);
});
test("publication transactions, authorization, downgrade and immutable history",async()=>{
 const db=new PGlite();
 const read=(p:string)=>readFile(new URL(p,import.meta.url),"utf8");
 try{
  await db.exec(await read("./fixture.sql"));
  await db.exec("create schema storage; create table storage.buckets(id text primary key,name text,public boolean); create table storage.objects(bucket_id text,name text); alter table storage.objects enable row level security; create table public.rental_inventory_categories(id uuid primary key,business_id uuid);");
  await db.exec(await read("../../supabase/migrations/20261219210000_website_builder_foundation.sql"));
  await db.exec(await read("../../supabase/migrations/20261219235214_website_visual_editor.sql"));
  await db.exec(await read("../../supabase/migrations/20261220010644_website_visual_publishing.sql"));
  await db.exec("insert into auth.users values ('"+id(10)+"'),('"+id(11)+"'),('"+id(12)+"');"+
   "insert into businesses values ('"+id(20)+"'),('"+id(21)+"');"+
   "insert into fixture_members values ('"+id(20)+"','"+id(10)+"','owner'),('"+id(21)+"','"+id(11)+"','owner'),('"+id(20)+"','"+id(12)+"','admin');"+
   "insert into business_entitlements(business_id,entitlement_key,status,starts_at) values ('"+id(20)+"','growth','active','2020-01-01'),('"+id(21)+"','starter','active','2020-01-01');");
  const query=(s:string,a:unknown[]=[])=>db.query(s,a);
  const actor=async(n:number)=>{await db.exec("reset role; set role authenticated");await query("select set_config('request.jwt.claim.sub',$1,false)",[id(n)]);};
  const {document:d}=previewFixture("wb_signature");
  for(const p of d.pages)for(const s of p.sections){s.mediaIds=[];s.inventoryIds=[];}
  const json=()=>JSON.stringify(d);
  await actor(10);
  await query("select website_visual_opt_in($1,$2::jsonb)",[id(20),json()]);
  const publish=async(version:number,pointer:string|null)=>String((await query("select website_visual_publish_checked($1,$2,$3) as id",[id(20),version,pointer])).rows[0] && ((await query("select published_revision_id as id from website_visual_sites where business_id=$1",[id(20)])).rows[0] as {id:string}).id);
  const first=await publish(1,null);
  assert.ok(first);
  const originalHeading=d.pages[0].sections[0].heading;
  d.pages[0].sections[0].heading="Draft-only change";
  await query("select website_visual_save($1,1,$2::jsonb)",[id(20),json()]);
  const original=(await query("select document#>>'{pages,0,sections,0,heading}' as heading from website_visual_revisions where id=$1",[first])).rows[0] as {heading:string};
  assert.equal(original.heading,originalHeading);
  await assert.rejects(()=>query("select website_visual_publish_checked($1,1,$2)",[id(20),first]));
  await assert.rejects(()=>query("select website_visual_publish_checked($1,2,null)",[id(20)]));
  await actor(12);
  const second=await publish(2,first);
  assert.notEqual(first,second);
  await query("select website_visual_rollback_checked($1,$2,$3)",[id(20),first,second]);
  const draft=(await query("select document#>>'{pages,0,sections,0,heading}' as heading from website_visual_drafts where business_id=$1",[id(20)])).rows[0] as {heading:string};
  assert.equal(draft.heading,"Draft-only change");
  await assert.rejects(()=>query("select website_visual_rollback_checked($1,$2,$3)",[id(20),second,second]));
  await actor(11);
  await assert.rejects(()=>query("select website_visual_publish_checked($1,2,$2)",[id(20),first]));
  await assert.rejects(()=>query("select website_visual_rollback_checked($1,$2,$3)",[id(20),second,first]));
  await db.exec("reset role");
  await assert.rejects(()=>query("update website_visual_revisions set document='{}' where id=$1",[first]));
  await query("update business_entitlements set entitlement_key='starter' where business_id=$1",[id(20)]);
  await actor(10);
  await assert.rejects(()=>query("select website_visual_publish_checked($1,2,$2)",[id(20),first]));
  await assert.rejects(()=>query("select website_visual_rollback_checked($1,$2,$3)",[id(20),second,first]));
  const site=(await query("select renderer,published_revision_id from website_visual_sites where business_id=$1",[id(20)])).rows[0] as {renderer:string;published_revision_id:string};
  assert.equal(site.renderer,"legacy");assert.equal(site.published_revision_id,first);
  assert.equal(((await query("select document->>'template' as t from website_visual_drafts where business_id=$1",[id(20)])).rows[0] as {t:string}).t,"wb_signature");
  await db.exec("reset role");
  assert.deepEqual((await query("select website_visual_retention_target('starter') as s,website_visual_retention_target('growth') as g,website_visual_retention_target('scale') as x")).rows,[{s:5,g:25,x:100}]);
  // Inject an audit failure after revision insertion and pointer update.
  await query("update business_entitlements set entitlement_key='growth' where business_id=$1",[id(20)]);
  await db.exec("create function fail_test_event() returns trigger language plpgsql as $$ begin raise exception 'injected'; end $$; create trigger fail_test_event before insert on website_visual_events for each row execute function fail_test_event();");
  await actor(10);
  await assert.rejects(()=>query("select website_visual_publish_checked($1,2,$2)",[id(20),first]));
  const counts=(await query("select (select count(*) from website_visual_revisions where business_id=$1) as n,(select published_revision_id from website_visual_sites where business_id=$1) as p",[id(20)])).rows[0] as {n:number;p:string};
  assert.equal(Number(counts.n),2);assert.equal(counts.p,first);
  await db.exec("reset role; drop trigger fail_test_event on website_visual_events;");
  await actor(10);
  const asset=((await query("select website_visual_register_asset($1,$2,'Photo') as id",[id(20),id(20)+"/photo.jpg"])).rows[0] as {id:string}).id;
  d.header.logoAssetId=asset;
  await query("select website_visual_save($1,2,$2::jsonb)",[id(20),json()]);
  await assert.rejects(()=>query("select website_visual_publish_checked($1,3,$2)",[id(20),first]));
  await db.exec("reset role");
  await query("insert into storage.objects(bucket_id,name) values('website-visual-media',$1)",[id(20)+"/photo.jpg"]);
  await actor(10);
  const third=await publish(3,first);
  await db.exec("reset role");
  await assert.rejects(()=>query("delete from website_visual_revision_assets where revision_id=$1",[third]));
  await assert.rejects(()=>query("update website_visual_revision_assets set asset_id=asset_id where revision_id=$1",[third]));

 }finally{await db.close();}
});
