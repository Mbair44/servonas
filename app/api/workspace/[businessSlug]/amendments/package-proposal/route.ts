import {packageAmendmentEnabled} from "@/lib/bookingManage/packageAmendmentGate";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { canManageBusiness } from "@/lib/access";
import { requireWorkspace } from "@/lib/workspace";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { canonicalJson } from "@/lib/financial/amendmentQuote";
import { previewPreservedPackageAmendment } from "@/lib/bookingManage/packageAmendmentPreview";

const hash = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request, {params}: {params: Promise<{businessSlug: string}>}) {
  const {businessSlug} = await params;
  const {business, role, user} = await requireWorkspace(businessSlug);
  if (!canManageBusiness(role) || !["owner","admin"].includes(role))
    return NextResponse.json({error:"Forbidden"},{status:403});
  if (!packageAmendmentEnabled(business.id,"preview"))
    return NextResponse.json({error:"Package amendments are disabled."},{status:409});
  const db = getSupabaseAdmin(), body = await request.json().catch(()=>null);
  if (!db || !uuid.test(body?.bookingId ?? "") || !Array.isArray(body?.additions) ||
      !body.additions.length || body.additions.length > 50 ||
      body.additions.some((x: any)=>!uuid.test(x?.inventoryItemId ?? "") || !Number.isSafeInteger(x?.quantity) || x.quantity<1 || x.quantity>10000) ||
      body.discountAuthorized !== true || !Number.isSafeInteger(body.discountBasisPoints) ||
      typeof body.authorizationReason !== "string" || !body.authorizationReason.trim() || body.authorizationReason.length>1000)
    return NextResponse.json({error:"Products and explicit discount authorization are required."},{status:400});
  try {
    const quote = await previewPreservedPackageAmendment(db,{businessId:business.id,bookingId:body.bookingId,
      additions:body.additions,authorizedDiscountBasisPoints:body.discountBasisPoints,
      authorizationReference:body.authorizationReason.trim()});
    // Provider calculation IDs vary between previews. Compare the displayed
    // amounts, products, resource demand and booking revision on confirmation.
    const summary = {bookingId:quote.bookingId,baseRevision:quote.baseRevision,original:quote.original,
      plan:quote.plan,revised:quote.revised,inventoryDemand:quote.inventoryDemand,priceEvidence:quote.priceEvidence,taxEvidence:quote.taxEvidence,
      discountBasisPoints:body.discountBasisPoints,authorizationReason:body.authorizationReason.trim(),
      collection:"Existing automatic collection authorization will be cleared."};
    const displayedSummaryHash = hash(summary);
    if (body.action === "preview") return NextResponse.json({summary,displayedSummaryHash});
    if (body.action !== "propose" || body.displayedSummaryHash !== displayedSummaryHash ||
        typeof body.idempotencyKey !== "string" || !/^[A-Za-z0-9:_-]{8,160}$/.test(body.idempotencyKey))
      return NextResponse.json({error:"Refresh the preview before confirming."},{status:409});
    const {data,error} = await db.rpc("create_preserved_package_amendment_proposal",{
      p_business:business.id,p_booking:body.bookingId,p_actor:user.id,p_key:body.idempotencyKey,
      p_base:quote.baseRevision,p_quote:{...quote,displayedSummaryHash,authorizationReason:summary.authorizationReason,
        discountBasisPoints:summary.discountBasisPoints},
      p_fingerprint:displayedSummaryHash});
    if(error || !data?.length) throw new Error("The proposal could not be saved.");
    return NextResponse.json({summary,displayedSummaryHash,amendmentId:data[0].amendment_id,
      revisionId:data[0].revision_id,acceptanceRequired:true});
  } catch(error) {
    return NextResponse.json({error:error instanceof Error?error.message:"Preview unavailable."},{status:409});
  }
}
