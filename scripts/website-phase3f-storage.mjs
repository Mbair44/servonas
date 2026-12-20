import {createClient} from "@supabase/supabase-js";
import documentModule from "../lib/website-builder/default-document.ts";
const {createDefaultWebsiteDocument}=documentModule;
import {readFile,writeFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";

const {API_URL,DB_URL,ANON_KEY,SERVICE_ROLE_KEY}=process.env;
for(const url of [API_URL,DB_URL])assert.equal(new URL(url).hostname,"127.0.0.1");
const a="39a00000-0000-4000-8000-000000000001", b="39b00000-0000-4000-8000-000000000002";
const options={auth:{persistSession:false,autoRefreshToken:false}};
const admin=createClient(API_URL,SERVICE_ROLE_KEY,options);
const client=createClient(API_URL,ANON_KEY,options),other=createClient(API_URL,ANON_KEY,options);
const check=r=>{if(r.error)throw r.error;return r.data};
const password="Local-only-Phase3F-Password-123!";
const owner=check(await admin.auth.admin.createUser({email:"phase3f-owner@example.test",password,email_confirm:true})).user.id;
const stranger=check(await admin.auth.admin.createUser({email:"phase3f-other@example.test",password,email_confirm:true})).user.id;
for(const id of [owner,stranger])assert.match(id,/^[0-9a-f-]{36}$/);
execFileSync("psql",[DB_URL,"-X","-v","ON_ERROR_STOP=1","-c",`
 insert into public.business_members(business_id,user_id,role) values
 ('${a}','${owner}','owner'),('${b}','${stranger}','owner');
 insert into public.business_entitlements(business_id,entitlement_key,status,source)
 values ('${a}','growth','active','manual'),('${b}','starter','active','manual');`],{stdio:"pipe"});
check(await client.auth.signInWithPassword({email:"phase3f-owner@example.test",password}));
check(await other.auth.signInWithPassword({email:"phase3f-other@example.test",password}));
const bucket="website-visual-media",key=a+"/phase3f-test.webp";
const bytes=await readFile(new URL("../assets/website-templates/playful-800.webp",import.meta.url));
check(await admin.storage.from(bucket).upload(key,bytes,{contentType:"image/webp",upsert:false}));
assert.ok((await client.storage.from(bucket).download(key)).error,"Direct owner storage access must be denied");
assert.ok((await other.storage.from(bucket).download(key)).error,"Foreign storage access must be denied");
const anon=createClient(API_URL,ANON_KEY,options);
assert.ok((await anon.storage.from(bucket).download(key)).error,"Private object leaked");
const asset=check(await client.rpc("website_visual_register_asset",{b:a,storage_key:key,alt:"Local test image"}));
assert.ok((await other.rpc("website_visual_register_asset",{b:a,storage_key:a+"/foreign.webp",alt:"Denied"})).error);
const doc=createDefaultWebsiteDocument("wb_modern","Disposable Phase 3F");
doc.pages[0].sections.find(s=>s.type==="hero").mediaIds=[asset];
check(await client.rpc("website_visual_opt_in",{b:a,d:doc}));
const first=check(await client.rpc("website_visual_publish_checked",{b:a,expected:1,expected_pointer:null}));
const noImage=structuredClone(doc);
noImage.pages[0].sections.find(s=>s.type==="hero").mediaIds=[];
check(await client.rpc("website_visual_save",{b:a,expected:1,d:noImage}));
const second=check(await client.rpc("website_visual_publish_checked",{b:a,expected:2,expected_pointer:first}));
check(await client.rpc("website_visual_rollback_checked",{b:a,revision:first,expected_pointer:second}));
const refs=check(await client.from("website_visual_revision_assets").select("asset_id").eq("business_id",a).eq("revision_id",first));
assert.equal(refs[0].asset_id,asset);
const signed=check(await admin.storage.from(bucket).createSignedUrl(key,2)).signedUrl;
assert.equal((await fetch(signed)).status,200);
await new Promise(resolve=>setTimeout(resolve,3500));
assert.notEqual((await fetch(signed)).status,200,"Expired signed URL remained valid");
const renewed=check(await admin.storage.from(bucket).createSignedUrl(key,60)).signedUrl;
assert.equal((await fetch(renewed)).status,200);
assert.equal(check(await admin.storage.from(bucket).download(key)).size,bytes.length);
execFileSync("psql",[DB_URL,"-X","-v","ON_ERROR_STOP=1","-c",`
 update public.website_visual_rollout set enabled=true;
 update public.business_website_settings set custom_domain='phase3f.example.test',
  domain_status='connected',guided_launch=true where business_id='${a}';
 insert into public.platform_website_subdomains(business_id,label) values ('${a}','phase3f-rentals');`],{stdio:"pipe"});
check(await client.rpc("website_visual_set_renderer",{b:a,target:"builder",confirmed:true}));
if(process.env.PHASE3F_STATE_FILE)await writeFile(process.env.PHASE3F_STATE_FILE,JSON.stringify({a,b,asset,first,second}));
console.log("Disposable Supabase storage upload, private access, signed expiry/renewal and revision rollback passed.");
