import Link from "next/link";
import {redirect} from "next/navigation";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {linkGoogle,signInAgain} from "../actions";
export default async function Account({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){
 const db=await createSupabaseServerClient(),{data:{user}}=await db.auth.getUser(),q=await searchParams;
 if(!user)redirect("/login?next=/setup/account");
 const linked=user.identities?.some(i=>i.provider==="google");
 return <main className="setup-shell"><section className="setup-card"><h1>Sign-in methods</h1>
  <p>{user.email}</p>{q.error&&<p role="alert">{q.error}</p>}{q.linked&&<p>Google connection completed.</p>}
  {linked?<p>Google is connected.</p>:<><p>Connect a Google account to this signed-in account. Choose the account you intend to use.</p>
   <form action={linkGoogle}><button className="sv-button">Connect Google</button></form>
   <p>If your sign-in is older than ten minutes, sign in again first.</p>
   <form action={signInAgain}><button className="text-button">Sign in again</button></form></>}
  <Link href="/setup">Return to setup</Link>
 </section></main>;
}
