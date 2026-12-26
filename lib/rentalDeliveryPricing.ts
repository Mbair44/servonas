import type {RentalDeliveryClassification,RentalDeliveryRule} from "./rentalDeliveryRules";

export type DeliveryPricingBasis={
 enabled:boolean;eligible:boolean;feeCents:number;distanceMiles?:number;zoneBoundariesMiles?:number[];
};
export type ResolvedRentalDelivery={eligible:true;feeCents:number;source:"zone"|"general"|"base"|"disabled"|"pickup";zoneUpperMiles:number|null}
 |{eligible:false;message:string;code:"minimum"|"pickup"|"unavailable"|"outside_area"};

const validCents=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>=0;
const normalize=(value:string)=>value.trim().toLowerCase().replace(/\s+/g," ");
function applies(rule:RentalDeliveryRule,classification:RentalDeliveryClassification){
 if(!rule.categories.length)return true;
 const categories=rule.categories.map(normalize);
 return classification.categories.length>0&&classification.categories.every(category=>categories.includes(normalize(category)));
}

/** Resolve one delivery charge for the entire cart. Null inherits and zero is explicit. */
export function resolveRentalDeliveryPricing(rule:RentalDeliveryRule|undefined,input:{
 classification:RentalDeliveryClassification;rentalSubtotalCents:number;pickup:boolean;
 base:DeliveryPricingBasis|null; explicitlyDisabled:boolean;
}):ResolvedRentalDelivery{
 const unavailable=():ResolvedRentalDelivery=>({eligible:false,code:"unavailable",message:"Delivery pricing could not be verified. Please try again or contact the rental business."});
 if(!validCents(input.rentalSubtotalCents))return unavailable();
 const applicable=rule?.active&&applies(rule,input.classification)?rule:undefined;
 if(input.pickup){
  if(!applicable?.pickupEnabled)return {eligible:false,code:"pickup",message:"Customer pickup is not available for this rental."};
  const minimum=applicable.pickupMinimumSubtotalCents??0;
  if(!validCents(minimum))return unavailable();
  if(input.rentalSubtotalCents<minimum)return {eligible:false,code:"minimum",message:"Customer pickup requires a $"+(minimum/100).toFixed(2)+" minimum rental order."};
  return {eligible:true,feeCents:0,source:"pickup",zoneUpperMiles:null};
 }
 if(applicable&&input.classification.kind==="furniture_only"){
  const minimum=applicable.minimumRentalSubtotalCents;
  if(!validCents(minimum))return unavailable();
  if(input.rentalSubtotalCents<minimum)return {eligible:false,code:"minimum",message:"Furniture delivery requires a $"+(minimum/100).toFixed(2)+" minimum rental order."};
 }
 const base=input.base;
 if(base&&!base.eligible)return {eligible:false,code:"outside_area",message:"This address requires a delivery quote or is outside the service area."};
 if(!base&&!input.explicitlyDisabled)return unavailable();
 if(base&&(!base.enabled||!validCents(base.feeCents)))return unavailable();
 const zones=applicable?.zoneOverrides??{};
 const entries=Object.entries(zones);
 if(entries.some(([key,value])=>!/^\d+(?:\.\d+)?$/.test(key)||Number(key)<=0||!Number.isFinite(Number(key))||(value!==null&&!validCents(value))))return unavailable();
 const general=applicable?.deliveryFeeOverrideCents;
 if(general!=null&&!validCents(general))return unavailable();
 let zoneUpperMiles:number|null=null;
 if(entries.some(([,value])=>value!==null)){
  if(!base||!Number.isFinite(base.distanceMiles)||Number(base.distanceMiles)<0||!base.zoneBoundariesMiles?.length)return unavailable();
  const boundaries=base.zoneBoundariesMiles;
  if(boundaries.some((n,i)=>!Number.isFinite(n)||n<=0||(i>0&&n<=boundaries[i-1])))return unavailable();
  if(entries.some(([key])=>!boundaries.some(n=>String(n)===key)))return unavailable();
  zoneUpperMiles=boundaries.find(n=>Number(base.distanceMiles)<=n)??null;
  if(zoneUpperMiles===null)return {eligible:false,code:"outside_area",message:"This address requires a delivery quote."};
  const zoneFee=zones[String(zoneUpperMiles)];
  if(zoneFee!=null)return {eligible:true,feeCents:zoneFee,source:"zone",zoneUpperMiles};
 }
 if(general!=null)return {eligible:true,feeCents:general,source:"general",zoneUpperMiles};
 if(base)return {eligible:true,feeCents:base.feeCents,source:"base",zoneUpperMiles};
 return {eligible:true,feeCents:0,source:"disabled",zoneUpperMiles};
}
