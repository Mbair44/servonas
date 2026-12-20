import React from "react";
import {money} from "@/lib/pricing/paymentTransparency";
import type {chargeTransparency,feeCapProgress} from "@/lib/pricing/paymentTransparency";
type Cycle=ReturnType<typeof feeCapProgress>&{start:string;end:string;collecting:boolean};
type Detail=ReturnType<typeof chargeTransparency>;
export function FeeCyclePanel({cycle,timezone="UTC"}:{cycle:Cycle|null;timezone?:string}){
 const date=(s:string)=>new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeZone:timezone}).format(new Date(s));
 return <section className="payment-setup-card"><h2>Platform fee cap</h2>
  {!cycle?<p>Current billing cycle information is unavailable.</p>:<>
   <p><time dateTime={cycle.start}>{date(cycle.start)}</time> &ndash; <time dateTime={cycle.end}>{date(cycle.end)}</time> &middot; Next cycle starts <time dateTime={cycle.end}>{date(cycle.end)}</time></p>
   <progress className="fee-progress" value={Math.min(cycle.captured,cycle.cap)} max={cycle.cap||1} aria-label="Captured platform fees"/>
   <dl className="fee-detail-list">
    <div><dt>Platform fees collected</dt><dd>{money(cycle.captured)}</dd></div>
    <div><dt>Pending reservations</dt><dd>{money(cycle.reserved)}</dd></div>
    <div><dt>Available before cap</dt><dd>{money(cycle.remaining)}</dd></div>
    <div><dt>Cap status</dt><dd>{cycle.reached?"Cap reached":"Up to $99 per cycle"}</dd></div>
   </dl>
   <p className="payment-note">Pending reservations reduce available cap capacity. Refunds and disputes are tracked separately. Stripe fees may continue after the cap.</p>
   {!cycle.collecting&&<p className="payment-note">Platform fee collection is not enabled for this workspace in the current configuration.</p>}
  </>}
 </section>;
}
export function TransactionFeePanel({detail,feePayer,adjustments}:{detail:Detail;feePayer:string|null;adjustments?:{event_type:string;amount_cents:number}[]|null}){
 const amount=(n:number|null)=>n===null?"Unavailable":money(n,detail.currency);
 return <section className="payment-setup-card"><h2>Payment breakdown</h2>
  <dl className="fee-detail-list">
   <div><dt>Processing fee payer</dt><dd>{feePayer??"Not verified"}</dd></div>
   <div><dt>Gross payment</dt><dd>{amount(detail.gross)}</dd></div>
   <div><dt>Stripe fees on connected balance</dt><dd>{detail.processing===null||!detail.balanceCurrency?"Unavailable":money(detail.processing,detail.balanceCurrency)}</dd></div>
   <div><dt>Servonas application fee</dt><dd>{detail.platform===null?"Unavailable":money(detail.platform,detail.platformCurrency)}</dd></div>
   <div><dt>Customer refunds</dt><dd>{amount(detail.refunded)}</dd></div>
   <div><dt>Servonas fee refunded</dt><dd>{detail.platformRefunded===null?"Unavailable":money(detail.platformRefunded,detail.platformCurrency)}</dd></div>
   <div><dt>Original Stripe balance net</dt><dd>{detail.balanceNet===null||!detail.balanceCurrency?"Unavailable":money(detail.balanceNet,detail.balanceCurrency)}</dd></div>
   <div><dt>Payment status</dt><dd>{detail.paymentStatus}</dd></div>
   <div><dt>Balance availability</dt><dd>{detail.balanceStatus??"Unavailable"}</dd></div>
   <div><dt>Bank payout status</dt><dd>Not linked to this payment</dd></div>
  </dl>
  <h3>Recorded platform adjustments</h3>
  {adjustments==null?<p>Adjustment details unavailable.</p>:!adjustments.length?<p>No recorded platform adjustments.</p>:
   <dl className="fee-detail-list">{adjustments.map((a,i)=><div key={i}><dt>{a.event_type.replaceAll("_"," ")}</dt><dd>{money(Number(a.amount_cents),detail.currency)}</dd></div>)}</dl>}
  <p className="payment-note">Balance net is the original Stripe balance transaction, before later refunds or adjustments. Fees charged to the platform may not appear on this balance. A bank payout can include multiple payments.</p>
 </section>;
}
