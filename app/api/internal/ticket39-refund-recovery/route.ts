import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {recoverAmendmentRefundIntents} from "@/lib/financial/amendmentRefundOrchestrator";
import {stripeAmendmentRefundProvider} from "@/lib/financial/stripeAmendmentRefundProvider";

export async function POST(request:Request){
 const token=request.headers.get("x-ticket39-recovery-token")||"";
 if(!process.env.TICKET39_REFUND_RECOVERY_TOKEN||token!==process.env.TICKET39_REFUND_RECOVERY_TOKEN)return NextResponse.json({error:"Unauthorized"},{status:401});
 if(process.env.NODE_ENV==="production"&&process.env.TICKET39_REFUND_EXECUTION_ENABLED!=="true")return NextResponse.json({error:"Refund recovery is disabled."},{status:409});
 const body=await request.json().catch(()=>null),businessId=typeof body?.businessId==="string"?body.businessId:null;
 if(!businessId)return NextResponse.json({error:"businessId is required."},{status:400});
 const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Database unavailable."},{status:503});
 try{return NextResponse.json(await recoverAmendmentRefundIntents({db:db as any,providerFactory:stripeAmendmentRefundProvider},{businessId,limit:body?.limit}));}
 catch(error){console.error("Ticket39 refund recovery failed",{businessId,message:error instanceof Error?error.message:"unknown"});return NextResponse.json({error:"Refund recovery failed."},{status:500});}
}
