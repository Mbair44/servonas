"use server";
import {redirect} from "next/navigation";
import {cookies} from "next/headers";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {claimWebsiteBuilderDraftForUser,clearWebsiteBuilderDraftCookie} from "@/lib/websiteBuilderDraft";
import {finalizeWorkspaceSlug,isWorkspaceSlug} from "@/lib/workspaceSlug";
import {onboardingJourney,recentSignIn} from "@/lib/onboardingAuth";

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fail(message:string,business?:string):never{
 const q=new URLSearchParams({error:message});if(business&&uuid.test(business))q.set("business",business);
 redirect("/setup?"+q);
}
export async function saveInitialBusiness(form:FormData){
 const db=await createSupabaseServerClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user||!user.email_confirmed_at)redirect("/login?next=/setup");
 const journey=onboardingJourney(form.get("journey")),name=String(form.get("name")??"").trim();
 if(!journey||name.length<2||name.length>120)fail("Enter a business name and choose a journey.");
 const rawSlug=String(form.get("slug")??"").trim().toLowerCase();
 const slug=rawSlug?finalizeWorkspaceSlug(rawSlug):null;
 if(rawSlug&&(!slug||!isWorkspaceSlug(slug)||slug.length>64))fail("Enter a valid workspace URL.");
 const {data,error}=await db.rpc("provision_customer_onboarding",{p_name:name,p_journey:journey,p_slug:slug});
 if(error?.code==="23505")fail("That workspace URL is already taken. Choose another.");
 if(error||!data)fail("Could not save your workspace. If you already have a business, choose it below.");
 redirect("/setup?business="+encodeURIComponent(String(data))+(journey==="external"?"&step=3":""));
}
export async function optInBusiness(form:FormData){
 const id=String(form.get("business")??""),journey=onboardingJourney(form.get("journey"));
 if(!uuid.test(id)||!journey)fail("Choose a business and journey.");
 const db=await createSupabaseServerClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user||!user.email_confirmed_at)redirect("/login?next=/setup");
 const {error}=await db.rpc("opt_in_customer_onboarding",{p_business_id:id,p_journey:journey});
 if(error)fail("Only the business owner can enable setup.");
 redirect("/setup?business="+encodeURIComponent(id));
}
export async function saveSetupProgress(form:FormData){
 const id=String(form.get("business")??""),step=Number(form.get("step"));
 const skipped=form.getAll("skipped").map(String);
 if(!uuid.test(id))fail("Invalid workspace.");
 const db=await createSupabaseServerClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)redirect("/login?next=/setup");
 const {error}=await db.rpc("save_customer_onboarding",{p_business_id:id,p_step:step,p_skipped:skipped});
 if(error)fail("Your progress could not be saved.",id);
 if(form.get("exit")==="yes")redirect("/app");
 redirect("/setup?business="+encodeURIComponent(id));
}
export async function retryDraftClaim(){
 const db=await createSupabaseServerClient(),{data:{user}}=await db.auth.getUser();
 if(!user)redirect("/login?next=/setup");
 const admin=getSupabaseAdmin();let slug:string|undefined;
 if(admin)try{slug=(await claimWebsiteBuilderDraftForUser(admin,user.id))?.businessSlug;}catch{}
 if(slug)redirect("/onboarding?business="+encodeURIComponent(slug)+"&websiteStep=preview");
 fail("The draft could not be claimed. Check that you signed in with its verified email and setup is available.");
}
export async function discardDraftCookie(){
 await clearWebsiteBuilderDraftCookie();redirect("/setup");
}
export async function linkGoogle(){
 const db=await createSupabaseServerClient(),{data:{user}}=await db.auth.getUser();
 if(!user||!recentSignIn(user.last_sign_in_at))redirect("/setup/account?error=Sign%20in%20again%20before%20connecting%20Google.");
 const origin=process.env.NEXT_PUBLIC_SITE_URL;
 if(!origin)redirect("/setup/account?error=Google%20connection%20is%20unavailable.");
 const callback=new URL("/auth/callback",origin);
 callback.searchParams.set("next","/setup/account");
 const {data,error}=await db.auth.linkIdentity({provider:"google",options:{
  redirectTo:callback.toString(),skipBrowserRedirect:true,queryParams:{prompt:"select_account"}
 }});
 if(error||!data.url)redirect("/setup/account?error=Google%20connection%20is%20unavailable.");
 const store=await cookies();
 store.set("servonas_google_link",user.id,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:600});
 redirect(data.url);
}
export async function signInAgain(){
 const db=await createSupabaseServerClient();
 await db.auth.signOut({scope:"local"});
 redirect("/login?next=/setup/account");
}
