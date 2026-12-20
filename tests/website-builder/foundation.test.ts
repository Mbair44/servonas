import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {validateDocument,safeExternalUrl,documentMediaIds,upgradeDocument} from "../../lib/website-builder/document";
import {templates,templateIds} from "../../lib/website-builder/registry";
import {mayPublishTemplate,rendererFor,bookingDestination,revisionRetention,rendererTransition,websiteInventory} from "../../lib/website-builder/policy";

const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const doc=(template="wb_modern")=>({schemaVersion:1,template,templateVersion:1,
 tokens:{primary:"#123456",secondary:"#234567",background:"#FFFFFF",font:"sans"},
 header:{logoAssetId:null,layout:"inline"},seo:{title:"Site",description:""},
 navigation:[{label:"Home",destination:{kind:"page",pageId:id(1)}}],
 pages:[{id:id(1),kind:"home",slug:"",title:"Home",description:"",inNavigation:true,sections:[
  {id:id(2),type:"hero",visible:true,layout:"split",responsive:"stack",mediaIds:[],inventoryIds:[],heading:"Hello",body:"",
   links:[{kind:"booking"}],blocks:[],faqs:[]}]}]});
const entitlement=(key:string)=>({id:id(90),entitlement_key:key,status:"active",starts_at:"2020-01-01T00:00:00Z",ends_at:null});

test("registry, policy and document contracts",()=>{
 assert.equal(templateIds.length,5);
 for(const t of templateIds){
  assert.equal(mayPublishTemplate(entitlement("starter"),t),["wb_playful","wb_modern"].includes(t));
  assert.equal(mayPublishTemplate(entitlement("growth"),t),true);
  assert.equal(mayPublishTemplate(entitlement("scale"),t),true);
  assert.equal(mayPublishTemplate(entitlement("pilot"),t),false);
  assert.equal(templates[t].version,1);
 }
 assert.deepEqual(revisionRetention,{starter:5,growth:25,scale:100});
 assert.equal(validateDocument(doc()),true);
 for(const bad of [
  {...doc(),schemaVersion:2},{...doc(),script:"alert(1)"},
  {...doc(),pages:[...doc().pages,{...doc().pages[0],id:id(3),kind:"custom",slug:"booking"}]},
  {...doc(),pages:[...doc().pages,{...doc().pages[0],id:id(3),kind:"custom",slug:"about"},
   {...doc().pages[0],id:id(4),kind:"custom",slug:"about"}]},
  {...doc(),navigation:[{label:"bad",destination:{kind:"external",url:"javascript:alert(1)"}}]},
  {...doc(),pages:[{...doc().pages[0],sections:[{...doc().pages[0].sections[0],body:"<script>bad</script>"}]}]},
 ]) assert.equal(validateDocument(bad),false);
 assert.equal(safeExternalUrl("https://example.com/path"),true);
 assert.equal(safeExternalUrl("https://user:pass@example.com"),false);
 assert.equal(rendererFor(null),"legacy");
 assert.equal(rendererFor({renderer:"legacy",publishedRevisionId:id(3)}),"legacy");
 assert.equal(rendererFor({renderer:"builder",publishedRevisionId:null}),"legacy");
 assert.equal(bookingDestination({businessId:id(1),bookingBusinessId:id(2),publicSlug:"rental",enabled:true},id(1)),null);
 assert.equal(bookingDestination({businessId:id(1),bookingBusinessId:id(1),publicSlug:"rental",enabled:true},id(1)),"/book/rental");
 assert.deepEqual(documentMediaIds(doc() as never),[]);
 assert.deepEqual(websiteInventory(id(20),[],[
  {id:id(1),businessId:id(20),active:true},{id:id(2),businessId:id(21),active:true},
  {id:id(3),businessId:id(20),active:false}
 ]).map(x=>x.id),[id(1)]);
 assert.throws(()=>upgradeDocument({...doc(),schemaVersion:2}));
 assert.equal(rendererTransition({role:"admin",action:"activate",explicitConsent:true,hasPublishedRevision:true}),null);
 assert.equal(rendererTransition({role:"owner",action:"activate",explicitConsent:true,hasPublishedRevision:true}),"builder");
 assert.equal(safeExternalUrl("https://servonas.com/book/other"),false);
 assert.equal(mayPublishTemplate({...entitlement("growth"),status:"suspended"},"wb_signature"),false);
});

test("disposable PostgreSQL foundation authorization and publication",async()=>{
 const db=new PGlite();
 try{
  await db.exec(await readFile(new URL("./fixture.sql",import.meta.url),"utf8"));
  await db.exec(await readFile(new URL("../../supabase/migrations/20261219210000_website_builder_foundation.sql",import.meta.url),"utf8"));
  await db.exec("insert into auth.users values ('"+id(10)+"'),('"+id(11)+"'),('"+id(12)+"'),('"+id(13)+"');"+
   "insert into businesses values ('"+id(20)+"'),('"+id(21)+"');"+
   "insert into fixture_members values ('"+id(20)+"','"+id(10)+"','owner'),('"+id(21)+"','"+id(11)+"','owner'),('"+id(21)+"','"+id(13)+"','admin'),('"+id(20)+"','"+id(12)+"','manager');"+
   "insert into business_entitlements(business_id,entitlement_key,status,starts_at) values ('"+id(20)+"','growth','active','2020-01-01'),('"+id(21)+"','starter','active','2020-01-01');");
  await db.exec("insert into inventory_items values ('"+id(50)+"','"+id(21)+"',true);");
  await db.exec("set role authenticated");
  const actor=async(n:number)=>{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id(n)]);};
  const query=async(sql:string,args:unknown[]=[])=>db.query(sql,args);
  const opt=async(b:number,t="wb_modern")=>query("select website_visual_opt_in($1,$2::jsonb)",[id(b),JSON.stringify(doc(t))]);
  await actor(10);
  await opt(20,"wb_signature");
  await assert.rejects(()=>opt(21));
  await actor(11);
  await assert.rejects(()=>opt(21,"wb_signature"));
  await opt(21);
  await actor(13);
  const otherRevision=((await query("select website_visual_publish($1,1) as id",[id(21)])).rows as {id:string}[])[0].id;
  await assert.rejects(()=>query("select website_visual_publish($1,1)",[id(20)]));
  const visible=await query("select business_id from website_visual_sites");
  assert.equal((visible.rows as unknown[]).length,1);
  const asset=(await query("select website_visual_register_asset($1,$2,'photo') as id",[id(21),id(21)+"/photo.webp"])).rows as {id:string}[];
  await actor(10);
  await assert.rejects(()=>query("select website_visual_rollback($1,$2)",[id(20),otherRevision]));
  const bad=doc("wb_signature");bad.pages[0].sections[0].mediaIds=[asset[0].id] as never[];
  await assert.rejects(()=>query("select website_visual_save($1,1,$2::jsonb)",[id(20),JSON.stringify(bad)]));
  const badInventory=doc();badInventory.pages[0].sections[0].type="inventory";
  badInventory.pages[0].sections[0].layout="cards";
  badInventory.pages[0].sections[0].inventoryIds=[id(50)] as never[];
  await assert.rejects(()=>query("select website_visual_save($1,1,$2::jsonb)",[id(20),JSON.stringify(badInventory)]));
  const revision=((await query("select website_visual_publish($1,1) as id",[id(20)])).rows as {id:string}[])[0].id;
  await assert.rejects(()=>query("update website_visual_sites set renderer='builder'"));
  const saved=await query("select website_visual_save($1,1,$2::jsonb) as version",[id(20),JSON.stringify(doc("wb_signature"))]);
  assert.equal(String((saved.rows as {version:number}[])[0].version),"2");
  await assert.rejects(()=>query("select website_visual_save($1,1,$2::jsonb)",[id(20),JSON.stringify(doc())]));
  await actor(12);
  await assert.rejects(()=>query("select website_visual_publish($1,2)",[id(20)]));
  await assert.rejects(()=>query("select website_visual_rollback($1,$2)",[id(20),revision]));
  await actor(10);
  await db.exec("reset role; update business_entitlements set entitlement_key='starter' where business_id='"+id(20)+"'; set role authenticated;");
  const site=(await query("select renderer,published_revision_id from website_visual_sites where business_id=$1",[id(20)])).rows as {renderer:string;published_revision_id:string}[];
  assert.equal(site[0].renderer,"legacy");
  assert.equal(site[0].published_revision_id,revision);
  await assert.rejects(()=>query("select website_visual_publish($1,2)",[id(20)]));
  await assert.rejects(()=>query("select website_visual_rollback($1,$2)",[id(20),revision]));
  await query("select website_visual_save($1,2,$2::jsonb)",[id(20),JSON.stringify(doc())]);
  const basic=((await query("select website_visual_publish($1,3) as id",[id(20)])).rows as {id:string}[])[0].id;
  await query("select website_visual_rollback($1,$2)",[id(20),basic]);
  await assert.rejects(()=>query("select website_visual_rollback($1,$2)",[id(20),id(999)]));
  await db.exec("reset role");
  await assert.rejects(()=>query("update website_visual_sites set published_revision_id=$1 where business_id=$2",[otherRevision,id(20)]));
  const invalidDocs=[
   {...doc(),schemaVersion:2},
   {...doc(),navigation:[{label:"bad",destination:{kind:"external",url:"javascript:alert(1)"}}]},
   {...doc(),navigation:[{label:"bad",destination:{kind:"external",url:"https://servonas.com/book/other"}}]},
   {...doc(),pages:[...doc().pages,{...doc().pages[0],id:id(3),kind:"custom",slug:"booking"}]},
   {...doc(),pages:[...doc().pages,{...doc().pages[0],id:id(3),kind:"custom",slug:"about"},
    {...doc().pages[0],id:id(4),kind:"custom",slug:"about"}]},
  ];
  for(const d of invalidDocs){
   const result=await query("select website_visual_valid_document($1::jsonb) as valid",[JSON.stringify(d)]);
   assert.equal((result.rows as {valid:boolean}[])[0].valid,false);
  }
  await assert.rejects(()=>query("update website_visual_revisions set document='{}' where id=$1",[revision]));
  await assert.rejects(()=>query("delete from website_visual_events where business_id=$1",[id(20)]));
  const badSlug=doc();badSlug.pages[0].slug="checkout";
  const invalid=await query("select website_visual_valid_document($1::jsonb) as valid",[JSON.stringify(badSlug)]);
  assert.equal((invalid.rows as {valid:boolean}[])[0].valid,false);
 }finally{await db.close();}
});

test("native rehearsal SQL also executes against disposable embedded PostgreSQL",async()=>{
 const db=new PGlite();
 try{
  for(const file of ["./fixture.sql","../../supabase/migrations/20261219210000_website_builder_foundation.sql","./native-assertions.sql"])
   await db.exec(await readFile(new URL(file,import.meta.url),"utf8"));
 }finally{await db.close();}
});
