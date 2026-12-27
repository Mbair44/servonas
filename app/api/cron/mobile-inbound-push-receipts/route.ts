import {withReleaseDrain} from "@/lib/releaseDrain";
import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {isAuthorizedCronRequest} from "@/lib/cronAuth";
import {reconcileMobilePushReceipts} from "@/lib/mobilePush/reconcileReceipts";
export const runtime="nodejs";
const batch=100;
async function runOriginal(request:Request){
 if(!isAuthorizedCronRequest(request))return NextResponse.json({error:"Unauthorized"},{status:401});
 const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});
 try { const result=await reconcileMobilePushReceipts(db,{batch,budgetMs:8000}); const ok=result.completionFailures===0&&!result.timedOut&&result.incomplete===0; return NextResponse.json({ok,...result},{status:ok?200:500}); }
 catch(error){console.error("Mobile push receipt reconciliation failed",{error:String(error).slice(0,120)});return NextResponse.json({error:"Receipt reconciliation failed"},{status:500});}
}

export async function GET(request:Request){return withReleaseDrain(request,"mobile-inbound-push-receipts",()=>runOriginal(request))}
