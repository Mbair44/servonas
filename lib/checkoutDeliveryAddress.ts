import type {VerifiedGoogleAddress} from "./googleAddress";
const normalized=(value:unknown)=>String(value??"").trim().toLowerCase().replace(/\s+/g," ");
const zip=(value:unknown)=>normalized(value).replace(/^(\d{5})-\d{4}$/,"$1");
/** Compare the submitted selection with the provider's canonical address before using it. */
export function matchesVerifiedDeliveryAddress(
 entered:{address?:unknown;city?:unknown;zipCode?:unknown},verified:VerifiedGoogleAddress|null
):boolean{
 if(!verified||!verified.streetAddress||!verified.city||!verified.postalCode)return false;
 return normalized(entered.address)===normalized(verified.streetAddress)&&
  normalized(entered.city)===normalized(verified.city)&&zip(entered.zipCode)===zip(verified.postalCode);
}

import {verifyCheckoutPlace} from "./checkoutGooglePlace";
import {resolveGoogleAddress} from "./googleAddress";
export async function verifyCheckoutDeliveryAddress(
 business:string,entered:{address?:unknown;city?:unknown;zipCode?:unknown},placeId?:unknown,
 dependencies:{verifyPlace?:typeof verifyCheckoutPlace;resolveAddress?:typeof resolveGoogleAddress}={}
):Promise<VerifiedGoogleAddress|null>{
 if(!normalized(entered.address)||!normalized(entered.city)||!zip(entered.zipCode))return null;
 let verified:VerifiedGoogleAddress|null=null;
 if(typeof placeId==="string"&&placeId.trim()){
  verified=await (dependencies.verifyPlace??verifyCheckoutPlace)(business,placeId.trim());
 }else{
  const result=await (dependencies.resolveAddress??resolveGoogleAddress)({line1:String(entered.address),city:String(entered.city),
   region:"",postalCode:String(entered.zipCode),countryCode:"US"});
  const address=result.normalizedAddress;
  if(result.status==="verified"&&address&&result.formattedAddress){
   verified={formattedAddress:result.formattedAddress,streetAddress:address.line1??"",unit:address.line2??"",
    city:address.city??"", state:address.region??"",postalCode:address.postalCode??"",country:address.countryCode??"US",
    latitude:result.coordinates?.latitude??null,longitude:result.coordinates?.longitude??null};
  }
 }
 return matchesVerifiedDeliveryAddress(entered,verified)?verified:null;
}
