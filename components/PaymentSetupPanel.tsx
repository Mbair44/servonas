import {RecoveryGuidance} from "./RecoveryGuidance";
import React from "react";
import type {PaymentSetupStatus} from "@/lib/turnkeyStripeConnect";
import {PaymentFeeDisclosure} from "./PaymentFeeDisclosure";
type Action=(formData:FormData)=>void|Promise<void>;
export function PaymentSetupPanel({status,connect,view,refresh,feesHref,collectionEnabled}:{status:PaymentSetupStatus;connect:Action;view:Action;refresh:Action;feesHref?:string;collectionEnabled?:boolean|null}){
 return <section className="payment-setup-card">
  <p className="payment-eyebrow">Business setup</p>
  <h1>Payment setup</h1>
  <p>Accepting online payments is optional. You can keep managing bookings and your website without connecting a payment account.</p>
  <div className="payment-status" aria-live="polite"><span className="payment-pill">{status.label}</span><p>{status.detail}</p></div>
  {["required","restricted","payouts","pending"].includes(status.kind)&&<RecoveryGuidance kind="payments" topic="payments"/>}
  <PaymentFeeDisclosure collectionEnabled={collectionEnabled}/>
  <div className="payment-actions">
   <form action={status.kind==="ready"?view:connect}>
    {status.kind!=="ready"&&<label className="fee-ack"><input type="checkbox" name="feeDisclosure" required/> I have reviewed the payment fees (version 2026-12-v1).</label>}
    <button className="sv-button">{status.action}</button>
   </form>
   {status.kind!=="new"&&<form action={refresh}><button className="payment-secondary">Refresh status</button></form>}
  </div>
  {feesHref&&<p><a href={feesHref}>View transaction fees and billing cycle</a></p>}
  <p className="payment-note">Verification takes place securely with Stripe. Setting up an account does not enable online bookings or automatic charges.</p>
 </section>;
}
