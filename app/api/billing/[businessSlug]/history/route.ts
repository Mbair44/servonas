import {NextResponse} from "next/server";
import {requireWorkspace} from "@/lib/workspace";
import {canManageBusiness} from "@/lib/access";
import {stripeClient} from "@/lib/stripeConnect";

export const runtime="nodejs";
export async function GET(_:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params,{supabase,business,role}=await requireWorkspace(businessSlug,{suppressPlatformAdminAudit:true});
 if(!canManageBusiness(role))return NextResponse.json({error:"Billing access required."},{status:403});
 const {data:record,error}=await supabase.from("business_platform_subscriptions").select("stripe_customer_id").eq("business_id",business.id).maybeSingle();
 if(error)return NextResponse.json({error:"Billing history is unavailable."},{status:503});
 if(!record?.stripe_customer_id)return NextResponse.json({invoices:[]},{headers:{"Cache-Control":"no-store"}});
 try{
  const stripe=stripeClient(),customer=await stripe.customers.retrieve(record.stripe_customer_id);
  if(("deleted" in customer&&customer.deleted)||!("metadata" in customer)||customer.metadata.business_id!==business.id||customer.metadata.platform!=="servonas")
   return NextResponse.json({error:"Billing ownership could not be verified."},{status:409});
  const invoices=await stripe.invoices.list({customer:customer.id,limit:24});
  return NextResponse.json({invoices:invoices.data.map(i=>({id:i.id,number:i.number,status:i.status,created:new Date(i.created*1000).toISOString(),amountPaid:i.amount_paid,amountDue:i.amount_due,currency:i.currency,url:i.hosted_invoice_url}))},{headers:{"Cache-Control":"private, no-store"}});
 }catch{return NextResponse.json({error:"Billing history is unavailable. Try the billing portal."},{status:502});}
}
