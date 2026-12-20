import React from "react";
import {money,paymentExample} from "@/lib/pricing/paymentTransparency";
export function PaymentFeeDisclosure({collectionEnabled}:{collectionEnabled?:boolean|null}){
 const examples=[["Before the cap",9900],["$1 left before the cap",100],["After the cap",0]] as const;
 return <section className="fee-disclosure" aria-label="Payment fees">
  <h2>Payment fees</h2>
  <p>Stripe processing fees apply to online payments. Your actual rate depends on your Stripe agreement, payment method and other factors. Stripe usually deducts processing fees from the connected business balance for this setup. Other account configurations may bill the platform. Check <a href="https://stripe.com/pricing" target="_blank" rel="noreferrer">Stripe pricing</a> before accepting payments.</p>
  <p>Servonas charges 3% on eligible online payments, up to $99 per billing cycle. Stripe processing fees still apply after the Servonas cap. Cash and check payments have no Servonas transaction fee. Servonas subscriptions are separate.</p>
  {collectionEnabled===false&&<p className="payment-note">Platform fee collection is currently disabled for this workspace.</p>}
  {collectionEnabled===null&&<p className="payment-note">Current platform fee collection status could not be verified.</p>}
  <details><summary>Example payment breakdown</summary>
   <p className="payment-note">Illustration only. Each example assumes a $100 eligible payment and a hypothetical $3 Stripe processing fee. This is not a Stripe rate or quote. Actual fees and proceeds may differ.</p>
   <div className="fee-example-list">{examples.map(([label,remaining])=>{
    const e=paymentExample(10000,300,remaining);
    return <div className="fee-example" key={label}><strong>{label}</strong><dl>
     <div><dt>Customer payment</dt><dd>{money(e.gross)}</dd></div>
     <div><dt>Estimated Stripe fee</dt><dd>−{money(e.processing)}</dd></div>
     <div><dt>Servonas fee</dt><dd>−{money(e.platform)}</dd></div>
     <div><dt>Estimated proceeds</dt><dd>{money(e.net)}</dd></div>
    </dl></div>;
   })}</div>
   <p className="payment-note">This illustration assumes processing is deducted from the business balance. Actual fee responsibility depends on the Stripe account configuration. Proceeds are not a bank payout.</p>
  </details>
 </section>;
}
