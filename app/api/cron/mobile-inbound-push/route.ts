import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {isAuthorizedCronRequest} from "@/lib/cronAuth";
import {dispatchInboundMessagePushes} from "@/lib/mobilePush/dispatcher";
import {reconcileMobilePushReceipts} from "@/lib/mobilePush/reconcileReceipts";

export const runtime="nodejs";

export async function GET(request:Request){
 if(!isAuthorizedCronRequest(request))return NextResponse.json({error:"Unauthorized"},{status:401});
 const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});
 let receipt:Record<string,unknown>={skipped:true};
 try{receipt=await reconcileMobilePushReceipts(db,{batch:25,budgetMs:8000});}
 catch(error){console.error("Mobile push receipt pass failed; submission pass continues",{error:String(error).slice(0,120)});receipt={failed:true,skipped:true};}
 try{const submission=await dispatchInboundMessagePushes(db);const receiptOk=receipt.failed!==true&&receipt.timedOut!==true&&receipt.incomplete===0&&receipt.completionFailures===0;return NextResponse.json({ok:receiptOk,...submission,receipt},{status:receiptOk?200:500});}
 catch(error){console.error("Mobile push worker failed",{message:error instanceof Error?error.message:"unknown"});return NextResponse.json({error:"Push worker failed",receipt},{status:500});}
}
