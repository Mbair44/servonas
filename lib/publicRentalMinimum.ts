import {classifyRentalDelivery,evaluateRentalDeliveryRule,type RentalDeliveryRule} from "./rentalDeliveryRules";

export function publicRentalMinimum(rule:RentalDeliveryRule|undefined,lines:{category?:string|null;quantity:number}[],subtotalCents:number){
 if(!rule?.active||!Number.isSafeInteger(rule.minimumRentalSubtotalCents)||rule.minimumRentalSubtotalCents<=0)return null;
 const classification=classifyRentalDelivery(lines.filter(line=>line.quantity>0).map(line=>({...line,kind:"rental"})));
 if(classification.kind!=="furniture_only"||!Number.isSafeInteger(subtotalCents)||subtotalCents<0)return null;
 const result=evaluateRentalDeliveryRule(rule,{classification,rentalSubtotalCents:subtotalCents,pickup:false});
 return {minimumCents:rule.minimumRentalSubtotalCents,remainingCents:Math.max(0,rule.minimumRentalSubtotalCents-subtotalCents),blocked:!result.eligible};
}
