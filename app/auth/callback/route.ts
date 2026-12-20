import {NextResponse} from "next/server";
import {cookies} from "next/headers";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {getWebsiteFirstConfig} from "@/lib/websiteFirstConfig";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {claimWebsiteBuilderDraftForUser,getWebsiteBuilderDraftToken} from "@/lib/websiteBuilderDraft";
import {safeAuthDestination} from "@/lib/onboardingAuth";
import {isServonasPlatformAdmin} from "@/lib/platformAccess";
import {minimalRegistrationEnabled,minimalSetupPath} from "@/lib/minimalRegistration";
import {onboardingResumeDestination} from "@/lib/onboardingResume";

export async function GET(request:Request){
 const url=new URL(request.url),code=url.searchParams.get("code");
 const safeNext=safeAuthDestination(url.searchParams.get("next"));
 const store=await cookies(),linkUser=store.get("servonas_google_link")?.value;
 const fail=()=>NextResponse.redirect(new URL(linkUser?
  "/setup/account?error=Google%20connection%20failed.%20Please%20try%20again.":
  "/login?error=Sign-in%20failed%20or%20expired.%20Please%20try%20again.",url.origin));
 try{
  if(code&&!url.searchParams.has("error")){
   const db=await createSupabaseServerClient();
   const {error}=await db.auth.exchangeCodeForSession(code);
   if(!error){
    const {data:{user}}=await db.auth.getUser();
    if(user&&linkUser){
     store.delete("servonas_google_link");
     return NextResponse.redirect(new URL(user.id===linkUser?"/setup/account?linked=1":"/setup/account?error=Account%20changed.",url.origin));
    }
    if(user){
     const admin=getSupabaseAdmin();
     if(admin)try{
      const claimed=await claimWebsiteBuilderDraftForUser(admin,user.id);
      if(claimed?.businessSlug)return NextResponse.redirect(new URL(
       `/onboarding?business=${encodeURIComponent(claimed.businessSlug)}&websiteStep=preview`,url.origin));
     }catch{ /* Preserve the draft for an explicit retry. */ }
     if(await getWebsiteBuilderDraftToken())return NextResponse.redirect(new URL("/setup?draft=1",url.origin));
     const source=getWebsiteFirstConfig(user.user_metadata?.acquisition_source);
     if(url.searchParams.get("oauth")==="google"&&safeNext==="/app"&&!await isServonasPlatformAdmin(user)){
      const resume=await onboardingResumeDestination(db,user.id);
      if(resume)return NextResponse.redirect(new URL(resume,url.origin));
      const {count,error}=await db.from("business_members").select("business_id",{count:"exact",head:true}).eq("user_id",user.id);
      if(!error&&count===0)return NextResponse.redirect(new URL(minimalRegistrationEnabled()?minimalSetupPath:"/setup",url.origin));
     }
     const destination=source&&(safeNext==="/app"||safeNext==="/onboarding")?
      `/onboarding?source=${source.source}`:safeNext;
     return NextResponse.redirect(new URL(destination,url.origin));
    }
   }
  }
 }catch{ /* Return a recoverable error without exposing provider details. */ }
 if(linkUser)store.delete("servonas_google_link");
 return fail();
}
