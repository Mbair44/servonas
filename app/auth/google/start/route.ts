import {NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {safeAuthDestination} from "@/lib/onboardingAuth";
import {isSecureFoundationPaused} from "@/lib/secureFoundationRollout";

export async function GET(request:Request){
 const url=new URL(request.url);
 const mode=url.searchParams.get("mode")==="signup"?"signup":"login";
 if(mode==="signup"&&await isSecureFoundationPaused())
  return NextResponse.redirect(new URL("/signup?unavailable=1",url.origin));
 const next=safeAuthDestination(url.searchParams.get("next"),mode==="signup"?"/setup":"/app");
 const failure=new URL(mode==="signup"?"/signup":"/login",url.origin);
 failure.searchParams.set("next",next);
 failure.searchParams.set("error","Google sign-in is unavailable. Please try again or use your password.");
 try{
  const configured=process.env.NEXT_PUBLIC_SITE_URL;
  if(process.env.NODE_ENV==="production"&&(!configured||new URL(configured).origin!==url.origin))
   return NextResponse.redirect(failure);
  const callback=new URL("/auth/callback",url.origin);
  callback.searchParams.set("next",next);
  callback.searchParams.set("oauth","google");
  const db=await createSupabaseServerClient();
  const {data,error}=await db.auth.signInWithOAuth({provider:"google",options:{
   redirectTo:callback.toString(),skipBrowserRedirect:true,scopes:"openid email profile"
  }});
  if(error||!data.url)return NextResponse.redirect(failure);
  return NextResponse.redirect(data.url);
 }catch{return NextResponse.redirect(failure);}
}
