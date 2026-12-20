import {NextResponse} from "next/server";
import {requireWorkspace} from "@/lib/workspace";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {stripeConnectBaseUrl,stripeClient} from "@/lib/stripeConnect";
import {refreshMappedStripeAccount,stripeAccountDestination} from "@/lib/turnkeyStripeConnect";
export const runtime="nodejs";
export async function GET(_request:Request,{params}:{params:Promise<{businessSlug:string}>}){
 const {businessSlug}=await params;
 const {supabase,business,role}=await requireWorkspace(businessSlug);
 const target=(kind:string,message:string)=>`${stripeConnectBaseUrl()}/app/${encodeURIComponent(businessSlug)}/setup/payments?${kind}=${encodeURIComponent(message)}`;
 if(role!=="owner"&&role!=="admin")return NextResponse.redirect(target("error","Only owners and admins can manage payments."));
 const {data}=await supabase.from("business_payment_accounts").select("provider_account_id").eq("business_id",business.id).eq("provider","stripe").maybeSingle();
 if(!data?.provider_account_id)return NextResponse.redirect(target("error","No payment account is connected."));
 try{
  const admin=getSupabaseAdmin();if(!admin)throw new Error("Unavailable");
  const stripe=stripeClient();
  const account=await refreshMappedStripeAccount(admin,stripe,business.id,data.provider_account_id);
  return NextResponse.redirect(await stripeAccountDestination(account,businessSlug,stripe));
 }catch{
  return NextResponse.redirect(target("error","Payment setup could not be refreshed. Please retry."));
 }
}
