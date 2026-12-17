import { createHash } from "node:crypto";
import { calculateBookingTax, type BookingTaxLine, type BookingTaxProvider } from "../bookingTax.ts";
import type { BusinessTaxSettings } from "../financial/tax.ts";

export type AcceptedAmendmentLine = { id:string; amountCents:number; taxCents:number; kind:"rental"|"delivery"|"setup"|"teardown"|"service" };
export type ProposedAmendmentChange = { action:"add"; line:BookingTaxLine; kind:AcceptedAmendmentLine["kind"] }
 | { action:"remove"; line:AcceptedAmendmentLine };

/** Preview only. Existing accepted lines are never sent back to Stripe or repriced. */
export async function previewTaxAwareAmendment(input:{
 businessId:string; bookingId:string; acceptedVersion:string; acceptedTotalCents:number;
 acceptedTaxCents:number; acceptedLines:AcceptedAmendmentLine[]; changes:ProposedAmendmentChange[];
 settings:BusinessTaxSettings; provider:BookingTaxProvider; depositPercent:number; amountPaidCents:number;
}){
 if(!input.businessId||!input.bookingId||!input.acceptedVersion||!Number.isSafeInteger(input.acceptedTotalCents)||input.acceptedTotalCents<0)throw new Error("Accepted booking tax evidence is required.");
 if(new Set(input.acceptedLines.map(line=>line.id)).size!==input.acceptedLines.length||new Set(input.changes.map(change=>change.line.id)).size!==input.changes.length)throw new Error("Amendment lines must be unique.");
 const added=input.changes.filter(change=>change.action==="add");
 const removed=input.changes.filter(change=>change.action==="remove");
 for(const change of removed){
  const accepted=input.acceptedLines.find(line=>line.id===change.line.id);
  if(!accepted||JSON.stringify(accepted)!==JSON.stringify(change.line))throw new Error("Removed components must match their accepted snapshot.");
 }
 if(input.changes.some(change=>change.action==="add"&&input.acceptedLines.some(line=>line.id===change.line.id)))throw new Error("Added lines cannot replace accepted components.");
 const calculation=added.length?await calculateBookingTax({lines:added.map(change=>change.line),discountCents:0,delivery:{id:"__amendment_no_delivery__",amountCents:0,taxable:false},settings:input.settings,exempt:false,depositPercent:0},input.provider):null;
 const addedTax=calculation?.taxCents??0,removedTax=removed.reduce((sum,change)=>sum+change.line.taxCents,0);
 const addedGross=calculation?.totalCents??0;
 const removedGross=removed.reduce((sum,change)=>sum+change.line.amountCents+(input.settings.displayMode==="inclusive"?0:change.line.taxCents),0);
 const totalCents=input.acceptedTotalCents+addedGross-removedGross,taxCents=input.acceptedTaxCents+addedTax-removedTax;
 if(!Number.isSafeInteger(totalCents)||totalCents<0||!Number.isSafeInteger(taxCents)||taxCents<0)throw new Error("Amended amounts could not be reconciled.");
 const removedIds=new Set(removed.map(change=>change.line.id));
 const excludedSetupCents=input.acceptedLines.filter(line=>(line.kind==="setup"||line.kind==="teardown")&&!removedIds.has(line.id))
  .reduce((sum,line)=>sum+line.amountCents+(input.settings.displayMode==="inclusive"?0:line.taxCents),0)
  +added.filter(change=>change.kind==="setup"||change.kind==="teardown")
   .reduce((sum,change)=>sum+change.line.amountCents+(input.settings.displayMode==="inclusive"?0:(calculation?.snapshot.lines.find(line=>line.id===change.line.id)?.taxCents??0)),0);
 const depositBase=Math.max(0,totalCents-excludedSetupCents),targetDeposit=Math.round(depositBase*Math.max(0,Math.min(100,input.depositPercent))/100),requiredPaymentCents=Math.max(0,targetDeposit-Math.max(0,input.amountPaidCents));
 const changeSnapshot={version:1,acceptedVersion:input.acceptedVersion,added:calculation?.snapshot.lines.filter(line=>line.id!=="__amendment_no_delivery__")??[],removed:removed.map(change=>change.line),calculationId:calculation?.snapshot.calculationId??null,settings:{...input.settings},taxDeltaCents:addedTax-removedTax,totalDeltaCents:totalCents-input.acceptedTotalCents};
 const acceptanceToken=createHash("sha256").update(JSON.stringify({businessId:input.businessId,bookingId:input.bookingId,changeSnapshot,totalCents,taxCents,requiredPaymentCents})).digest("hex");
 return {businessId:input.businessId,bookingId:input.bookingId,oldTotals:{totalCents:input.acceptedTotalCents,taxCents:input.acceptedTaxCents},newTotals:{totalCents,taxCents,balanceDueCents:Math.max(0,totalCents-input.amountPaidCents)},requiredPaymentCents,remainingBalanceCents:Math.max(0,totalCents-input.amountPaidCents-requiredPaymentCents),changeSnapshot,acceptanceToken};
}
