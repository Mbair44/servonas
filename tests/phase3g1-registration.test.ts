import test from "node:test";
import assert from "node:assert/strict";
import {createClient} from "@supabase/supabase-js";
import {minimalRegistrationEnabled,registrationName,validRegistrationName} from "../lib/minimalRegistration";

test("minimal registration is opt-in and validates untrusted business names",()=>{
 const before=process.env.PHASE3G_MINIMAL_REGISTRATION_ENABLED;
 try{
  delete process.env.PHASE3G_MINIMAL_REGISTRATION_ENABLED;
  assert.equal(minimalRegistrationEnabled(),false);
  process.env.PHASE3G_MINIMAL_REGISTRATION_ENABLED="true";
  assert.equal(minimalRegistrationEnabled(),true);
  for(const name of ["","x","a".repeat(121),"Acme\nRentals",null,42])assert.equal(validRegistrationName(name),false);
  assert.equal(registrationName("  Acme Rentals  "),"Acme Rentals");
 }finally{
  if(before===undefined)delete process.env.PHASE3G_MINIMAL_REGISTRATION_ENABLED;
  else process.env.PHASE3G_MINIMAL_REGISTRATION_ENABLED=before;
 }
});

test("email signup, cross-device code verification and Google use Supabase Auth contracts",async()=>{
 const requests:{url:string;body:any}[]=[];
 const user={id:"11111111-1111-4111-8111-111111111111",email:"owner@example.test",email_confirmed_at:"2026-12-20T00:00:00Z",aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{},identities:[{provider:"email"}]};
 const payload=Buffer.from(JSON.stringify({sub:user.id,exp:Math.floor(Date.now()/1000)+3600})).toString("base64url");
 const access_token="eyJhbGciOiJIUzI1NiJ9."+payload+"."+Buffer.from("test").toString("base64url");
 const fakeFetch:typeof fetch=async(input,init)=>{
  const url=String(input),body=init?.body?JSON.parse(String(init.body)):{};
  requests.push({url,body});
  const response=url.includes("/verify")?{access_token,refresh_token:"test-refresh",expires_in:3600,token_type:"bearer",user}
   :url.includes("/user")?user:{user};
  return new Response(JSON.stringify(response),{status:200,headers:{"content-type":"application/json"}});
 };
 const db=createClient("https://example.supabase.co","test-key",{auth:{flowType:"pkce",persistSession:false,autoRefreshToken:false},global:{fetch:fakeFetch}});
 const signup=await db.auth.signUp({email:user.email,password:"long password",options:{
  data:{registration_business_name:"Acme Rentals"},emailRedirectTo:"https://servonas.example/auth/callback?next=/setup/start"
 }});
 assert.equal(signup.error,null);
 assert.deepEqual(requests[0].body.data,{registration_business_name:"Acme Rentals"});
 const verified=await db.auth.verifyOtp({email:user.email,token:"123456",type:"signup"});
 assert.equal(verified.error,null);
 assert.equal(requests.at(-1)?.body.type,"signup");
 const oauth=await db.auth.signInWithOAuth({provider:"google",options:{redirectTo:"https://servonas.example/auth/callback?next=/setup/start",skipBrowserRedirect:true,scopes:"openid email profile"}});
 assert.equal(oauth.error,null);
 const url=new URL(oauth.data.url!);
 assert.equal(url.searchParams.get("provider"),"google");
 assert.equal(url.searchParams.get("code_challenge_method"),"s256");
 assert.match(url.searchParams.get("redirect_to")??"",/setup\/start/);
});
