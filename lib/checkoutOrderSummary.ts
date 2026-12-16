import type {RentalPaymentMode} from "./rentalPaymentPolicy";

export type OrderSummaryLine={
 id:string;
 kind:"rental"|"package"|"additional_days"|"option"|"operator"|"accessory"|"generator"|"banner"|"setup";
 name:string;
 quantity:number;
 amountCents:number;
};
export type CheckoutOrderSummary={lines:OrderSummaryLine[];promoCode:string|null;paymentMode:RentalPaymentMode};

/** Present the amounts already resolved by checkout pricing. Never calculate a new quote here. */
export function rentalOrderSummaryLines(input:{
 id:string;name:string;quantity:number;baseUnitCents:number;additionalDaysCents:number;
 optionsCents?:number;operatorCents?:number;totalCents:number;
}):OrderSummaryLine[]{
 const {id,name,quantity,baseUnitCents,additionalDaysCents,optionsCents=0,operatorCents=0,totalCents}=input;
 const base=baseUnitCents*quantity;
 if(base+additionalDaysCents+optionsCents+operatorCents!==totalCents)
  throw Error("Rental summary does not match the checkout price.");
 return [
  {id:"rental:"+id,kind:"rental",name,quantity,amountCents:base},
  ...(additionalDaysCents?[{id:"days:"+id,kind:"additional_days" as const,name:"Additional rental days · "+name,quantity:1,amountCents:additionalDaysCents}]:[]),
  ...(optionsCents?[{id:"options:"+id,kind:"option" as const,name:"Booking options · "+name,quantity:1,amountCents:optionsCents}]:[]),
  ...(operatorCents?[{id:"operator:"+id,kind:"operator" as const,name:"Professional operator · "+name,quantity:1,amountCents:operatorCents}]:[])
 ];
}

export function checkoutOrderSummary(lines:OrderSummaryLine[],subtotalCents:number,promoCode:string|null,paymentMode:RentalPaymentMode):CheckoutOrderSummary{
 if(lines.some(line=>!Number.isSafeInteger(line.amountCents))||lines.reduce((sum,line)=>sum+line.amountCents,0)!==subtotalCents)
  throw Error("Order summary does not match the checkout subtotal.");
 return {lines,promoCode,paymentMode};
}
