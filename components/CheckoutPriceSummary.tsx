"use client";
import {publicMoney as money} from "@/lib/publicBookingNumbers";

export function CheckoutPriceSummary({quotePending,onlinePaymentsReady,totalCents,depositCents,remainingBalanceCents,hasSelectedCustomerAddons,customerAddonQuoted}: {
  quotePending:boolean;onlinePaymentsReady:boolean;totalCents:number;depositCents:number;remainingBalanceCents:number;
  hasSelectedCustomerAddons:boolean;customerAddonQuoted:boolean;
}) {
  return <>
    <span>Due today <strong>{quotePending?"Calculated after final pricing review":money(onlinePaymentsReady?depositCents:0)}</strong></span>
    <span>Remaining balance <strong>{quotePending?"Calculated after final pricing review":money(onlinePaymentsReady?remainingBalanceCents:totalCents)}</strong></span>
    <span className="rental-payment-timing">{quotePending?"Deposit, remaining balance, and payment timing are confirmed in final pricing review.":onlinePaymentsReady&&remainingBalanceCents>0?"The remaining balance is due according to your rental terms. Review final pricing for payment timing.":onlinePaymentsReady?"No remaining balance is due.":"Payment timing will be arranged by the business."}</span>
    <span>{quotePending?"Estimated total":"Total"} <strong>{Number.isSafeInteger(totalCents)?money(totalCents):"Calculating…"}</strong></span>
    {!customerAddonQuoted&&hasSelectedCustomerAddons&&<small>Tax and the final deposit are confirmed before payment.</small>}
  </>;
}
