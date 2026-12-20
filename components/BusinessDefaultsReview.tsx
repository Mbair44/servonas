"use client";
import {useEffect,useRef,useState} from "react";
import {saveDefaults,saveDefaultsDraft} from "@/app/app/[businessSlug]/setup/defaults/actions";
import {validDefaultsInput} from "@/lib/businessDefaults";
type Draft={timezone:string;days:number[];opens:string;closes:string;deposit:number};
export type DefaultsSnapshot={timezone:string;country:string;deposit:number;fingerprint:string;days:number[];opens:string|null;closes:string|null;uniform:boolean;reviewed:string|null;skipped:string|null;draft:Draft|null;draft_version:number};
const weekdays=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
export function BusinessDefaultsReview({slug,initial}:{slug:string;initial:DefaultsSnapshot}){
 const d=initial.draft;
 const [timezone,setTimezone]=useState(d?.timezone??initial.timezone),[days,setDays]=useState(d?.days??initial.days);
 const [opens,setOpens]=useState(d?.opens??(initial.opens??"08:00").slice(0,5)),[closes,setCloses]=useState(d?.closes??(initial.closes??"20:00").slice(0,5));
 const [deposit,setDeposit]=useState(String(d?.deposit??(Number(initial.deposit)===0?50:initial.deposit)));
 const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[touched,setTouched]=useState(false);
 const version=useRef(initial.draft_version),queue=useRef<Promise<boolean>>(Promise.resolve(true)),last=useRef(""),blocked=useRef(false);
 const input:Draft={timezone,days,opens,closes,deposit:Number(deposit)};
 const current=useRef(input);current.current=input;
 const valid=validDefaultsInput({...input,confirmDeposit:true});
 useEffect(()=>{if(!d&&initial.timezone==="UTC"&&!initial.reviewed){try{setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC");}catch{}}},[d,initial.timezone,initial.reviewed]);
 function persist(){
  const work=queue.current.then(async()=>{
   const snapshot=current.current,signature=JSON.stringify(snapshot);
   if(blocked.current)return false;
   if(last.current===signature)return true;
   if(!validDefaultsInput({...snapshot,confirmDeposit:true})){setMessage("Complete valid settings to save your draft.");return false;}
   setMessage("Saving draft…");
   try{const result=await saveDefaultsDraft(slug,version.current,snapshot);
    if(!result.ok){setMessage(result.message);blocked.current=result.message.includes("another device");return false;}
    version.current=result.version;last.current=signature;setMessage("Draft saved");return true;
   }catch{setMessage("Draft save failed. Try again.");return false;}
  });queue.current=work;return work;
 }
 useEffect(()=>{if(!touched||busy)return;const timer=window.setTimeout(()=>void persist(),700);return()=>window.clearTimeout(timer);
 // The queue reads the latest values and serializes writes.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[timezone,days,opens,closes,deposit,touched,busy]);
 useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(touched&&JSON.stringify(current.current)!==last.current){e.preventDefault();e.returnValue="";}};
  window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[touched]);
 const change=()=>{setTouched(true);setMessage("Unsaved changes");};
 async function save(skip:boolean){
  setBusy(true);setMessage("");
  try{
   if(touched){
    if(skip&&!valid){if(!window.confirm("Skip without saving invalid changes?")){setBusy(false);return;}await queue.current;}
    else if(!await persist()){setBusy(false);return;}
   }
   const result=await saveDefaults(slug,{...current.current,confirmDeposit:confirm,fingerprint:initial.fingerprint,version:version.current,skip});
   if(result.ok){window.location.assign(skip?`/app/${encodeURIComponent(slug)}`:`/app/${encodeURIComponent(slug)}/setup?defaults=saved`);return;}
   setMessage(result.message);
  }catch{setMessage("Connection lost. Please try again.");}finally{setBusy(false);}
 }
 return <section className="setup-card defaults-review"><div className="setup-kicker">Optional business settings</div>
  <h1>Review business defaults</h1><p>Adjust these suggestions now or skip and return later. No payment, website or messaging feature will be activated.</p>
  <p><strong>Country and currency</strong> · {initial.country} / USD. Current rental checkout supports US dollars.</p>
  {!initial.uniform?<p role="alert">Your hours differ by day. Use booking settings to preserve your existing schedule.</p>:<>
   <label>Business timezone<input value={timezone} onChange={e=>{setTimezone(e.target.value);change();}} placeholder="America/New_York"/></label>
   <small>Your browser timezone is suggested until you confirm it.</small>
   <fieldset><legend>Business hours</legend><div className="defaults-days">{weekdays.map((day,i)=><label key={day}><input type="checkbox" checked={days.includes(i)} onChange={e=>{setDays(e.target.checked?[...days,i].sort():days.filter(x=>x!==i));change();}}/>{day}</label>)}</div>
    <div className="defaults-times"><label>Opens<input type="time" value={opens} onChange={e=>{setOpens(e.target.value);change();}}/></label><label>Closes<input type="time" value={closes} onChange={e=>{setCloses(e.target.value);change();}}/></label></div>
   </fieldset>
  </>}
  <p><strong>Rental period</strong> · One calendar day. Additional days use the full daily rate if enabled later. <a href={`/app/${encodeURIComponent(slug)}/booking`}>Edit rental pricing in booking settings</a>.</p>
  <fieldset><legend>Financial suggestion</legend><p>Current deposit: {initial.deposit}%. Suggested deposit: 50%. The remaining balance is normally due on delivery. This does not authorize automatic collection.</p>
   <label>Deposit percentage<input type="number" min="0" max="100" step="0.01" value={deposit} onChange={e=>{setDeposit(e.target.value);setConfirm(false);change();}}/></label>
   <label><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/> I confirm this deposit and the balance-on-delivery arrangement.</label>
   <small>Leave unchecked to keep the current deposit unchanged.</small>
  </fieldset>
  <p role="status" aria-live="polite">{message||"Draft changes save automatically."}</p>
  {message.includes("another device")&&<button className="text-button" onClick={()=>{if(window.confirm("Reload the saved draft? Unsaved edits will be replaced."))window.location.reload();}}>Reload saved draft</button>}
  <div className="setup-navigation"><button className="sv-button" disabled={busy||!valid||!initial.uniform} onClick={()=>void save(false)}>Save reviewed settings</button>
   <button className="text-button" disabled={busy} onClick={()=>void save(true)}>Skip and go to dashboard</button></div>
 </section>;
}
