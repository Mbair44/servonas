import type {PaymentSetupStatus} from "@/lib/turnkeyStripeConnect";
type Action=(formData:FormData)=>void|Promise<void>;
export function PaymentSetupPanel({status,connect,view,refresh}:{status:PaymentSetupStatus;connect:Action;view:Action;refresh:Action}){
 return <section className="payment-setup-card">
  <p className="payment-eyebrow">Business setup</p>
  <h1>Payment setup</h1>
  <p>Accepting online payments is optional. You can keep managing bookings and your website without connecting a payment account.</p>
  <div className="payment-status" aria-live="polite"><span className="payment-pill">{status.label}</span><p>{status.detail}</p></div>
  <div className="payment-actions">
   <form action={status.kind==="ready"?view:connect}><button className="sv-button">{status.action}</button></form>
   {status.kind!=="new"&&<form action={refresh}><button className="payment-secondary">Refresh status</button></form>}
  </div>
  <p className="payment-note">Verification takes place securely with Stripe. Setting up an account does not enable online bookings or automatic charges.</p>
 </section>;
}
