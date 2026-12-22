import Link from "next/link";
import {servonasTrialDays} from "@/lib/platformBilling";
import type {Metadata} from "next";
import {entitlementCatalog,type CapabilityCode} from "@/lib/entitlements/catalog";
import {pricingPlanCatalog,PLATFORM_FEE_BASIS_POINTS,PLATFORM_FEE_MONTHLY_CAP_CENTS} from "@/lib/pricing/catalog";
import {isSecureFoundationPaused} from "@/lib/secureFoundationRollout";

export const metadata:Metadata={
 title:"Party Rental Software Pricing | Servonas",
 description:"Compare Starter, Growth and Scale plans for party rental businesses.",
 alternates:{canonical:"/pricing"},
};
const plans=["starter","growth","scale"] as const;
const features:readonly [string,CapabilityCode][]=[
 ["Inventory and manual bookings","inventory"],["Website builder","website_builder"],
 ["Basic employee management","team_management"],["Employee invitations","employee_invitations"],["Basic permissions","team_management"],["Mobile app","mobile_app"],["CSV customer imports","csv_customer_import"],
 ["Timekeeping","timekeeping"],["AI assistant (when enabled)","ai_assistant"],["Marketing integrations","marketing_integrations"],["Advanced marketing analytics","advanced_marketing_analytics"],
 ["Online booking","online_booking"],["Email notifications","email_notifications"],
 ["SMS messaging","sms_messaging"],["Fleet routing","fleet_route_management"],
 ["Smart Upsells","smart_upsells"],["Advanced reporting","advanced_reporting"],
];
const benefits={
 starter:"Start managing rentals and customers with the essentials.",
 growth:"Add communications, Smart Upsells and fleet tools as your business grows.",
 scale:"Add advanced reporting to your rental operations.",
};
const price=(cents:number|null)=>cents===null?"Unavailable":`$${cents/100}`;
export default async function Pricing(){
 const paused=await isSecureFoundationPaused();
 return <main className="pricing-page launch-pricing">
  <section className="pricing-hero"><div className="sv-container">
   <span className="sv-kicker">Servonas pricing</span><h1>Plans for your rental business.</h1>
    <p>Start free with 10 manual bookings per billing cycle. Choose more tools as your business grows.</p>
   <p className="pricing-availability">{paused?"Public registration is temporarily paused. Existing customers can still log in.":"Registration is available. Choose a plan to get started."}</p>
   <p className="pricing-fee-summary">Eligible online payments carry a {PLATFORM_FEE_BASIS_POINTS/100}% Servonas platform fee, capped at {price(PLATFORM_FEE_MONTHLY_CAP_CENTS)} per billing cycle. Stripe processing fees are separate.</p>
   <p>Try Growth or Scale free for {servonasTrialDays()} days if eligible. No monthly subscription fees during your trial. Standard 3% platform transaction fees apply, capped at $99 per billing cycle. Stripe processing fees are separate. Cancel anytime.</p><p>A payment method is required. Prior paid-plan customers do not receive another trial. Cash and check payments have no platform fee.</p>
   <div className="sv-actions pricing-actions"><Link className="sv-button" href={paused?"/early-access":"/signup"}>{paused?"Join Early Access":"Get started for free"}</Link><Link className="sv-button sv-secondary" href="/login">Customer login</Link></div>
  </div></section>
  <section className="sv-section"><div className="sv-container">
   <div className="launch-plan-grid">{plans.map(plan=><article key={plan} className={`launch-plan${plan==="growth"?" launch-plan-recommended":""}`}>
    <div className="launch-plan-badge-slot">{plan==="growth"&&<span className="launch-plan-badge">Recommended</span>}</div>
    <span className="sv-kicker">{entitlementCatalog[plan].name}</span>
    <h2>{plan==="starter"&&pricingPlanCatalog[plan].monthlyPriceCents===0?"Free":price(pricingPlanCatalog[plan].monthlyPriceCents)}<small> / month</small></h2>
    <p>{benefits[plan]}</p>
    <p>{pricingPlanCatalog[plan].manualBookingLimit===null?"Unlimited manual bookings":`${pricingPlanCatalog[plan].manualBookingLimit} manual bookings per billing cycle`}</p>
   </article>)}</div>
   <h2>Compare included features</h2>
   <div className="launch-comparison"><table><thead><tr><th scope="col">Feature</th>{plans.map(p=><th key={p} scope="col">{entitlementCatalog[p].name}</th>)}</tr></thead>
    <tbody>{features.map(([label,code])=><tr key={code}><th scope="row">{label}</th>{plans.map(p=><td key={p}>{entitlementCatalog[p].capabilities.includes(code)?"Included":"—"}</td>)}</tr>)}</tbody>
   </table></div>
   <p>Feature availability also depends on workspace configuration. Website, online bookings and Stripe Connect are optional.</p>
  </div></section>
 </main>;
}
