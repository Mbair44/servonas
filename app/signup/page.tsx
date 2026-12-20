import {ContextHelp} from "@/components/ContextHelp";
import AuthForm from "@/components/AuthForm";
import {redirect} from "next/navigation";
import {minimalRegistrationEnabled} from "@/lib/minimalRegistration";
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
  return (
    <><AuthForm
      title="Create your account"
      subtitle="Start building your Servonas workspace."
      action={signUp}
      mode="signup"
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
