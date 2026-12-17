import {publicMoney} from "@/lib/publicBookingNumbers";
import type {ReactNode} from "react";

const money=publicMoney;

export function RentalPricingFooter({priceCents,rentalHours,multiDayMessage,unitSuffix,action,loading=false,preview=false}:{priceCents:number;rentalHours:number;multiDayMessage?:string|null;unitSuffix?:string;action:ReactNode;loading?:boolean;preview?:boolean}){
 rentalHours=Number.isFinite(rentalHours)&&rentalHours>0?rentalHours:24;
 return <footer className="rental-pricing-footer">
  <div className="rental-pricing-price" aria-live="polite">{<><strong>{Number.isSafeInteger(priceCents)&&priceCents>=0?`${preview?"From ":""}${money(priceCents)}`:"Contact for price"}</strong>{Number.isSafeInteger(priceCents)&&priceCents>=0&&<small>{preview?(loading?"Confirming date price…":"Date price not confirmed"):`Up to ${rentalHours}-hour rental${unitSuffix??""}`}</small>}</>}</div>
  {priceCents>0&&multiDayMessage&&<div className="rental-pricing-multiday"><span aria-hidden="true">✓</span><small>{multiDayMessage}</small></div>}
  <div className="rental-pricing-divider" aria-hidden="true"/>
  {action}
 </footer>;
}
