import {NextResponse} from "next/server";
import {canManageBusiness} from "@/lib/access";
import {requireWorkspace} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {createHash,randomUUID} from "node:crypto";

const hex=/^[0-9a-f]{64}$/i;
const sha=(value:string)=>createHash("sha256").update(value,"utf8").digest("hex");

export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,{business,role,user}=await requireWorkspace(businessSlug);
 if(!canManageBusiness(role)||!['owner','admin'].includes(role))return NextResponse.json({error:"Forbidden"},{status:403});
 const db=getSupabaseAdmin(),body=await request.json().catch(()=>null);
 if(!db)return NextResponse.json({error:"Amendment service unavailable"},{status:503});
 const revisionId=typeof body?.revisionId==="string"?body.revisionId:null,summaryHash=typeof body?.displayedSummaryHash==="string"&&hex.test(body.displayedSummaryHash)?body.displayedSummaryHash.toLowerCase():null;
 if(!revisionId||!summaryHash)return NextResponse.json({error:"A current amendment summary is required."},{status:400});
 const [{data:revision},{data:booking}]=await Promise.all([
  db.from("booking_amendment_revisions").select("id,amendment_id,booking_id,proposal_fingerprint,normalized_proposal,acceptance_expires_at,status").eq("business_id",business.id).eq("id",revisionId).maybeSingle(),
  db.from("bookings").select("id,customer_id").eq("business_id",business.id).eq("id",body?.bookingId).maybeSingle(),
 ]);
 if(!revision||!booking||revision.booking_id!==booking.id)return NextResponse.json({error:"Amendment or booking not found."},{status:404});
 if(revision.normalized_proposal?.displayedSummaryHash!==summaryHash)return NextResponse.json({error:"The amendment summary changed. Refresh the preview."},{status:409});
 if(!['awaiting_acceptance','ready_to_commit'].includes(revision.status)||new Date(revision.acceptance_expires_at??0)<=new Date())return NextResponse.json({error:"That amendment is stale or expired."},{status:409});
 const agreementFingerprint=sha(`${revision.proposal_fingerprint}:${summaryHash}`),existing=await db.from("booking_amendment_acceptances").select("id,agreement_fingerprint").eq("business_id",business.id).eq("revision_id",revision.id).maybeSingle();
 if(existing.data){if(existing.data.agreement_fingerprint!==agreementFingerprint)return NextResponse.json({error:"The amendment summary changed."},{status:409});return NextResponse.json({accepted:true,acceptanceId:existing.data.id,idempotent:true});}
 const reason=typeof body?.reason==="string"?body.reason.trim():"";
 if(body?.complimentaryOverride===true&&!reason)return NextResponse.json({error:"A complimentary override requires an explicit reason."},{status:400});
 const {data:proposal}=await db.from("booking_amendments").select("proposal_payload").eq("business_id",business.id).eq("id",revision.amendment_id).maybeSingle();
 if(["preserved_package_add","preserved_package_remove"].includes(proposal?.proposal_payload?.kind) &&
    (!reason || body?.customerAcceptanceRecorded!==true))
  return NextResponse.json({error:"Explicit customer acceptance and its evidence are required."},{status:400});
 const {data:acceptance,error}=await db.from("booking_amendment_acceptances").insert({id:randomUUID(),business_id:business.id,amendment_id:revision.amendment_id,revision_id:revision.id,booking_id:booking.id,actor_user_id:user.id,customer_id:booking.customer_id,acceptance_method:"staff_recorded",acceptance_reason:reason||"Staff recorded customer acceptance.",method_details:{channel:"workspace",complimentaryOverride:body?.complimentaryOverride===true,
 customerAcceptanceRecorded:body?.customerAcceptanceRecorded===true},agreement_fingerprint:agreementFingerprint,displayed_summary_hash:summaryHash,expires_at:revision.acceptance_expires_at}).select("id").single();
 if(error){if(error.code==="23505")return NextResponse.json({accepted:true,idempotent:true});return NextResponse.json({error:"Customer acceptance could not be recorded."},{status:409});}
 return NextResponse.json({accepted:true,acceptanceId:acceptance.id,idempotent:false});
}
