import {RecoveryGuidance} from "./RecoveryGuidance";
import React from "react";
import Link from "next/link";
import {entitlementCatalog} from "@/lib/entitlements/catalog";
import type {PaidSubscriptionPlan} from "@/lib/pricing/subscriptionPlans";
export function SubscriptionOptions({slug,plan,trialDays,available,canceled,action,source}:{slug:string;source:"settings"|"onboarding";plan:PaidSubscriptionPlan;trialDays:number;available:boolean;canceled:boolean;action:(form:FormData)=>void|Promise<void>}){
 const base=`/app/${encodeURIComponent(slug)}/setup/subscription`;
 return <section className="payment-setup-card"><p className="payment-eyebrow">Servonas subscription</p><h1>Choose your plan</h1>
  <p>Starter is $0/month with 10 manual bookings per billing cycle. Growth and Scale are billed monthly.</p>
  <div className="subscription-options">{([["growth","Growth","$50/month"],["scale","Scale","$150/month"]] as const).map(([key,label,price])=><article className="subscription-option" key={key}>
   <h2>{label}</h2><strong>{price}</strong><p>{key===plan?"Selected":"Available plan"}</p>
   <ul>{(key==="growth"?[["Unlimited manual bookings","manual_bookings"],["SMS messaging","sms_messaging"],["Fleet routing","fleet_route_management"]]:[["Multiple locations","multi_location"],["Advanced reporting","advanced_reporting"],["Advanced team permissions","advanced_team_permissions"]]).filter(([,code])=>(entitlementCatalog[key].capabilities as readonly string[]).includes(code)).map(([label])=><li key={label}>{label}</li>)}</ul>
   <Link href={`${base}?plan=${key}&source=${source}`}>{key===plan?"Selected plan":"Select "+label}</Link>
  </article>)}</div>
  <details><summary>Compare included features</summary><ul>{([
   ["Manual bookings","manual_bookings"],["Website builder","website_builder"],["Online booking","online_booking"],
   ["SMS messaging","sms_messaging"],["Fleet routing","fleet_route_management"],["Multiple locations","multi_location"],
   ["Advanced reporting","advanced_reporting"],["Advanced team permissions","advanced_team_permissions"]
  ] as const).map(([label,code])=><li key={code}>{label} · {(["starter","growth","scale"] as const).filter(p=>(entitlementCatalog[p].capabilities as readonly string[]).includes(code)).map(p=>p[0].toUpperCase()+p.slice(1)).join(", ")}</li>)}</ul><p>Feature availability also depends on workspace configuration.</p></details>
  <p>Online payment fees are separate. The existing 3% eligible payment fee is capped at $99 per billing cycle when enabled. Stripe Connect is optional.</p>
  <p>Eligible new subscriptions may include a {trialDays}-day trial with a payment method. No monthly subscription fees during your trial. Standard 3% platform transaction fees apply, capped at $99 per billing cycle. Stripe processing fees are separate. Cancel anytime.</p>
  {canceled&&<><p role="status">Checkout was canceled. No subscription was confirmed here.</p><RecoveryGuidance kind="subscription" topic="subscription" slug={slug} action={`/app/${encodeURIComponent(slug)}/settings#servonas-subscription`} actionLabel="Check billing status"/></>}
  {!available?<p>Subscription checkout is unavailable for this workspace. <Link href={`/app/${encodeURIComponent(slug)}/settings#servonas-subscription`}>Review billing status</Link>.</p>:
   <form action={action}><label className="fee-ack"><input type="checkbox" name="confirmSubscription" required/> I authorize the selected subscription terms.</label>
    <button className="sv-button">Continue to {plan==="growth"?"Growth":"Scale"} checkout</button></form>}
 </section>;
}
