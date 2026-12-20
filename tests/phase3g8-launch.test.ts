import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {pricingPlanCatalog,PLATFORM_FEE_BASIS_POINTS,PLATFORM_FEE_MONTHLY_CAP_CENTS} from "../lib/pricing/catalog";
import {entitlementCatalog} from "../lib/entitlements/catalog";
import {loadBillingCycleBounds} from "../lib/pricing/billingCycle";

test("public pricing uses the approved catalog and entitlements",()=>{
 assert.deepEqual(["starter","growth","scale"].map(k=>pricingPlanCatalog[k as "starter"|"growth"|"scale"].monthlyPriceCents),[0,5000,15000]);
 assert.equal(pricingPlanCatalog.starter.manualBookingLimit,10);
 assert.equal(PLATFORM_FEE_BASIS_POINTS,300);
 assert.equal(PLATFORM_FEE_MONTHLY_CAP_CENTS,9900);
 assert.ok(entitlementCatalog.scale.capabilities.includes("advanced_reporting"));
});

test("Starter cycle uses the verified tenant entitlement without a pricing profile",async()=>{
 const calls:{table:string;filters:unknown[][]}[]=[];
 const db={from(table:string){
  const entry={table,filters:[] as unknown[][]};calls.push(entry);
  const q:any={select(){return q},eq(...args:unknown[]){entry.filters.push(args);return q},
   contains(...args:unknown[]){entry.filters.push(args);return q},lte(){return q},or(){return q},order(){return q},limit(){return q},
   async maybeSingle(){return {data:table==="business_entitlements"?{starts_at:"2026-12-01T00:00:00Z"}:null,error:null}}};
  return q;
 },async rpc(name:string,args:any){assert.equal(name,"pricing_billing_cycle_bounds");assert.equal(args.p_anchor,"2026-12-01T00:00:00Z");
  return {data:[{cycle_starts_at:"2026-12-01T00:00:00Z",cycle_ends_at:"2027-01-01T00:00:00Z"}],error:null}}};
 const b=await loadBillingCycleBounds(db as any,"tenant-a","2026-12-20T00:00:00Z");
 assert.equal(b?.end,"2027-01-01T00:00:00Z");
 assert.ok(calls.every(c=>c.filters.some(f=>f[0]==="business_id"&&f[1]==="tenant-a")));
 assert.ok(calls[1].filters.some(f=>f[0]==="source"&&f[1]==="system"));
});

test("paid cycle uses its existing anchor; database failures fail closed",async()=>{
 const db={from(){const q:any={select(){return q},eq(){return q},async maybeSingle(){return {data:{billing_anchor_at:"2026-12-02",rollout_enabled:true,plan_key:"growth"},error:null}}};return q},
  async rpc(){return {data:[{cycle_starts_at:"2026-12-02",cycle_ends_at:"2027-01-02"}],error:null}}};
 assert.equal((await loadBillingCycleBounds(db as any,"tenant-b"))?.profile?.plan_key,"growth");
 const failing={from(){const q:any={select(){return q},eq(){return q},async maybeSingle(){return {error:{code:"failure"}}}};return q}};
 assert.equal(await loadBillingCycleBounds(failing as any,"tenant-b"),null);
});

test("fee reporting preserves existing profile anchors even when rollout is disabled",async()=>{
 const db={from(){const q:any={select(){return q},eq(){return q},async maybeSingle(){return {
  data:{billing_anchor_at:"2026-12-03",rollout_enabled:false,plan_key:"growth"},error:null}}};return q},
  async rpc(_name:string,args:any){assert.equal(args.p_anchor,"2026-12-03");return {
   data:[{cycle_starts_at:"2026-12-03",cycle_ends_at:"2027-01-03"}],error:null}}};
 assert.equal((await loadBillingCycleBounds(db as any,"paid-tenant","2026-12-20",true))?.start,"2026-12-03");
});

test("signup checks the pause before creating an identity; login stays available",()=>{
 const actions=readFileSync("app/auth/actions.ts","utf8");
 const signup=actions.split("export async function signUp(")[1].split("export async function resendSignupVerification")[0];
 assert.ok(signup.indexOf("isSecureFoundationPaused()")>=0);
 assert.ok(signup.indexOf("isSecureFoundationPaused()")<signup.indexOf("supabase.auth.signUp("));
 const login=actions.split("export async function signIn(")[1].split("export async function signOut")[0];
 assert.ok(login.includes("signInWithPassword"));
 assert.ok(!login.includes("isSecureFoundationPaused"));
 const google=readFileSync("app/auth/google/start/route.ts","utf8");
 assert.ok(google.includes('mode==="signup"&&await isSecureFoundationPaused()'));
 assert.ok(google.includes("signInWithOAuth"));
});

test("auth hook blocks paused public signups while preserving pending invitations",async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
   create table public.secure_foundation_rollout_control(id boolean,paused boolean);
   insert into public.secure_foundation_rollout_control values(true,true);
   create table public.business_invitations(email text,accepted_at timestamptz,revoked_at timestamptz,expires_at timestamptz);
   create table public.platform_business_owner_setups(owner_email text,owner_status text);`);
  await db.exec(readFileSync("supabase/migrations/20261220153038_phase3g8_registration_guard.sql","utf8"));
  const check=async(email:string)=>((await db.query("select public.phase3g8_before_user_created(jsonb_build_object('user',jsonb_build_object('email',$1::text))) as result",[email])).rows[0] as any).result;
  assert.equal((await check("new@example.test")).error.http_code,403);
  await db.exec("insert into public.business_invitations values('invite@example.test',null,null,now()+interval '1 day')");
  assert.deepEqual(await check("INVITE@example.test"),{});
  await db.exec("update public.business_invitations set revoked_at=now()");
  assert.equal((await check("invite@example.test")).error.http_code,403);
  await db.exec("insert into public.platform_business_owner_setups values('owner@example.test','not_invited')");
  assert.deepEqual(await check("owner@example.test"),{});
  await db.exec("update public.secure_foundation_rollout_control set paused=false");
  assert.deepEqual(await check("new@example.test"),{});
  const perms=await db.query("select has_function_privilege('anon','public.phase3g8_before_user_created(jsonb)','execute') as anon,has_function_privilege('supabase_auth_admin','public.phase3g8_before_user_created(jsonb)','execute') as auth");
  assert.deepEqual(perms.rows[0],{anon:false,auth:true});
 }finally{await db.close()}
});
