import Link from "next/link";
import {notFound} from "next/navigation";
import {requireWorkspace} from "@/lib/workspace";
import {paymentSetupStatus} from "@/lib/turnkeyStripeConnect";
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
 return <main className="payment-setup-shell">
  <Link href={`/app/${encodeURIComponent(businessSlug)}/setup`}>← Back to setup</Link>
  {(query.error||query.success)&&<p role="status">{query.error||query.success}</p>}
  <PaymentSetupPanel status={paymentSetupStatus(data)} connect={connectStripe.bind(null,businessSlug)} view={viewStripeAccount.bind(null,businessSlug)} refresh={refreshStripeStatus.bind(null,businessSlug)}/>
 </main>;
}
