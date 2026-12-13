import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {isAuthorizedCronRequest} from "@/lib/cronAuth";
import {dispatchInboundMessagePushes} from "@/lib/mobilePush/dispatcher";
import {reconcileMobilePushReceipts} from "@/lib/mobilePush/reconcileReceipts";
import {runCombinedMobilePushWorker} from "@/lib/mobilePush/runCombinedWorker";

export const runtime="nodejs";

export async function GET(request:Request){
 if(!isAuthorizedCronRequest(request))return NextResponse.json({error:"Unauthorized"},{status:401});
 const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});
 const result=await runCombinedMobilePushWorker(()=>reconcileMobilePushReceipts(db,{batch:25,budgetMs:8000}),()=>dispatchInboundMessagePushes(db));
 return NextResponse.json(result,{status:result.ok===true?200:500});
}
