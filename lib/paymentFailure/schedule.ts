import {after} from "next/server";
import {getSupabaseAdmin} from "../supabaseAdmin";
import {dispatchPaymentFailures} from "./worker";
export function schedulePaymentFailureDelivery(){
 if(process.env.JIRA183_FAILURE_DELIVERY_MODE!=="live")return;
 try{after(async()=>{try{const db=getSupabaseAdmin();if(db)await dispatchPaymentFailures(db);}
 catch{console.error("Payment failure delivery fast path failed");}});}catch{/* Cron recovers pending work. */}
}
