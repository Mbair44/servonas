import {RecoveryGuidance} from "@/components/RecoveryGuidance";
import {ContextHelp} from "@/components/ContextHelp";
import Link from "next/link";
import {notFound} from "next/navigation";
import {requireWorkspace} from "@/lib/workspace";
import {paymentSetupStatus} from "@/lib/turnkeyStripeConnect";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {loadFeeCycle} from "@/lib/pricing/paymentTransparencyServer";
import {PaymentSetupPanel} from "@/components/PaymentSetupPanel";
import {connectStripe,viewStripeAccount,refreshStripeStatus} from "../../../[businessSlug]/settings/actions";
export const dynamic="force-dynamic";
export default async function Payments({params,searchParams}:{params:Promise<{businessSlug:string}>;searchParams:Promise<Record<string,string|undefined>>}){
 const {businessSlug}=await params;
 const {supabase,business,role}=await requireWorkspace(businessSlug);
 if(role!=="owner"&&role!=="admin")notFound();
 const {data,error}=await supabase.from("business_payment_accounts").select("provider_account_id,charges_enabled,payouts_enabled,details_submitted,disabled_reason,requirements_currently_due,requirements_past_due,requirements_pending_verification,capabilities").eq("business_id",business.id).eq("provider","stripe").maybeSingle();
 if(error)throw new Error("Payment setup is temporarily unavailable.");
 const query=await searchParams;
 const admin=getSupabaseAdmin();
 const cycle=admin?await loadFeeCycle(admin,business.id).catch(()=>null):null;
 return <main className="payment-setup-shell">
  <Link href={`/app/${encodeURIComponent(businessSlug)}/setup`}>← Back to setup</Link>
  {query.error&&<RecoveryGuidance kind="payments" topic="payments" slug={businessSlug}/>}
  {query.success&&<p role="status">Payment setup updated. Refresh status to confirm.</p>}
  <ContextHelp topic="payments" slug={businessSlug}/><ContextHelp topic="fees" slug={businessSlug}/><PaymentSetupPanel collectionEnabled={cycle?.collecting??null} feesHref={`/app/${encodeURIComponent(businessSlug)}/setup/payments/fees`} status={paymentSetupStatus(data)} connect={connectStripe.bind(null,businessSlug)} view={viewStripeAccount.bind(null,businessSlug)} refresh={refreshStripeStatus.bind(null,businessSlug)}/>
 </main>;
}
