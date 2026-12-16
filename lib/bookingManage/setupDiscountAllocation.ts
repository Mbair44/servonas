import type {DiscountSnapshot} from "@/lib/discounts";

export type SavedTaxLine={id:string;amountCents:number;discountCents:number;taxCents:number;taxable:boolean;taxCode?:string|null;[key:string]:unknown};
type SetupLine={id:string;amountCents:number;taxable:boolean;taxCode:string|null;discountEligible:boolean};

/** Keep accepted line allocations. Only the setup allocation and any fixed-discount
 * remainder that setup removal releases may change. */
export function allocateSetupAmendmentDiscount(input:{
 retained:SavedTaxLine[];previousSetup:SavedTaxLine[];proposedSetup:SetupLine[];
 savedDiscountCents:number;snapshot:DiscountSnapshot|null;
}){
 const {retained,previousSetup,proposedSetup,savedDiscountCents,snapshot}=input;
 const oldLines=[...retained,...previousSetup];
 if(!Number.isSafeInteger(savedDiscountCents)||savedDiscountCents<0||oldLines.some(line=>!Number.isSafeInteger(line.amountCents)||line.amountCents<0||!Number.isSafeInteger(line.discountCents)||line.discountCents<0)||oldLines.reduce((sum,line)=>sum+line.discountCents,0)!==savedDiscountCents)throw new Error("Saved discount allocations cannot be reconciled.");
 if(savedDiscountCents>0&&(!snapshot||!['fixed','percentage'].includes(snapshot.discountType)||!['order','selected_items'].includes(snapshot.appliesTo)))throw new Error("Saved discount rules cannot be verified.");
 const gross=(line:{amountCents:number;discountCents?:number})=>line.amountCents+(line.discountCents??0);
 const allocatedRetained=retained.map(line=>({...line}));
 const proposed=proposedSetup.map(line=>({...line,discountCents:0}));
 const oldSetupDiscount=previousSetup.reduce((sum,line)=>sum+line.discountCents,0);
 if(snapshot?.appliesTo==="selected_items"&&oldSetupDiscount>0)throw new Error("Saved selected-item discount unexpectedly includes setup.");
 if(snapshot?.appliesTo==="order"&&snapshot.discountType==="percentage"){
  const basisPoints=Number(snapshot.discountValue);
  if(!Number.isSafeInteger(basisPoints)||basisPoints<0||basisPoints>10000)throw new Error("Saved percentage discount is invalid.");
  const retainedGross=allocatedRetained.filter(line=>line.discountEligible!==false).reduce((sum,line)=>sum+gross(line),0);
  let cumulative=retainedGross,allocated=allocatedRetained.reduce((sum,line)=>sum+line.discountCents,0);
  for(const line of proposed){cumulative+=gross(line);const next=Math.round(cumulative*basisPoints/10000);line.discountCents=next-allocated;if(line.discountCents<0||line.discountCents>line.amountCents)throw new Error("Saved percentage discount cannot be allocated safely.");line.amountCents-=line.discountCents;allocated=next;}
 }
 if(snapshot?.appliesTo==="order"&&snapshot.discountType==="fixed"){
  const target=Math.min(savedDiscountCents,allocatedRetained.filter(line=>line.discountEligible!==false).reduce((sum,line)=>sum+gross(line),0)+proposed.reduce((sum,line)=>sum+gross(line),0));
  let remaining=target-allocatedRetained.reduce((sum,line)=>sum+line.discountCents,0);
  if(remaining<0)throw new Error("Saved fixed discount exceeds the revised eligible amount.");
  for(const line of proposed){const value=Math.min(remaining,line.amountCents);line.discountCents=value;line.amountCents-=value;remaining-=value;}
  for(const line of allocatedRetained){if(!remaining)break;if(line.discountEligible===false)continue;const value=Math.min(remaining,line.amountCents);line.discountCents+=value;line.amountCents-=value;remaining-=value;}
  if(remaining)throw new Error("Fixed discount cannot be allocated safely.");
 }
 const revisedDiscountCents=allocatedRetained.reduce((sum,line)=>sum+line.discountCents,0)+proposed.reduce((sum,line)=>sum+line.discountCents,0);
 const changedRetained=allocatedRetained.filter((line,index)=>line.discountCents!==retained[index].discountCents);
 return {retained:allocatedRetained,proposed,revisedDiscountCents,changedRetained};
}
