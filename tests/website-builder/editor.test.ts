import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {previewFixture} from "../../scripts/website-builder-preview/fixtures";
import {validateDocument} from "../../lib/website-builder/document";
import {colorContrast,move,removePageReferences,switchTemplate,validPageSlug} from "../../lib/website-builder/editor-state";
import {createRenderContext} from "../../lib/website-builder/rendering/presentation";

const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
test("editor document, page controls, template switching and tenant preview",()=>{
 const {document:d,data}=previewFixture("wb_modern");
 const hero=d.pages[0].sections[0],image=hero.mediaIds[0];
 d.appearance={button:"outline"};hero.focalPoints={[image]:{x:25,y:75}};hero.altTexts={[image]:"A courtyard"};
 d.pages[1].seoTitle="Rental catalog";d.pages[1].metaDescription="Browse rentals";
 const inv=d.pages[0].sections.find(s=>s.type==="inventory")!;inv.categoryIds=[id(700)];
 assert.equal(validateDocument(d),true);
 assert.equal(validateDocument({...d,appearance:{button:"script"}}),false);
 hero.focalPoints[image].x=101;assert.equal(validateDocument(d),false);hero.focalPoints[image].x=25;
 assert.equal(validPageSlug("booking",d.pages),false);
 assert.equal(validPageSlug(d.pages[1].slug,d.pages),false);
 const reordered={...d,tokens:{font:d.tokens.font,background:d.tokens.background,secondary:d.tokens.secondary,primary:d.tokens.primary}};
 assert.equal(switchTemplate(reordered,"wb_signature").tokens.font,"serif");
 const switched=switchTemplate(d,"wb_signature");
 assert.equal(switched.pages,d.pages);assert.equal(switched.template,"wb_signature");
 assert.deepEqual(move(["a","b","c"],1,-1),["b","a","c"]);
 assert.equal(validateDocument(removePageReferences(d,d.pages[1].id)),true);
 assert.ok(colorContrast("#000000","#ffffff")>=4.5);
 const ctx=createRenderContext({document:d,data:{...data,inventory:[
  ...data.inventory.map(i=>({...i,categoryId:id(700)})),
  {...data.inventory[0],id:id(999),businessId:id(998),categoryId:id(700)}
 ]},pageSlug:"",pageHref:p=>"/"+p.slug});
 assert.ok(ctx);assert.equal(ctx.inventory([], [id(700)]).length,data.inventory.length);
});

test("disposable editor migration enforces ownership, entitlement and version conflicts",async()=>{
 const db=new PGlite();
 try{
  const read=(p:string)=>readFile(new URL(p,import.meta.url),"utf8");
  await db.exec(await read("./fixture.sql"));
  await db.exec("create schema storage; create table storage.buckets(id text primary key,name text,public boolean); create table storage.objects(bucket_id text,name text); alter table storage.objects enable row level security;"+
   "create table public.rental_inventory_categories(id uuid primary key,business_id uuid);");
  await db.exec(await read("../../supabase/migrations/20261219210000_website_builder_foundation.sql"));
  await db.exec(await read("../../supabase/migrations/20261219235214_website_visual_editor.sql"));
  await db.exec("insert into auth.users values ('"+id(10)+"'),('"+id(11)+"'),('"+id(12)+"');"+
   "insert into businesses values ('"+id(20)+"'),('"+id(21)+"');"+
   "insert into fixture_members values ('"+id(20)+"','"+id(10)+"','owner'),('"+id(21)+"','"+id(11)+"','owner'),('"+id(20)+"','"+id(12)+"','manager');"+
   "insert into business_entitlements(business_id,entitlement_key,status,starts_at) values ('"+id(20)+"','starter','active','2020-01-01'),('"+id(21)+"','growth','active','2020-01-01');"+
   "insert into rental_inventory_categories values ('"+id(70)+"','"+id(20)+"'),('"+id(71)+"','"+id(21)+"');");
  await db.exec("set role authenticated");
  const actor=(n:number)=>db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(n)]);
  const query=(sql:string,args:unknown[]=[])=>db.query(sql,args);
  const {document:d}=previewFixture("wb_modern");
  // Preview fixture image IDs must be registered before saving.
  for(const page of d.pages)for(const section of page.sections){section.mediaIds=[];section.inventoryIds=[];}
  d.appearance={button:"outline"};d.pages[0].sections[1].categoryIds=[id(70)];
  d.pages[1].seoTitle="Catalog";
  const json=()=>JSON.stringify(d);
  await actor(10);
  await query("select website_visual_opt_in($1,$2::jsonb)",[id(20),json()]);
  await assert.rejects(()=>query("select website_visual_save($1,1,$2::jsonb)",[id(21),json()]));
  d.pages[0].sections[1].categoryIds=[id(71)];
  await assert.rejects(()=>query("select website_visual_save($1,1,$2::jsonb)",[id(20),json()]));
  d.pages[0].sections[1].categoryIds=[id(70)];
  await actor(11);
  const foreign=(await query("select website_visual_register_asset($1,$2,'Foreign') as id",[id(21),id(21)+"/foreign.jpg"])).rows as {id:string}[];
  await actor(10);
  const own=(await query("select website_visual_register_asset($1,$2,'Own') as id",[id(20),id(20)+"/own.jpg"])).rows as {id:string}[];
  const hero=d.pages[0].sections[0];
  hero.mediaIds=[foreign[0].id];
  await assert.rejects(()=>query("select website_visual_save($1,1,$2::jsonb)",[id(20),json()]));
  hero.mediaIds=[own[0].id];hero.focalPoints={[own[0].id]:{x:101,y:50}};
  await assert.rejects(()=>query("select website_visual_save($1,1,$2::jsonb)",[id(20),json()]));
  hero.focalPoints[own[0].id].x=25;hero.altTexts={[own[0].id]:"Owned image"};
  d.tokens.secondary=d.tokens.background;
  await assert.rejects(()=>query("select website_visual_save($1,1,$2::jsonb)",[id(20),json()]));
  d.tokens.secondary="#0B1733";
  d.template="wb_signature";
  await assert.rejects(()=>query("select website_visual_save($1,1,$2::jsonb)",[id(20),json()]));
  d.template="wb_modern";
  await query("select website_visual_save($1,1,$2::jsonb)",[id(20),json()]);
  await assert.rejects(()=>query("select website_visual_save($1,1,$2::jsonb)",[id(20),json()]));
  await actor(12);
  await assert.rejects(()=>query("select website_visual_save($1,2,$2::jsonb)",[id(20),json()]));
  assert.equal((await query("select * from website_visual_drafts")).rows.length,1);
  await actor(11);
  assert.equal((await query("select * from website_visual_drafts")).rows.length,0);
  assert.equal((await query("select * from website_visual_sites")).rows.length,0);
 }finally{await db.close();}
});
