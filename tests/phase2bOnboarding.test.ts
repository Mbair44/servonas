import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {safeAuthDestination,onboardingJourney,recentSignIn,googleDisplayName} from "../lib/onboardingAuth";
import {customerOnboardingReadiness} from "../lib/customerOnboardingReadiness";
import {createClient} from "@supabase/supabase-js";
import {rentalSetupSuggestions} from "../lib/customerOnboardingSuggestions";

test("redirects and identity helpers reject unsafe values",()=>{
 for(const s of ["//evil.example","/\\\\evil.example","https://evil.example","/\n/evil","javascript:alert(1)"])
  assert.equal(safeAuthDestination(s),"/app");
 assert.equal(safeAuthDestination("/setup?business=123"),"/setup?business=123");
 assert.equal(onboardingJourney("external"),"external");
 assert.equal(onboardingJourney("admin"),null);
 assert.equal(recentSignIn("2026-12-18T00:00:00Z",Date.parse("2026-12-18T00:05:00Z")),true);
 assert.equal(recentSignIn("2026-12-18T00:00:00Z",Date.parse("2026-12-18T00:10:00Z")),false);
 assert.equal(googleDisplayName([{provider:"google",identity_data:{given_name:"Alex",family_name:"Morgan"}}]),"Alex Morgan");
});
test("Supabase SDK constructs Google PKCE and email signup requests locally",async()=>{
 const requests:{url:string;body:unknown;authorization:string|null}[]=[];
 const user={id:"11111111-1111-4111-8111-111111111111",email:"alex@example.com",aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{},identities:[]};
 const fakeFetch:typeof fetch=async(input,init)=>{
  const url=String(input),headers=new Headers(init?.headers);
  requests.push({url,body:init?.body?JSON.parse(String(init.body)):null,authorization:headers.get("authorization")});
  const body=url.includes("/identities/authorize")?{url:"https://accounts.google.com/authorize"}:
   url.includes("/user")?user:{user};
  return new Response(JSON.stringify(body),{status:200,headers:{"content-type":"application/json"}});
 };
 const db=createClient("https://example.supabase.co","test-key",{auth:{flowType:"pkce",persistSession:false,autoRefreshToken:false},global:{fetch:fakeFetch}});
 const signup=await db.auth.signUp({email:user.email,password:"long password",options:{data:{first_name:"Alex",last_name:"Morgan"},emailRedirectTo:"https://servonas.example/auth/callback?next=/setup"}});
 assert.equal(signup.error,null);
 assert.equal((requests[0].body as {data:{first_name:string}}).data.first_name,"Alex");
 assert.match(requests[0].url,/redirect_to=/);
 const oauth=await db.auth.signInWithOAuth({provider:"google",options:{redirectTo:"https://servonas.example/auth/callback?next=/setup",skipBrowserRedirect:true,scopes:"openid email profile"}});
 const url=new URL(oauth.data.url!);
 assert.equal(url.searchParams.get("provider"),"google");
 assert.equal(url.searchParams.get("code_challenge_method"),"s256");
 assert.equal(url.searchParams.get("redirect_to"),"https://servonas.example/auth/callback?next=/setup");
 const payload=Buffer.from(JSON.stringify({sub:user.id,exp:Math.floor(Date.now()/1000)+3600})).toString("base64url");
 const token=`eyJhbGciOiJIUzI1NiJ9.${payload}.${Buffer.from("test-signature").toString("base64url")}`;
 const session=await db.auth.setSession({access_token:token,refresh_token:"test-refresh"});
 assert.equal(session.error,null);
 const link=await db.auth.linkIdentity({provider:"google",options:{redirectTo:"https://servonas.example/auth/callback",skipBrowserRedirect:true}});
 assert.equal(link.error,null);
 assert.equal(requests.at(-1)?.authorization,`Bearer ${token}`);
});
test("website readiness is independent of payment and booking",()=>{
 const result=customerOnboardingReadiness({journey:"new",websiteStatus:"published",activeInventory:1,
  paymentAccount:null,operationsConfirmed:false,paymentPolicyConfirmed:false,stripeConfigured:false});
 assert.equal(result.website,"published");assert.equal(result.bookingReady,false);
 assert.equal(result.onlinePaymentReady,false);
 assert.equal(rentalSetupSuggestions.depositPercent,50);
 assert.equal(rentalSetupSuggestions.stripe,"optional");
});
test("verified onboarding SQL, privileges, rollback and opt-in",async()=>{
 const db=new PGlite();
 try{
  const read=(p:string)=>readFile(p,"utf8");
  await db.exec(await read("tests/fixtures/phase2b-onboarding.sql"));
  const legacy=await read("supabase/migrations/20260727001000_epic_2_1_checkpoint_1_onboarding_foundation.sql");
  const base=legacy.match(/create or replace function public\.create_business_workspace[\s\S]*?end\$\$;/)?.[0];
  assert.ok(base);await db.exec(base);
  await db.exec(await read("supabase/migrations/20261218042106_phase2b_verified_onboarding.sql"));
  const a="11111111-1111-4111-8111-111111111111",b="22222222-2222-4222-8222-222222222222",c="33333333-3333-4333-8333-333333333333",d="44444444-4444-4444-8444-444444444444";
  await db.exec(`insert into auth.users values('${a}','a@example.com',now()),('${b}','b@example.com',now()),('${c}','c@example.com',null),('${d}','d@example.com',now())`);
  const scalar=async(sql:string)=>Object.values((await db.query(sql)).rows[0] as object)[0];
  const actor=async(id:string)=>db.exec(`reset role; select set_config('request.jwt.claim.sub','${id}',false); set role authenticated;`);
  assert.equal(await scalar("select has_function_privilege('anon','public.provision_customer_onboarding(text,text)','execute')"),false);
  assert.equal(await scalar("select has_function_privilege('authenticated','public.provision_customer_onboarding(text,text)','execute')"),true);
  assert.equal(await scalar("select prosecdef from pg_proc where oid='public.provision_customer_onboarding(text,text)'::regprocedure"),true);
  await db.exec("set role anon");
  await assert.rejects(db.exec("select provision_customer_onboarding('Anonymous','new')"),/permission denied/);
  await db.exec("reset role");
  await actor(c);
  await assert.rejects(db.exec("select provision_customer_onboarding('Unverified','new')"),/Verified email/);
  await actor(a);
  const id=await scalar("select provision_customer_onboarding('Bounce Co','new')");
  assert.equal(await scalar("select provision_customer_onboarding('Bounce Co','new')"),id);
  assert.equal(await scalar("select count(*)::int from customer_onboarding"),1);
  await db.exec("reset role");
  assert.equal(await scalar("select count(*)::int from business_members"),1);
  assert.equal(await scalar("select count(*)::int from business_entitlements"),1);
  assert.equal(await scalar("select count(*)::int from business_website_settings"),1);
  await actor(b);
  await assert.rejects(db.exec(`select opt_in_customer_onboarding('${id}','new')`),/Owner access/);
  await assert.rejects(db.exec(`select save_customer_onboarding('${id}',2,'{}')`),/Workspace access/);
  assert.equal(await scalar("select count(*)::int from customer_onboarding"),0);
  await db.exec("reset role");
  await db.exec(`create function fail_setup() returns trigger language plpgsql as $$begin raise exception 'injected';end$$;
   create trigger fail_setup before insert on customer_onboarding for each row execute function fail_setup();`);
  await actor(b);
  await assert.rejects(db.exec("select provision_customer_onboarding('Other Co','external')"),/injected/);
  await db.exec("reset role;drop trigger fail_setup on customer_onboarding");
  assert.equal(await scalar("select count(*)::int from businesses"),1);
  assert.equal(await scalar("select count(*)::int from business_members"),1);
  assert.equal(await scalar("select count(*)::int from business_entitlements"),1);
  await actor(b);
  const external=await scalar("select provision_customer_onboarding('Other Co','external')");
  await db.exec(`select save_customer_onboarding('${external}',4,array['payments'])`);
  await assert.rejects(db.exec(`select save_customer_onboarding('${external}',2,array[]::text[])`),/not enabled/);
  await db.exec("reset role");
  assert.equal(await scalar("select count(*)::int from business_website_settings"),1);
  await actor(d);
  const legacyId=await scalar("select (create_business_workspace('Legacy Co','legacy-co','d@example.com','rentals','#2563eb','[]')).id");
  await db.exec("reset role");
  const entitlementBefore=await scalar(`select to_jsonb(e) from business_entitlements e where business_id='${legacyId}'`);
  await actor(d);
  await db.exec(`select opt_in_customer_onboarding('${legacyId}','migrate')`);
  await db.exec("reset role");
  assert.deepEqual(await scalar(`select to_jsonb(e) from business_entitlements e where business_id='${legacyId}'`),entitlementBefore);
  assert.equal(await scalar(`select count(*)::int from business_website_settings where business_id='${legacyId}'`),0);
  await db.exec("update secure_foundation_rollout_control set paused=true");
  await actor(c);
  assert.equal(await scalar("select count(*)::int from customer_onboarding"),0);
 }finally{await db.close();}
});
