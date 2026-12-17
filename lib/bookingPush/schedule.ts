import {after} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {dispatchBookingPushes} from "./worker";
export function scheduleBookingPush(){
 try{after(async()=>{try{const db=getSupabaseAdmin();if(db)await dispatchBookingPushes(db);}catch{console.error("Booking push fast path failed");}});}catch{/* Outside a request, cron recovers durable events. */}
}
