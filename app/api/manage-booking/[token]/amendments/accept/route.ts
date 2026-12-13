import {createHash,randomUUID} from "node:crypto";
import {NextResponse} from "next/server";
import {resolveBookingManageToken} from "@/lib/bookingManage/tokens";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";

const hex=/^[0-9a-f]{64}$/i;
const sha=(value:string)=>createHash("sha256").update(value,"utf8").digest("hex");

export async function POST(request:Request,{params}:{params:Promise<{token:string}>}){
 const {token}=await params,access=await resolveBookingManageToken(token),db=getSupabaseAdmin(),body=await request.json().catch(()=>null);
 if(!access||!db)return NextResponse.json({error:"Link unavailable"},{status:404});
 const revisionId=typeof body?.revisionId==="string"?body.revisionId:null;
 const summaryHash=typeof body?.displayedSummaryHash==="string"&&hex.test(body.displayedSummaryHash)?body.displayedSummaryHash.toLowerCase():null;
 if(!revisionId||!summaryHash)return NextResponse.json({error:"A current amendment summary is required."},{status:400});
 const [{data:booking},{data:revision}]=await Promise.all([
  db.from("bookings").select("customer_id").eq("id",access.booking_id).eq("business_id",access.business_id).maybeSingle(),
  db.from("booking_amendment_revisions").select("id,amendment_id,booking_id,proposal_fingerprint,acceptance_expires_at,status").eq("id",revisionId).eq("business_id",access.business_id).eq("booking_id",access.booking_id).maybeSingle(),
 ]);
 if(!booking||!revision)return NextResponse.json({error:"That amendment is no longer available."},{status:409});
 if(!["awaiting_acceptance","ready_to_commit"].includes(revision.status)||new Date(revision.acceptance_expires_at??0)<=new Date())return NextResponse.json({error:"That amendment has expired or is stale."},{status:409});
 const agreementFingerprint=sha(`${revision.proposal_fingerprint}:${summaryHash}`),tokenHash=sha(token);
 const {data:existing}=await db.from("booking_amendment_acceptances").select("id,agreement_fingerprint,expires_at").eq("business_id",access.business_id).eq("revision_id",revision.id).maybeSingle();
 if(existing){
  if(existing.agreement_fingerprint!==agreementFingerprint)return NextResponse.json({error:"The amendment summary changed. Review it again."},{status:409});
  return NextResponse.json({accepted:true,acceptanceId:existing.id,idempotent:true});
 }
 const {data:acceptance,error}=await db.from("booking_amendment_acceptances").insert({id:randomUUID(),business_id:access.business_id,amendment_id:revision.amendment_id,revision_id:revision.id,booking_id:access.booking_id,customer_id:booking.customer_id,acceptance_method:"customer",acceptance_reason:"Customer accepted through the manage-booking link.",method_details:{channel:"manage_booking_token"},agreement_fingerprint:agreementFingerprint,displayed_summary_hash:summaryHash,expires_at:revision.acceptance_expires_at,token_hash:tokenHash}).select("id").single();
 if(error){
  if(error.code==="23505")return NextResponse.json({accepted:true,idempotent:true});
  return NextResponse.json({error:"The amendment could not be accepted."},{status:409});
 }
 return NextResponse.json({accepted:true,acceptanceId:acceptance.id,idempotent:false});
}
