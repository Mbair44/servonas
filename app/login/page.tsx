import {ContextHelp} from "@/components/ContextHelp";
import AuthForm from "@/components/AuthForm";
import {redirect} from "next/navigation";
import { signIn } from "../auth/actions";
import {createSupabaseServerClient, hasSupabaseAuthCookies} from "@/lib/supabaseServer";
import {cookies} from "next/headers";
import {isSecureFoundationPaused} from "@/lib/secureFoundationRollout";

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
    console.warn("Login page auth lookup skipped",{message:error instanceof Error?error.message:String(error)});
  }
  if(signedIn)redirect("/app");
  return (
    <><AuthForm
      title="Welcome back"
      subtitle="Log in to manage your business."
      action={signIn}
      mode="login"
      registrationAvailable={!await isSecureFoundationPaused()}
      error={query.error}
      next={query.next}
      email={query.email}
    /><ContextHelp topic="registration"/><ContextHelp topic="google"/></>
  );
}
