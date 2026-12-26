import {packageAmendmentEnabled} from "@/lib/bookingManage/packageAmendmentGate";
import { NextResponse } from "next/server";
import { canManageBusiness } from "@/lib/access";
import { requireWorkspace } from "@/lib/workspace";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";

export async function POST(request: Request, {params}: {params: Promise<{businessSlug: string}>}) {
  const {businessSlug} = await params;
  const {business,role,user} = await requireWorkspace(businessSlug);
  if (!canManageBusiness(role) || !["owner","admin"].includes(role))
    return NextResponse.json({error:"Forbidden"},{status:403});
  if (!packageAmendmentEnabled(business.id,"commit"))
    return NextResponse.json({error:"Package amendment execution is disabled."},{status:409});
  const db=getSupabaseAdmin(), body=await request.json().catch(()=>null);
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if(!db || [body?.bookingId,body?.amendmentId,body?.revisionId].some(x=>typeof x!=="string"||!uuid.test(x)))
    return NextResponse.json({error:"Amendment identifiers are required."},{status:400});
  const {data,error}=await db.rpc("commit_jira136_with_confirmation",{p_business:business.id,
    p_booking:body.bookingId,p_amendment:body.amendmentId,p_revision:body.revisionId,p_actor:user.id,p_notify:body.notifyCustomer===true,p_kind:"add"});
  if(error) return NextResponse.json({error:"Amendment could not be committed. Refresh or request reconciliation.",code:error.code},{status:409});
  return NextResponse.json(data);
}
