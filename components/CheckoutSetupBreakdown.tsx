"use client";
import {publicMoney as money} from "@/lib/publicBookingNumbers";

export function CheckoutSetupCharge({feeCents}:{feeCents:number}){
 return feeCents>0?<div className="summary-line"><span>Setup and teardown</span><strong>+{money(feeCents)}</strong></div>:null;
}

export function CheckoutDepositBasis({percent,depositCents}:{percent:number;depositCents:number}){
 return <div className="summary-line"><span>{percent}% deposit on eligible charges due now · setup excluded</span><strong>{money(depositCents)}</strong></div>;
}
