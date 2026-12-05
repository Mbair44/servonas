import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {isAuthorizedCronRequest} from "@/lib/cronAuth";
import {dispatchInboundMessagePushes} from "@/lib/mobilePush/dispatcher";
export const runtime="nodejs";
export async function GET(request:Request){
 if(!isAuthorizedCronRequest(request,"mobile-inbound-push"))return NextResponse.json({error:"Unauthorized"},{status:401});
 const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});
 try{return NextResponse.json({ok:true,...await dispatchInboundMessagePushes(db)});}catch(error){console.error("Mobile push worker failed",{message:error instanceof Error?error.message:"unknown"});return NextResponse.json({error:"Push worker failed"},{status:500});}
}
