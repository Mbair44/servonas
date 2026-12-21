import {ContextHelp} from "@/components/ContextHelp";
import AuthForm from "@/components/AuthForm";
import {redirect} from "next/navigation";
import {minimalRegistrationEnabled} from "@/lib/minimalRegistration";
import {isSecureFoundationPaused} from "@/lib/secureFoundationRollout";
import {validInvitedSignup} from "@/lib/authRegistrationPermit";
import Link from "next/link";
import {isWebsiteFirstSource} from "@/lib/websiteFirstConfig";
import { signUp } from "../auth/actions";
import {createSupabaseServerClient, hasSupabaseAuthCookies} from "@/lib/supabaseServer";
import {cookies} from "next/headers";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const query = await searchParams;
  const cookieStore=await cookies();
  let signedIn=false;
  if(hasSupabaseAuthCookies(cookieStore))try{
    const supabase=await createSupabaseServerClient();
    const {data:{user}}=await supabase.auth.getUser();
    signedIn=Boolean(user);
  }catch(error){
    console.warn("Signup page auth lookup skipped",{message:error instanceof Error?error.message:String(error)});
  }
  if(signedIn)redirect("/app");
  const paused=await isSecureFoundationPaused();
  if(paused&&!await validInvitedSignup(query.next,query.email??""))return <main className="auth-shell"><section className="auth-card">
    <Link href="/" className="auth-logo"><img src="/servonas-logo.svg" alt="Servonas"/></Link>
    <h1>Registration is temporarily unavailable</h1>
    <p>New workspaces are currently paused. Existing customers can still sign in.</p>
    <div className="sv-actions"><Link className="sv-button" href="/early-access">Join Early Access</Link><Link className="sv-button sv-secondary" href="/login">Log in</Link></div><p>Joining the waitlist does not create an account.</p>
  </section></main>;
  return (
    <><AuthForm
      title="Create your account"
      subtitle="Start building your Servonas workspace."
      action={signUp}
      mode="signup"
      invitationOnly={paused}
      initialBusinessName={cookieStore.get("servonas_signup_business_name")?.value??""}
      minimalRegistration={minimalRegistrationEnabled()&&!isWebsiteFirstSource(query.source)&&(!query.next||["/setup","/setup/start","/app"].includes(query.next))}
      error={query.error}
      next={query.next}
      email={query.email}
      utmContent={query.utm_content}
      source={query.source}
    /><ContextHelp topic="registration"/><ContextHelp topic="google"/></>
  );
}
