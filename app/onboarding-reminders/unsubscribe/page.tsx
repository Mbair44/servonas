import {verifyUnsubscribe} from "@/lib/onboardingSupport/reminders";
import {unsubscribe} from "./actions";
export const dynamic="force-dynamic";
export default async function Unsubscribe({searchParams}:{searchParams:Promise<{token?:string;done?:string}>}){
 const {token,done}=await searchParams,valid=verifyUnsubscribe(token??"",process.env.ONBOARDING_REMINDER_SIGNING_SECRET??"");
 return <main className="setup-shell"><section className="setup-card"><h1>Setup reminders</h1>
 {done==="1"?<p>Reminders have been stopped.</p>:valid?<><p>Confirm to stop setup reminder emails.</p><form action={unsubscribe.bind(null,token!)}><button className="sv-button">Stop reminders</button></form></>:<p>This link is invalid or expired. Sign in and change reminder preferences in Setup.</p>}
 </section></main>;
}
