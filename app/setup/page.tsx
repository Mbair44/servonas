import Link from "next/link";
import {redirect} from "next/navigation";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {getWebsiteBuilderDraftToken} from "@/lib/websiteBuilderDraft";
import {saveInitialBusiness,optInBusiness,retryDraftClaim,discardDraftCookie} from "./actions";
import {RentalSetupWorkspace} from "@/components/RentalSetupWorkspace";
import {CustomerSetupLayout,JourneyFields} from "@/components/CustomerSetupLayout";
import {googleDisplayName} from "@/lib/onboardingAuth";

export default async function Setup({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){
 const q=await searchParams,db=await createSupabaseServerClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)redirect("/signup?next=/setup");
 if(!user.email_confirmed_at)return <main className="auth-shell"><section className="auth-card"><h1>Verify your email</h1><p>Confirm your email before setting up a business.</p><Link href="/auth/confirm">Verification help</Link></section></main>;
 const {data:members,error}=await db.from("business_members").select("role,businesses!inner(id,name,slug,is_deleted)").eq("user_id",user.id).eq("businesses.is_deleted",false);
 const {data:states,error:stateError}=await db.from("customer_onboarding").select("business_id,journey,current_step,skipped_tasks");
 const rows=(members??[]).map(m=>({role:m.role,business:m.businesses as unknown as {id:string;name:string;slug:string}}));
 const selected=rows.find(r=>r.business.id===q.business);
 const state=(states??[]).find(s=>s.business_id===selected?.business.id);
 const draft=Boolean(await getWebsiteBuilderDraftToken());
 const displayName=googleDisplayName(user.identities)||String(user.user_metadata?.full_name??"");
 if(!draft&&!error&&!stateError&&state&&selected&&["owner","admin"].includes(selected.role)){
  return <RentalSetupWorkspace db={db} business={selected.business} state={state} requestedStep={q.step}
   identity={displayName?`Signed in as ${displayName} · ${user.email}`:`Signed in as ${user.email}`} error={q.error}/>;
 }
 return <CustomerSetupLayout title={state?"Your setup progress":"Tell us about your business"}
  identity={displayName?`Signed in as ${displayName} · ${user.email}`:`Signed in as ${user.email}`}
  step={state?.current_step??1}>
  {q.error&&<p className="auth-error" role="alert">{q.error}</p>}
  {(error||stateError)&&<p role="alert">Setup could not be loaded. Please refresh and try again.</p>}
  {draft?<section><h2>Continue your website draft</h2><p>Use the verified email that created the draft.</p>
   <form action={retryDraftClaim}><button className="sv-button">Claim draft</button></form>
   <form action={discardDraftCookie}><button className="text-button">Continue without this draft</button></form>
  </section>:!error&&!stateError&&state&&selected?
   <section><h2>{selected.business.name}</h2><Link href={`/app/${selected.business.slug}`}>Open workspace</Link></section>
  :!error&&!stateError&&rows.length>0?
   <section><h2>Your existing workspaces</h2><p>Choose a workspace to resume or opt in. Existing settings stay unchanged.</p>
    {rows.map(({business,role})=><div className="setup-workspace" key={business.id}>
     <strong>{business.name}</strong>
     {states?.some(s=>s.business_id===business.id)?<Link href={`/setup?business=${business.id}`}>Resume setup</Link>:
      role==="owner"?<form action={optInBusiness}><input type="hidden" name="business" value={business.id}/><JourneyFields/><button className="sv-button">Opt in</button></form>:
      <Link href={`/app/${business.slug}`}>Open workspace</Link>}
    </div>)}
   </section>
  :!error&&!stateError?<form action={saveInitialBusiness} className="setup-form">
    <label>Business name<input name="name" required minLength={2} maxLength={120} autoComplete="organization"/></label>
    <label>Workspace URL <small>Optional. Leave blank to generate one.</small><input name="slug" maxLength={64} placeholder="your-rental-business" autoCapitalize="none" /></label>
    <JourneyFields/>
    <button className="sv-button" type="submit">Save and continue</button>
   </form>:null}
 </CustomerSetupLayout>;
}
