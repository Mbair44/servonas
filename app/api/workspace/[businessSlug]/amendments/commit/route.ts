import {NextResponse} from "next/server";
import {canManageBusiness} from "@/lib/access";
import {requireWorkspace} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";

export async function POST(request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,{business,role}=await requireWorkspace(businessSlug);
 if(!canManageBusiness(role)||!['owner','admin'].includes(role))return NextResponse.json({error:"Forbidden"},{status:403});
 if(process.env.NODE_ENV==="production"||process.env.TICKET39_AMENDMENT_COMMIT_ENABLED!=="true")return NextResponse.json({error:"Amendment commit is disabled."},{status:409});
 const db=getSupabaseAdmin(),body=await request.json().catch(()=>null);
 const ids=[body?.amendmentId,body?.revisionId,body?.bookingId];
 if(!db||ids.some(id=>typeof id!=="string"))return NextResponse.json({error:"Amendment identifiers are required."},{status:400});
 const {data,error}=await db.rpc("commit_booking_amendment_setup_derived",{p_business_id:business.id,p_amendment_id:body.amendmentId,p_revision_id:body.revisionId,p_booking_id:body.bookingId});
 if(error)return NextResponse.json({error:"Amendment could not be committed.",code:error.code},{status:409});
 return NextResponse.json(data);
}
