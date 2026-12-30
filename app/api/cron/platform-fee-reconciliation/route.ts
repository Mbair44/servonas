import {deliverRentalIncidentOwners} from "@/lib/rentalIncidentOwnerDelivery";
import {reconcileRentalDepositFees} from "@/lib/rentalDepositFeeWorker";
import {withReleaseDrain} from "@/lib/releaseDrain";
import {reconcileWithDepositRevocations} from "@/lib/platformFeeReconciliationWithRevocations";
import {revokeRentalDepositSessions} from "@/lib/communications/rentalDepositRevocation";
import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {stripeClient} from "@/lib/stripeConnect";
import {reconcileMixedCheckouts} from "@/lib/mixedCheckoutWorker";
import {reconcilePlatformFeeCases} from "@/lib/pricing/reconciliationWorker";
import {reconcileScheduledWork} from "@/lib/platformFeeReconciliationRun";
export const runtime="nodejs";
async function runOriginal(request:Request){const secret=process.env.CRON_SECRET;if(!secret||request.headers.get("authorization")!==`Bearer ${secret}`)return NextResponse.json({error:"Unauthorized"},{status:401});const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});try{const stripe=stripeClient();return NextResponse.json(await reconcileWithDepositRevocations(async()=>{const deposits=await reconcileRentalDepositFees(db,stripe);const incidents=await deliverRentalIncidentOwners(db);return {deposits,incidents,scheduled:await reconcileScheduledWork({db,stripe,reconcileFees:reconcilePlatformFeeCases,reconcileMixed:reconcileMixedCheckouts})};},()=>revokeRentalDepositSessions(db,stripe)));}catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Failed"},{status:500});}}

export async function GET(request:Request){return withReleaseDrain(request,"platform-fee-reconciliation",()=>runOriginal(request))}
