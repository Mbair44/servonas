import {createClient} from "@supabase/supabase-js";
import documentModule from "../lib/website-builder/default-document.ts";
const {createDefaultWebsiteDocument}=documentModule;
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {request} from "node:http";
const {a,b,asset,first,second}=JSON.parse(await readFile(process.env.PHASE3F_STATE_FILE,"utf8"));
const base="http://127.0.0.1:4192";
assert.equal(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname,"127.0.0.1");
const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
 {auth:{persistSession:false,autoRefreshToken:false}});
const check=r=>{if(r.error)throw r.error;return r.data};
check(await db.auth.signInWithPassword({email:"phase3f-owner@example.test",password:"Local-only-Phase3F-Password-123!"}));
const site=check(await db.from("website_visual_sites").select("published_revision_id").eq("business_id",a).single());
assert.equal(site.published_revision_id,first);
// Node fetch replaces Host with the URL authority. Use the HTTP client to
// exercise real virtual hosts while keeping the connection on loopback.
const get=(path,host)=>new Promise((resolve,reject)=>{
 const req=request(base+path,{headers:host?{host}:{}},res=>{
  const chunks=[];res.on("data",c=>chunks.push(c));res.on("end",()=>
   resolve(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:res.headers})));
 });
 req.on("error",reject);req.end();
});
const publicImage=rev=>`/api/website-public-media/${a}/${rev}/${asset}?w=480`;
assert.equal((await get(publicImage(first))).status,200);
assert.equal((await get(publicImage(second))).status,404);
assert.equal((await get(`/api/website-public-media/${b}/${first}/${asset}`)).status,404);
assert.equal((await get(`/api/website-visual-media/ticket39-copper-state/${asset}`)).status,403);
assert.equal((await get(`/api/website-booking/${a}`)).status,303);
let pointer=first,version=2;
for(const template of ["wb_playful","wb_modern","wb_signature","wb_showcase","wb_classic"]){
 const doc=createDefaultWebsiteDocument(template,"Disposable Phase 3F");
 doc.pages[0].sections.find(s=>s.type==="hero").mediaIds=[asset];
 check(await db.rpc("website_visual_save",{b:a,expected:version,d:doc}));version++;
 pointer=check(await db.rpc("website_visual_publish_checked",{b:a,expected:version,expected_pointer:pointer}));
 for(const [path,host] of [
  ["/sites/ticket39-copper-state",null],["/","phase3f-rentals.servonas.com"],["/","phase3f.example.test"]
 ]){
  const response=await get(path,host);assert.equal(response.status,200,`${template} ${host??path}`);
  const html=await response.text();assert.ok(html.includes("wt-"+template.slice(3)),`${template} renderer missing at ${host??path}`);
  assert.ok(html.includes("application/ld+json"));assert.ok(!html.includes("Sunnyday Party Co."));
  const about=await get(path.replace(/\/$/,"")+"/about",host);assert.equal(about.status,200);
 }
 const sitemap=await get("/sitemap.xml","phase3f.example.test");
 assert.equal(sitemap.status,200);assert.ok((await sitemap.text()).includes("/about"));
 assert.equal((await get(publicImage(pointer))).status,200);
 assert.equal((await get(publicImage(first))).status,404);
}
check(await db.rpc("website_visual_rollback_checked",{b:a,revision:first,expected_pointer:pointer}));
assert.equal((await get(publicImage(first))).status,200);
check(await db.rpc("website_visual_set_renderer",{b:a,target:"legacy",confirmed:true}));
assert.equal((await get(publicImage(first))).status,404);
console.log("Disposable Next public routes, five templates, host routing, SEO, booking gateway and media rollback passed.");
