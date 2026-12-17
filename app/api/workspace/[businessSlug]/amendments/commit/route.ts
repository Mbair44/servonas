import {NextResponse} from "next/server";
import {canManageBusiness} from "@/lib/access";
import {requireWorkspace} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {setupAmendmentCommitEnabled} from "@/lib/bookingManage/setupAmendmentExecutionGates";

export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,{business,role}=await requireWorkspace(businessSlug);
 if(!canManageBusiness(role)||!['owner','admin'].includes(role))return NextResponse.json({error:"Forbidden"},{status:403});
 const db=getSupabaseAdmin(),body=await request.json().catch(()=>null);
 const ids=[body?.amendmentId,body?.revisionId,body?.bookingId];
 if(!db||ids.some(id=>typeof id!=="string"))return NextResponse.json({error:"Amendment identifiers are required."},{status:400});
 const {data:booking,error:lookupError}=await db.from("bookings").select("amount_paid_cents").eq("business_id",business.id).eq("id",body.bookingId).maybeSingle();
 if(lookupError||!booking)return NextResponse.json({error:"Booking could not be found."},{status:404});
 if(!setupAmendmentCommitEnabled(Number(booking.amount_paid_cents??0)))return NextResponse.json({error:"Amendment commit is disabled."},{status:409});
 const rpc=Number(booking.amount_paid_cents??0)>0?"commit_ticket39_paid_setup_amendment":"commit_ticket39_unpaid_setup_amendment";
 const {data,error}=await db.rpc(rpc,{p_business_id:business.id,p_amendment_id:body.amendmentId,p_revision_id:body.revisionId,p_booking_id:body.bookingId});
 if(error)return NextResponse.json({error:"Amendment could not be committed.",code:error.code},{status:409});
 // Refund intents are surfaced for explicit Jira #116 review.
 return NextResponse.json(data);
}
