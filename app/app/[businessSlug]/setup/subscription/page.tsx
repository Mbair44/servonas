import {ContextHelp} from "@/components/ContextHelp";
import Link from "next/link";
import {notFound} from "next/navigation";
import {requireWorkspace} from "@/lib/workspace";
import {platformBillingEnabled,servonasTrialDays} from "@/lib/platformBilling";
import {startServonasSubscription} from "@/app/onboarding/actions";
import {isPaidSubscriptionPlan,type PaidSubscriptionPlan} from "@/lib/pricing/subscriptionPlans";
import {SubscriptionOptions} from "@/components/SubscriptionOptions";
export const dynamic="force-dynamic";
export default async function Subscription({params,searchParams}:{params:Promise<{businessSlug:string}>;searchParams:Promise<Record<string,string|undefined>>}){
 const {businessSlug}=await params,query=await searchParams;
 const {role,business,entitlementSummary}=await requireWorkspace(businessSlug);
 if(role!=="owner"&&role!=="admin")notFound();
 const plan:PaidSubscriptionPlan=isPaidSubscriptionPlan(query.plan??"")?query.plan as PaidSubscriptionPlan:"growth";
 const source=query.source==="onboarding"?"onboarding":"settings";
 const eligible=source==="onboarding"||(entitlementSummary.effectiveStatus==="active"&&entitlementSummary.entitlement?.entitlement_key==="starter");
 return <main className="payment-setup-shell"><Link href={`/app/${encodeURIComponent(businessSlug)}`}>← Dashboard</Link>
  <ContextHelp topic="subscription" slug={businessSlug}/><ContextHelp topic="billing" slug={businessSlug}/><SubscriptionOptions source={source} slug={businessSlug} plan={plan} trialDays={servonasTrialDays()} available={platformBillingEnabled()&&eligible}
   canceled={query.canceled==="1"} action={startServonasSubscription.bind(null,business.slug,source,plan)}/>
 </main>;
}
