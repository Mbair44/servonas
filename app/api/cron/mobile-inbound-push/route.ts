import {withReleaseDrain} from "@/lib/releaseDrain";
import {dispatchPaymentFailures} from "@/lib/paymentFailure/worker";
import {dispatchBookingPushes,reconcileBookingPushReceipts} from "@/lib/bookingPush/worker";
import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {isAuthorizedCronRequest} from "@/lib/cronAuth";
import {dispatchInboundMessagePushes} from "@/lib/mobilePush/dispatcher";
import {reconcileMobilePushReceipts} from "@/lib/mobilePush/reconcileReceipts";
import {runCombinedMobilePushWorker} from "@/lib/mobilePush/runCombinedWorker";

export const runtime="nodejs";

async function runOriginal(request:Request){
 if(!isAuthorizedCronRequest(request))return NextResponse.json({error:"Unauthorized"},{status:401});
 const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});
 const result=await runCombinedMobilePushWorker(()=>reconcileMobilePushReceipts(db,{batch:25,budgetMs:8000}),()=>dispatchInboundMessagePushes(db));
 // Message processing gets its own budget and runs first even if booking work fails.
 let booking:Record<string,unknown>;
 try{const receipts=await reconcileBookingPushReceipts(db);const dispatch=await dispatchBookingPushes(db);booking={receipts,dispatch};}
 catch{booking={failed:true};}
 let paymentFailure:Record<string,unknown>;
 try{paymentFailure=await dispatchPaymentFailures(db);}catch{paymentFailure={failed:true};}
 return NextResponse.json({...result,booking,paymentFailure},{status:result.ok===true&&booking.failed!==true&&paymentFailure.failed!==true?200:500});
}

export async function GET(request:Request){return withReleaseDrain(request,"mobile-inbound-push",()=>runOriginal(request))}
