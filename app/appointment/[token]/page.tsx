import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {appointmentTokenHash} from "@/lib/bookingPush/appointmentOffer";
import {respondToAppointment} from "./actions";

export const dynamic="force-dynamic";
export const metadata={title:"Appointment confirmation",robots:{index:false,follow:false}};

export default async function AppointmentPage({params}:{params:Promise<{token:string}>}){
 const {token}=await params,hash=appointmentTokenHash(token),db=getSupabaseAdmin();
 const {data:offer}=hash&&db?await db.rpc("get_booking_appointment_offer",{p_hash:hash}):{data:null};
 if(!offer)return <main><h1>Appointment unavailable</h1><p>Please contact the business.</p></main>;
 const date=new Intl.DateTimeFormat("en-US",{dateStyle:"full",timeStyle:"short",timeZone:offer.timeZone||"UTC"}).format(new Date(offer.startsAt));
 return <main><h1>{offer.businessName} appointment</h1><p>{offer.title} · {date}</p>
  {offer.state==="accepted"&&<p>Your acceptance is recorded. Confirmation is pending approval or payment.</p>}
  {(offer.state==="proposed"||offer.state==="accepted")?<form action={respondToAppointment}><input type="hidden" name="token" value={token}/>
   <button name="choice" value="accept">{offer.state==="accepted"?"Check confirmation":"Accept appointment"}</button> {offer.state==="proposed"&&<button name="choice" value="decline">Decline</button>}
  </form>:<p>{offer.state==="confirmed"?"Your appointment is confirmed.":offer.state==="accepted"?"Your acceptance is recorded. Confirmation is pending approval or payment.":offer.state==="declined"?"This appointment was declined.":"This offer has expired."}</p>}
 </main>;
}
