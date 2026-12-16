import {NextResponse} from "next/server";
import {canManageBusiness} from "@/lib/access";
import {requireWorkspace} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {processAmendmentRefundIntent} from "@/lib/financial/amendmentRefundWorker";
import {stripeAmendmentRefundProvider} from "@/lib/financial/stripeAmendmentRefundProvider";

export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,{business,role}=await requireWorkspace(businessSlug);
 if(!canManageBusiness(role)||!['owner','admin'].includes(role))return NextResponse.json({error:"Forbidden"},{status:403});
 if(process.env.TICKET39_AMENDMENT_COMMIT_ENABLED!=="true")return NextResponse.json({error:"Amendment commit is disabled."},{status:409});
 const db=getSupabaseAdmin(),body=await request.json().catch(()=>null);
 const ids=[body?.amendmentId,body?.revisionId,body?.bookingId];
 if(!db||ids.some(id=>typeof id!=="string"))return NextResponse.json({error:"Amendment identifiers are required."},{status:400});
 const {data:booking,error:lookupError}=await db.from("bookings").select("amount_paid_cents").eq("business_id",business.id).eq("id",body.bookingId).maybeSingle();
 if(lookupError||!booking)return NextResponse.json({error:"Booking could not be found."},{status:404});
 const rpc=Number(booking.amount_paid_cents??0)>0?"commit_ticket39_paid_setup_amendment":"commit_ticket39_unpaid_setup_amendment";
 const {data,error}=await db.rpc(rpc,{p_business_id:business.id,p_amendment_id:body.amendmentId,p_revision_id:body.revisionId,p_booking_id:body.bookingId});
 if(error)return NextResponse.json({error:"Amendment could not be committed.",code:error.code},{status:409});
 if(process.env.TICKET39_REFUND_DISPATCH_ENABLED==="true"&&process.env.TICKET39_REFUND_EXECUTION_ENABLED==="true"&&data?.refund_intent_id){
  try{await processAmendmentRefundIntent({db:db as any,providerFactory:stripeAmendmentRefundProvider},{businessId:business.id,intentId:data.refund_intent_id});}
  catch(error){console.error("Ticket39 immediate refund dispatch failed",{businessId:business.id,intentId:data.refund_intent_id,message:error instanceof Error?error.message:"unknown"});}
 }
 return NextResponse.json(data);
}
