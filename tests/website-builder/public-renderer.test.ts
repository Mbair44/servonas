import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {publishedDocument,publicBookingIdentity,publicPagePath,publicPageSlug} from "../../lib/website-builder/public-contract";
import {issueWebsiteBookingProof,verifyWebsiteBookingProof} from "../../lib/website-builder/booking-proof";
import {previewFixture} from "../../scripts/website-builder-preview/fixtures";
import {templateIds} from "../../lib/website-builder/registry";
import {createRenderContext} from "../../lib/website-builder/rendering/presentation";
import {WebsiteTemplate} from "../../lib/website-builder/rendering/WebsiteTemplate";
import {renderToStaticMarkup} from "react-dom/server";
import React from "react";
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");

test("published identity, routes and signed booking links fail closed",()=>{
 const {document}=previewFixture("wb_modern");
 const revision={id:id(1),business_id:id(2),site_id:id(3),document};
 const input={businessId:id(2),siteId:id(3),pointer:id(1),revision};
 assert.ok(publishedDocument(input));
 for(const bad of [{businessId:id(9)},{siteId:id(9)},{pointer:id(9)},{revision:null}])
  assert.equal(publishedDocument({...input,...bad}),null);
 for(const slug of ["booking","checkout","api","../x","sitemap","christmas","invoice"])assert.equal(publicPageSlug(slug),false);
 assert.equal(publicPageSlug("service-areas"),true);
 assert.equal(publicPagePath("/sites/acme","about"),"/sites/acme/about");
 assert.equal(publicPagePath("",""),"/");
 assert.equal(publicBookingIdentity(id(2),{business_id:id(9),public_slug:"other",enabled:true}),null);
 assert.equal(publicBookingIdentity(id(2),{business_id:id(2),public_slug:"acme",enabled:false}),null);
 const secret="a".repeat(32),proof=issueWebsiteBookingProof(id(2),"acme",secret,1000)!;
 assert.equal(verifyWebsiteBookingProof(proof,id(2),"acme",secret,1001),true);
 assert.equal(verifyWebsiteBookingProof(proof,id(9),"acme",secret,1001),false);
 assert.equal(verifyWebsiteBookingProof(proof,id(2),"other",secret,1001),false);
 assert.equal(verifyWebsiteBookingProof(proof,id(2),"acme",secret,7201001),false);
 assert.equal(verifyWebsiteBookingProof(proof+"x",id(2),"acme",secret,1001),false);
 assert.equal(issueWebsiteBookingProof(id(2),"acme",undefined),null);
});

test("all public templates render custom pages and filter foreign operational data",()=>{
 for(const template of templateIds){
  const {document,data}=previewFixture(template);
  const foreign={...data.inventory[0],id:id(99),businessId:id(98),name:"Private foreign rental"};
  const live={...data,inventory:[...data.inventory,foreign],booking:{businessId:id(98),enabled:true,publicSlug:"foreign"}};
  for(const page of document.pages){
   const ctx=createRenderContext({document,data:live,pageSlug:page.slug,pageHref:p=>publicPagePath("/sites/demo",p.slug),bookingHref:null});
   assert.ok(ctx);
   const html=renderToStaticMarkup(React.createElement(WebsiteTemplate,{ctx}));
   assert.ok(html.includes("wt-"+template.slice(3)));
   assert.ok(!html.includes("Private foreign rental"));
   assert.equal(ctx.bookingHref,null);
  }
 }
});

test("embedded PostgreSQL renderer activation, audit, downgrade and route protection",async()=>{
 const db=new PGlite(),read=(p:string)=>readFile(new URL(p,import.meta.url),"utf8");
 try{
  await db.exec(await read("./fixture.sql"));
  await db.exec("create role service_role; create schema storage; create table storage.buckets(id text primary key,name text,public boolean); create table storage.objects(bucket_id text,name text); alter table storage.objects enable row level security; create table rental_inventory_categories(id uuid primary key,business_id uuid);"+
   ["business_location_pages","category_website_pages","promotions","marketing_pages"].map(t=>"create table "+t+"(business_id uuid,slug text,status text,landing_page_enabled boolean);").join(""));
  await db.exec(await read("../../supabase/migrations/20261219210000_website_builder_foundation.sql"));
  await db.exec(await read("../../supabase/migrations/20261219235214_website_visual_editor.sql"));
  await db.exec(await read("../../supabase/migrations/20261220010644_website_visual_publishing.sql"));
  await db.exec(await read("../../supabase/migrations/20261220032758_website_visual_public_renderer.sql"));
  await db.exec("insert into auth.users values ('"+id(10)+"'),('"+id(11)+"'); insert into businesses values ('"+id(20)+"'),('"+id(21)+"');"+
   "insert into fixture_members values ('"+id(20)+"','"+id(10)+"','owner'),('"+id(20)+"','"+id(11)+"','admin');"+
   "insert into business_entitlements(business_id,entitlement_key,status,starts_at) values ('"+id(20)+"','growth','active','2020-01-01');");
  const query=(s:string,a:unknown[]=[])=>db.query(s,a);
  const actor=async(n:number)=>{await db.exec("reset role; set role authenticated");await query("select set_config('request.jwt.claim.sub',$1,false)",[id(n)]);};
  const {document:d}=previewFixture("wb_signature");
  d.pages=d.pages.slice(0,1);d.navigation=[];
  for(const s of d.pages[0].sections){s.mediaIds=[];s.inventoryIds=[];s.links=[];delete s.categoryIds;}
  await actor(10);
  await query("select website_visual_opt_in($1,$2::jsonb)",[id(20),JSON.stringify(d)]);
  const rev=((await query("select website_visual_publish_checked($1,1,null) as id",[id(20)])).rows[0] as {id:string}).id;
  await assert.rejects(()=>query("select website_visual_set_renderer($1,'builder',true)",[id(20)]));
  await db.exec("reset role; update website_visual_rollout set enabled=true");
  await actor(11);
  await assert.rejects(()=>query("select website_visual_set_renderer($1,'builder',true)",[id(20)]));
  await actor(10);
  await assert.rejects(()=>query("select website_visual_set_renderer($1,'builder',false)",[id(20)]));
  await query("select website_visual_set_renderer($1,'builder',true)",[id(20)]);
  await db.exec("reset role; update business_entitlements set entitlement_key='starter'");
  await actor(10);
  const active=(await query("select renderer,published_revision_id from website_visual_sites where business_id=$1",[id(20)])).rows[0] as {renderer:string;published_revision_id:string};
  assert.equal(active.renderer,"builder");assert.equal(active.published_revision_id,rev);
  await query("select website_visual_set_renderer($1,'legacy',true)",[id(20)]);
  await assert.rejects(()=>query("select website_visual_set_renderer($1,'builder',true)",[id(20)]));
  await db.exec("reset role");
  assert.equal(Number(((await query("select count(*) as n from website_visual_renderer_events")).rows[0] as {n:number}).n),2);
  await query("insert into business_location_pages values($1,'about','published',false)",[id(20)]);
  assert.equal(((await query("select website_visual_routes_safe($1,$2::jsonb) as ok",[id(20),JSON.stringify({...d,pages:[...d.pages,{...d.pages[0],id:id(50),kind:"custom",slug:"about"}]})])).rows[0] as {ok:boolean}).ok,false);
  assert.equal(((await query("select content from business_website_settings where business_id=$1",[id(20)])).rows[0] as {content:string}).content,"Copper State Bounce fixture");
 }finally{await db.close();}
});
