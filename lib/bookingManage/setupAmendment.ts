import {quoteSetupServiceSelection, type SetupServiceEquipment, type SetupServiceRule, type SetupServiceSelectionQuote} from "@/lib/rentalSetupService";

export type SetupAmendmentActor={userId:string;role:"owner"|"admin"|"manager"|"staff"|"customer"};
export type SetupAmendmentInput={rule:SetupServiceRule;equipment:readonly SetupServiceEquipment[];originalSelectedProductIds:readonly string[];proposedSelectedProductIds:readonly string[];originalFeeCents:number;actor:SetupAmendmentActor;complimentaryReason?:string;expectedSelectionFingerprint?:string};
export type SetupAmendmentQuote={original:SetupServiceSelectionQuote;proposed:SetupServiceSelectionQuote;rawDifferenceCents:number;minimumAdjustmentDifferenceCents:number;feeDifferenceCents:number;additionalAmountDueCents:number;reductionCents:number;acceptanceRequired:boolean;complimentaryOverride:boolean;complimentaryReason:string|null;};

export function quoteSetupAmendment(input:SetupAmendmentInput):SetupAmendmentQuote{
 if(!input.rule.enabled)throw new Error("Setup amendments are unavailable while setup service is disabled.");
 if(!Number.isSafeInteger(input.originalFeeCents)||input.originalFeeCents<0)throw new Error("Original setup amount is invalid.");
 const actor=input.actor;
 const complimentaryOverride=input.proposedSelectedProductIds.some(id=>Object.hasOwn(input.rule.productOverrides??{},id)&&input.rule.productOverrides![id]===0);
 if(complimentaryOverride&&!(["owner","admin"].includes(actor.role)))throw new Error("Only owners and administrators may authorize complimentary setup amendments.");
 if(complimentaryOverride&&!input.complimentaryReason?.trim())throw new Error("A reason is required for a complimentary setup amendment.");
 const original=quoteSetupServiceSelection(input.rule,{selectedProductIds:input.originalSelectedProductIds,equipment:input.equipment});
 const proposed=quoteSetupServiceSelection(input.rule,{selectedProductIds:input.proposedSelectedProductIds,equipment:input.equipment,expectedSelectionFingerprint:input.expectedSelectionFingerprint});
 const feeDifferenceCents=proposed.feeCents-input.originalFeeCents;
 return {original,proposed,rawDifferenceCents:proposed.rawServiceSubtotalCents-original.rawServiceSubtotalCents,minimumAdjustmentDifferenceCents:proposed.minimumChargeAdjustmentCents-original.minimumChargeAdjustmentCents,feeDifferenceCents,additionalAmountDueCents:Math.max(0,feeDifferenceCents),reductionCents:Math.max(0,-feeDifferenceCents),acceptanceRequired:feeDifferenceCents>0||complimentaryOverride||JSON.stringify(input.originalSelectedProductIds)!==JSON.stringify(input.proposedSelectedProductIds),complimentaryOverride,complimentaryReason:complimentaryOverride?input.complimentaryReason!.trim():null};
}

export function preserveAcceptedSetupBaseline(input:{quote:SetupAmendmentQuote;originalFeeCents:number;originalEquipment:readonly {key:string;quantity:number;rate:number}[];originalSelectedIds:readonly string[];proposedSelectedIds:readonly string[]}):SetupAmendmentQuote{
 if(!Number.isSafeInteger(input.originalFeeCents)||input.originalFeeCents<0)throw new Error("Saved setup amount is invalid.");
 const raw=input.originalEquipment.reduce((sum,row)=>sum+row.quantity*row.rate,0);
 if(!Number.isSafeInteger(raw)||raw<0||raw>input.originalFeeCents)throw new Error("Saved setup evidence is invalid.");
 const minimum=input.originalFeeCents-raw,same=JSON.stringify([...input.originalSelectedIds].sort())===JSON.stringify([...input.proposedSelectedIds].sort());
 const difference=input.quote.proposed.feeCents-input.originalFeeCents;
 return {...input.quote,original:{...input.quote.original,selected:input.originalSelectedIds.length>0,feeCents:input.originalFeeCents,rawServiceSubtotalCents:raw,minimumChargeAdjustmentCents:minimum},rawDifferenceCents:input.quote.proposed.rawServiceSubtotalCents-raw,minimumAdjustmentDifferenceCents:input.quote.proposed.minimumChargeAdjustmentCents-minimum,feeDifferenceCents:difference,additionalAmountDueCents:Math.max(0,difference),reductionCents:Math.max(0,-difference),acceptanceRequired:!same||difference!==0||input.quote.complimentaryOverride};
}
