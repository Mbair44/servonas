"use server";
import {redirect} from "next/navigation";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {appointmentTokenHash,resolveAppointmentOffer} from "@/lib/bookingPush/appointmentOffer";
import {scheduleBookingPush} from "@/lib/bookingPush/schedule";

export async function respondToAppointment(form:FormData){
 const token=String(form.get("token")??""),choice=form.get("choice");
 if(!appointmentTokenHash(token)||(choice!=="accept"&&choice!=="decline"))redirect("/appointment/unavailable");
 const db=getSupabaseAdmin();
 if(!db)redirect("/appointment/unavailable");
 const result=await resolveAppointmentOffer(db,token,choice==="accept");
 if(result==="confirmed")scheduleBookingPush();
 if(result==="unavailable")redirect("/appointment/unavailable");
 redirect(`/appointment/${token}`);
}
