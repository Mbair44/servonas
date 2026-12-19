import Link from "next/link";
import type {ReactNode} from "react";

export const journeys=[
 {value:"new",title:"Starting a rental business",description:"Set up a new rental workspace."},
 {value:"migrate",title:"Moving an existing business",description:"Prepare to bring your rental business over."},
 {value:"external",title:"Keeping my existing website",description:"Use Servonas to manage bookings."}
];
export function JourneyFields(){
 return <fieldset className="setup-journeys"><legend>How will you use Servonas?</legend>
  {journeys.map((j,i)=><label key={j.value}><input type="radio" name="journey" value={j.value} defaultChecked={i===0}/><span><strong>{j.title}</strong><small>{j.description}</small></span></label>)}
 </fieldset>;
}
export function CustomerSetupLayout({title,identity,step,external=false,children}:{title:string;identity:string;step:number;external?:boolean;children:ReactNode}){
 return <main className="setup-shell"><section className="setup-card">
  <Link href="/" className="auth-logo"><img src="/servonas-logo.svg" alt="Servonas"/></Link>
  <div className="setup-kicker">Rental business setup</div>
  <h1>{title}</h1><p>{identity}</p>
  <ol className="setup-progress" aria-label="Setup steps">
   {(external?["Business","Rentals","Operations","Booking"]:["Business","Branding","Rentals","Operations","Launch"]).map((s,i)=>
    <li key={s} aria-current={step===(external?[1,3,4,5][i]:i+1)?"step":undefined}><span>{i+1}</span>{s}</li>)}
  </ol>
  {children}
  <div className="setup-links"><Link href="/app">Workspaces</Link><Link href="/setup/account">Sign-in methods</Link></div>
 </section></main>;
}
