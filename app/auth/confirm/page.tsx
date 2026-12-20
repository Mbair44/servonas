import {minimalRegistrationEnabled,minimalSetupPath} from "@/lib/minimalRegistration";
import {resendSignupVerification,verifyMinimalSignupCode} from "../actions";
import {isWebsiteFirstSource} from "@/lib/websiteFirstConfig";
export default async function Page({searchParams}:{searchParams:Promise<{email?:string;sent?:string;error?:string;next?:string;source?:string}>}){
 const {email,sent,error,next,source}=await searchParams,websiteSource=isWebsiteFirstSource(source)?source:"";
 return <main className="auth-shell"><section className="auth-card"><h1>Verify your email</h1>
  {sent==="1"?<p className="auth-success">A new verification email was requested. Check your inbox and spam folder.</p>:<p>We requested a confirmation link for <strong>{email||"your email address"}</strong>. Open it to activate your account and continue to Servonas.</p>}
  {error&&<p className="auth-error" role="alert">{error}</p>}
  {minimalRegistrationEnabled()&&next===minimalSetupPath&&<form action={verifyMinimalSignupCode} className="auth-form">
   {email?<><input type="hidden" name="email" value={email}/><p>Email: <strong>{email}</strong></p></>:<label>Email address<input required type="email" name="email" autoComplete="email"/></label>}
   <label>Verification code<input required name="token" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" maxLength={10}/></label>
   <button className="sv-button">Verify on this device</button>
   <small>Use the code from your verification email if you signed up on another device.</small>
  </form>}
  <form action={resendSignupVerification}>{next&&<input type="hidden" name="next" value={next}/>} {websiteSource&&<input type="hidden" name="source" value={websiteSource}/>}{minimalRegistrationEnabled()&&next===minimalSetupPath&&email?<input type="hidden" name="email" value={email}/>:<label>Email address<input required type="email" name="email" defaultValue={email??""} autoComplete="email"/></label>}<button className="sv-button">Resend verification email</button></form>
  <p><small>If no message appears after a few minutes, the Supabase Auth email provider must be checked by a Servonas administrator.</small></p>
 </section></main>;
}
