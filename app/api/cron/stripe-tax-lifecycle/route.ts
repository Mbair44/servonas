import {NextResponse} from "next/server";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {stripeClient} from "@/lib/stripeConnect";
import {drainTaxJobs} from "@/lib/taxLifecycle/worker";
export const dynamic="force-dynamic";
export async function GET(request:Request){
 const secret=process.env.CRON_SECRET;
 if(!secret||request.headers.get("authorization")!==`Bearer ${secret}`)return NextResponse.json({error:"Unauthorized"},{status:401});
 if(process.env.STRIPE_TAX_LIFECYCLE_RECOGNITION!=="first_successful_payment")return NextResponse.json({paused:true});
 const db=getSupabaseAdmin();if(!db)return NextResponse.json({error:"Unavailable"},{status:503});
 try{return NextResponse.json(await drainTaxJobs(db,stripeClient()));}
 catch{return NextResponse.json({error:"Tax lifecycle processing failed"},{status:500});}
}
