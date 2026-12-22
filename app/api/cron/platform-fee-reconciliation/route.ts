import {processBillingNotifications} from "@/lib/pricing/billingNotifications";
import {reconcileWithDepositRevocations} from "@/lib/platformFeeReconciliationWithRevocations";
import {revokeRentalDepositSessions} from "@/lib/communications/rentalDepositRevocation";
import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {stripeClient} from "@/lib/stripeConnect";
import {reconcileMixedCheckouts} from "@/lib/mixedCheckoutWorker";
import {reconcilePlatformFeeCases} from "@/lib/pricing/reconciliationWorker";
import {reconcileScheduledWork} from "@/lib/platformFeeReconciliationRun";
export const runtime="nodejs";
export async function GET(request:Request){const secret=process.env.CRON_SECRET;if(!secret||request.headers.get("authorization")!==`Bearer ${secret}`)return NextResponse.json({error:"Unauthorized"},{status:401});const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});try{const stripe=stripeClient();const result=await reconcileWithDepositRevocations(()=>reconcileScheduledWork({db,stripe,reconcileFees:reconcilePlatformFeeCases,reconcileMixed:reconcileMixedCheckouts}),()=>revokeRentalDepositSessions(db,stripe));const billingNotifications=await processBillingNotifications(db).catch(()=>({error:"Billing notification processing failed."}));return NextResponse.json({result,billingNotifications});}catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Failed"},{status:500});}}
