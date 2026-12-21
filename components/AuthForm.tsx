"use client";

import Link from "next/link";
import {useActionState,useEffect,useRef,useState,type FormEvent} from "react";
import {trackGoogleAdsSignupConversion} from "@/lib/googleAds";
import {isWebsiteFirstSource} from "@/lib/websiteFirstConfig";
import {acquisitionSessionId} from "@/components/AcquisitionFunnelTracker";

type AuthActionResult={signupCompleted:boolean;userId:string|null;redirectTo:string}|null|void;

function PasswordVisibilityIcon({visible}:{visible:boolean}){
 return visible
  ?<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.7a2 2 0 002.7 2.7M9.9 4.3A10.7 10.7 0 0112 4c5.5 0 9 6 9 6a16.8 16.8 0 01-2.1 2.8M6.6 6.6C4.3 8.1 3 10 3 10s3.5 6 9 6a9.6 9.6 0 004.1-.9"/></svg>
  :<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.5"/></svg>;
}

export default function AuthForm({
  title,
  subtitle,
  action,
  mode,
  error,
  next,
  email,
  utmContent,
  source,
  minimalRegistration=false,
  initialBusinessName="",
  invitationOnly=false,
  registrationAvailable=true,
}: {
  title: string;
  subtitle: string;
  action: (fd: FormData) => AuthActionResult | Promise<AuthActionResult>;
  mode: "login" | "signup" | "forgot" | "reset";
  error?: string;
  next?: string;
  email?: string;
  utmContent?: string;
  source?: string;
  minimalRegistration?:boolean;
  initialBusinessName?:string;
  invitationOnly?:boolean;
  registrationAvailable?:boolean;
}) {
  const isSignup = mode === "signup";
  const isReset = mode === "reset";
  const requiresConfirmation = isReset;
  const [password,setPassword]=useState("");
  const [confirmation,setConfirmation]=useState("");
  const [showPassword,setShowPassword]=useState(false);
  const [showConfirmation,setShowConfirmation]=useState(false);
  const [attempted,setAttempted]=useState(false);
  const [hydrated,setHydrated]=useState(false);
  useEffect(()=>{setHydrated(true);},[]);
  const [contentLead,setContentLead]=useState(utmContent??"");
  const [marketingVisitorId,setMarketingVisitorId]=useState(""),[marketingSessionId,setMarketingSessionId]=useState("");
  const [websiteAcquisitionSessionId,setWebsiteAcquisitionSessionId]=useState("");
  const trackedSignup=useRef<string|null>(null);
  const [actionResult,formAction,pending]=useActionState(async(_previous:AuthActionResult,formData:FormData)=>await action(formData),null);
  useEffect(()=>{
    if(!actionResult)return;
    if(actionResult.signupCompleted&&actionResult.userId&&trackedSignup.current!==actionResult.userId){
      trackedSignup.current=actionResult.userId;
      let navigated=false;
      const navigate=()=>{
        if(navigated)return;
        navigated=true;
        window.location.assign(actionResult.redirectTo);
      };
      const fallback=window.setTimeout(navigate,900);
      const handedToGoogle=trackGoogleAdsSignupConversion(actionResult.userId,()=>{
        window.clearTimeout(fallback);
        navigate();
      });
      if(!handedToGoogle){
        window.clearTimeout(fallback);
        navigate();
      }
      return;
    }
    window.location.assign(actionResult.redirectTo);
  },[actionResult]);
  const acquisitionSource=isWebsiteFirstSource(source)||source==="servonas.com";
  useEffect(()=>{try{if(!contentLead)setContentLead(window.localStorage.getItem("servonas.utm_content")??"");setMarketingVisitorId(window.localStorage.getItem("servonas.visitor_id")??"");setMarketingSessionId(window.sessionStorage.getItem("servonas.session_id")??"");if(acquisitionSource&&source)setWebsiteAcquisitionSessionId(acquisitionSessionId(source));}catch{}},[acquisitionSource,contentLead,source]);
  const passwordsDiffer=requiresConfirmation&&confirmation.length>0&&password!==confirmation;
  const passwordMissing=attempted&&(isSignup||isReset)&&!password;
  const passwordTooShort=(isSignup||isReset)&&password.length>0&&password.length<8;
  const confirmationMissing=attempted&&requiresConfirmation&&!confirmation;
  const confirmationTooShort=requiresConfirmation&&confirmation.length>0&&confirmation.length<8;
  const passwordError=passwordMissing||passwordTooShort;
  const confirmationError=confirmationMissing||confirmationTooShort||passwordsDiffer;
  const preventInvalidPasswordSubmit=(event:FormEvent<HTMLFormElement>)=>{
    setAttempted(true);
    if(requiresConfirmation&&(!password||password.length<8||!confirmation||confirmation.length<8||password!==confirmation)){
      event.preventDefault();
    }
  };
  const preservedQuery = new URLSearchParams();
  if (next) preservedQuery.set("next", next);
  if (email) preservedQuery.set("email", email);
  if (contentLead) preservedQuery.set("utm_content", contentLead);
  if (acquisitionSource&&source) preservedQuery.set("source", source);
  const queryString = preservedQuery.toString();
  const googleQuery=new URLSearchParams({mode:mode==="signup"?"signup":"login"});
  googleQuery.set("next",minimalRegistration?"/setup/start":next??(isSignup&&isWebsiteFirstSource(source)?`/onboarding?source=${source}`:isSignup?"/setup":"/app"));

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <Link href="/" className="auth-logo"><img src="/servonas-logo.svg" alt="Servonas" /></Link>
        <h1>{title}</h1>
        <p>{subtitle}</p>
        {minimalRegistration&&isSignup&&<p>No credit card required.</p>}
        {error && <div className="auth-error">{error}</div>}
        {invitationOnly&&<p>Use the email address this invitation was sent to.</p>}
        {(mode==="signup"||mode==="login")&&!invitationOnly&&<>
          <Link className="sv-button sv-secondary sv-full" href={`/auth/google/start?${googleQuery}`} prefetch={false}>Continue with Google</Link>
          <p className="auth-divider">or use email</p>
        </>}
        <form action={formAction} className="auth-form" data-hydrated={hydrated} noValidate onSubmit={preventInvalidPasswordSubmit}>
          {next && <input type="hidden" name="next" value={next} />}
          {isSignup&&contentLead&&<input type="hidden" name="utmContent" value={contentLead}/>}
          {isSignup&&acquisitionSource&&source&&<input type="hidden" name="source" value={source}/>}
          {isSignup&&websiteAcquisitionSessionId&&<input type="hidden" name="acquisitionSessionId" value={websiteAcquisitionSessionId}/>}
          {minimalRegistration&&isSignup&&<>
            <input type="hidden" name="minimalRegistration" value="1"/>
            <label>Business name<input name="businessName" defaultValue={initialBusinessName} autoComplete="organization" required minLength={2} maxLength={120}/></label>
          </>}
          {isSignup&&!minimalRegistration&&<>
            <label>First name<input name="firstName" autoComplete="given-name" required maxLength={100}/></label>
            <label>Last name<input name="lastName" autoComplete="family-name" required maxLength={100}/></label>
          </>}
          {isSignup&&marketingVisitorId&&<input type="hidden" name="marketingVisitorId" value={marketingVisitorId}/>}
          {isSignup&&marketingSessionId&&<input type="hidden" name="marketingSessionId" value={marketingSessionId}/>}
          {!isReset && (
            <label>
              Email
              <input name="email" type="email" autoComplete="email" defaultValue={email} required />
            </label>
          )}
          {mode !== "forgot" && (
            <label>
              Password
              <span className="auth-password-field">
                <input name="password" type={showPassword?"text":"password"} autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={8} required value={password} onChange={event=>setPassword(event.target.value)} aria-invalid={passwordError} aria-describedby={passwordError?"password-error":undefined}/>
                <button type="button" onClick={()=>setShowPassword(value=>!value)} aria-label={showPassword?"Hide password":"Show password"} aria-pressed={showPassword}><PasswordVisibilityIcon visible={showPassword}/></button>
              </span>
              {passwordMissing&&<span className="auth-field-error" id="password-error" role="alert">Enter a password.</span>}
              {passwordTooShort&&<span className="auth-field-error" id="password-error" role="alert">Password must be at least 8 characters.</span>}
            </label>
          )}
          {requiresConfirmation && (
            <label>
              Confirm password
              <span className="auth-password-field">
                <input name="confirmPassword" type={showConfirmation?"text":"password"} autoComplete="new-password" minLength={8} required value={confirmation} onChange={event=>setConfirmation(event.target.value)} aria-invalid={confirmationError} aria-describedby={confirmationError?"password-confirmation-error":undefined}/>
                <button type="button" onClick={()=>setShowConfirmation(value=>!value)} aria-label={showConfirmation?"Hide confirmed password":"Show confirmed password"} aria-pressed={showConfirmation}><PasswordVisibilityIcon visible={showConfirmation}/></button>
              </span>
              {confirmationMissing&&<span className="auth-field-error" id="password-confirmation-error" role="alert">Confirm your password.</span>}
              {!confirmationMissing&&confirmationTooShort&&<span className="auth-field-error" id="password-confirmation-error" role="alert">Confirmation must be at least 8 characters.</span>}
              {!confirmationMissing&&!confirmationTooShort&&passwordsDiffer&&<span className="auth-field-error" id="password-confirmation-error" role="alert">Passwords do not match.</span>}
            </label>
          )}
          <button className="sv-button sv-full" type="submit" disabled={pending||passwordTooShort||confirmationTooShort||passwordsDiffer}>
            {pending?"Please wait…":mode === "login" ? "Log in" : mode === "signup" ? (minimalRegistration?"Get started for free":"Create account") : mode === "forgot" ? "Send reset link" : "Update password"}
          </button>
        </form>
        <div className="auth-links">
          {mode === "login" && (
            <>
              <Link href="/forgot-password">Forgot password?</Link>
              {!registrationAvailable&&<span>New to Servonas? <Link href="/early-access">Join Early Access</Link></span>}
              {registrationAvailable&&<span>New to Servonas? <Link href={`/signup${queryString ? `?${queryString}` : ""}`}>Create an account</Link></span>}
            </>
          )}
          {mode === "signup" && (
            <span>Already have an account? <Link href={`/login${queryString ? `?${queryString}` : ""}`}>Log in</Link></span>
          )}
        </div>
      </section>
    </main>
  );
}
